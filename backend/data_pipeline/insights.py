"""Historical insights derived from the dataset.

Only uses the dataset for what it supports: a single location (Berlin,
52.51N 13.42E) with archived hourly model data plus a frozen forecast snapshot.
Nothing here is used as a forecast for a user's route.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from risk_engine.engine import RiskLevel, assess

from .loader import OpenMeteoExport, REFERENCE_MODEL
from .quality import _f

WMO_CODES = {
    0: "Clear sky", 1: "Mainly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Fog", 48: "Depositing rime fog",
    51: "Light drizzle", 53: "Moderate drizzle", 55: "Dense drizzle", 56: "Light freezing drizzle",
    57: "Dense freezing drizzle", 61: "Slight rain", 63: "Moderate rain", 65: "Heavy rain",
    66: "Light freezing rain", 67: "Heavy freezing rain", 71: "Slight snowfall", 73: "Moderate snowfall",
    75: "Heavy snowfall", 77: "Snow grains", 80: "Slight rain showers", 81: "Moderate rain showers",
    82: "Violent rain showers", 85: "Slight snow showers", 86: "Heavy snow showers", 95: "Thunderstorm",
    96: "Thunderstorm with slight hail", 99: "Thunderstorm with heavy hail",
}

BACKTEST_LOADS = [20_000, 35_000, 45_000]
LEVEL_NAMES = [lvl.label for lvl in RiskLevel]


def risk_backtest(us: pd.DataFrame) -> dict:
    """Apply the production risk engine to every archived hour."""
    arch = us[us["period"] == "archived"].dropna(subset=["wind_mph", "rain_in_hr", "snow_in_hr"])
    result = {"hours_evaluated": int(len(arch)), "by_load": {}, "by_factor": {}}
    for load in BACKTEST_LOADS:
        levels = [assess(w, r, s, load).overall.label
                  for w, r, s in zip(arch["wind_mph"], arch["rain_in_hr"], arch["snow_in_hr"])]
        counts = pd.Series(levels).value_counts()
        result["by_load"][str(load)] = {name: int(counts.get(name, 0)) for name in LEVEL_NAMES}
    for factor, col in (("wind", "wind_mph"), ("rain", "rain_in_hr"), ("snow", "snow_in_hr")):
        levels = [assess(v if factor == "wind" else 0, v if factor == "rain" else 0, v if factor == "snow" else 0,
                         0).overall.label for v in arch[col]]
        counts = pd.Series(levels).value_counts()
        result["by_factor"][factor] = {name: int(counts.get(name, 0)) for name in LEVEL_NAMES}
    worst = arch.loc[arch["rain_in_hr"].idxmax()] if not arch.empty else None
    result["notable_hours"] = {
        "max_wind": {"time": arch["wind_mph"].idxmax().isoformat(), "wind_mph": _f(arch["wind_mph"].max())},
        "max_gust": {"time": arch["gust_mph"].idxmax().isoformat(), "gust_mph": _f(arch["gust_mph"].max())},
        "max_rain": {"time": arch["rain_in_hr"].idxmax().isoformat(), "rain_in_hr": _f(worst["rain_in_hr"])},
        "max_snow": {"time": arch["snow_in_hr"].idxmax().isoformat(), "snow_in_hr": _f(arch["snow_in_hr"].max())},
    }
    return result


def temporal_patterns(us: pd.DataFrame) -> dict:
    arch = us[us["period"] == "archived"]
    by_hour = arch.groupby(arch.index.hour)[["wind_mph", "gust_mph", "temperature_f"]].mean()
    weekly = arch.resample("W-MON")[["wind_mph", "gust_mph", "temperature_f"]].mean()
    weekly_precip = arch.resample("W-MON")[["rain_in_hr", "snow_in_hr"]].sum()
    return {
        "hour_of_day_utc": [{"hour": int(h), "wind_mph": _f(r.wind_mph), "gust_mph": _f(r.gust_mph),
                             "temperature_f": _f(r.temperature_f)} for h, r in by_hour.iterrows()],
        "weekly": [{"week_start": (t - pd.Timedelta(days=6)).date().isoformat(), "wind_mph": _f(r.wind_mph),
                    "gust_mph": _f(r.gust_mph), "temperature_f": _f(r.temperature_f),
                    "rain_in": _f(weekly_precip.loc[t, "rain_in_hr"]), "snow_in": _f(weekly_precip.loc[t, "snow_in_hr"])}
                   for t, r in weekly.iterrows()],
    }


def gust_factor(us: pd.DataFrame) -> dict:
    arch = us[(us["period"] == "archived") & (us["wind_mph"] >= 3)]
    ratio = (arch["gust_mph"] / arch["wind_mph"]).dropna()
    return {"description": "Ratio of 10 m gusts to sustained 10 m wind (hours with sustained wind ≥ 3 mph)",
            "median": _f(ratio.median()), "p90": _f(ratio.quantile(0.9)), "hours": int(len(ratio))}


def weather_code_frequency(us: pd.DataFrame) -> list[dict]:
    arch = us[us["period"] == "archived"]["weather_code"].dropna().astype(int)
    counts = arch.value_counts()
    return [{"code": int(c), "description": WMO_CODES.get(int(c), "Unknown"), "hours": int(n),
             "share_pct": _f(n / len(arch) * 100)} for c, n in counts.items()]


def model_agreement(export: OpenMeteoExport, issue_time: pd.Timestamp | None) -> dict:
    """Spread of sustained wind across models by forecast lead day (forecast snapshot only)."""
    if issue_time is None:
        return {}
    sec = export.sections["hourly"]
    cols = {c.model: c.column for c in sec.columns if c.variable == "wind_speed_10m" and c.model != REFERENCE_MODEL}
    f = sec.frame.set_index("time")
    wind = f[list(cols.values())].apply(pd.to_numeric, errors="coerce") / 1.609344
    wind.columns = list(cols.keys())
    fc = wind[wind.index >= issue_time].dropna(axis=1, how="all")
    lead_day = ((fc.index - issue_time) / pd.Timedelta(days=1)).astype(int)
    rows = []
    for day, block in fc.groupby(lead_day):
        avail = block.notna().any()
        spread = block.std(axis=1, ddof=0)
        rng = block.max(axis=1) - block.min(axis=1)
        rows.append({"lead_day": int(day), "models_available": int(avail.sum()),
                     "mean_spread_mph": _f(spread.mean()), "mean_range_mph": _f(rng.mean())})
    return {"variable": "wind_speed_10m (mph)", "issue_time": issue_time.isoformat(), "by_lead_day": rows,
            "note": "Model spread grows with lead time and the number of models providing data shrinks; "
                    "forecasts far from departure are less certain."}
