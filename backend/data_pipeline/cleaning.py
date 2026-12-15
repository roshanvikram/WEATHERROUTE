"""Cleaning pipeline for the Open-Meteo hourly section.

Steps (each step's effect is counted and reported, nothing is silently dropped):
  1. coerce every value to numeric (non-numeric -> NaN)
  2. drop columns that are entirely empty (models that returned no data)
  3. flag physically impossible values against conservative limits and set them to NaN
  4. drop duplicate timestamps (keep first) and verify a regular hourly cadence
  5. split rows into ARCHIVED (before the export's issue time) and FORECAST
     (at/after issue time). Forecast rows are a frozen snapshot from the day
     the file was exported — they are never served as live forecasts.
  6. derive US-unit risk inputs: mph wind, in/hr rain (rain + showers), in/hr snow.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd

from weather.units import celsius_to_fahrenheit, cm_to_inches, kmh_to_mph, mm_to_inches

from .loader import OpenMeteoExport, Section, REFERENCE_MODEL

# Conservative physical limits in the units the file declares.
PHYSICAL_LIMITS: dict[str, tuple[float, float]] = {
    "temperature_2m": (-80, 60), "apparent_temperature": (-90, 70), "dew_point_2m": (-90, 40),
    "relative_humidity_2m": (0, 100), "precipitation_probability": (0, 100),
    "precipitation": (0, 500), "rain": (0, 500), "showers": (0, 500), "snowfall": (0, 100),
    "snow_depth": (0, 20), "wind_speed_10m": (0, 400), "wind_speed_80m": (0, 400),
    "wind_speed_120m": (0, 400), "wind_speed_180m": (0, 400), "wind_gusts_10m": (0, 500),
    "wind_direction_10m": (0, 360), "pressure_msl": (850, 1090), "surface_pressure": (400, 1100),
    "cloud_cover": (0, 100), "cloud_cover_low": (0, 100), "cloud_cover_mid": (0, 100),
    "cloud_cover_high": (0, 100), "visibility": (0, 200_000), "weather_code": (0, 99),
}

KEY_VARIABLES = ["temperature_2m", "relative_humidity_2m", "pressure_msl", "wind_speed_10m", "wind_gusts_10m",
                 "wind_direction_10m", "rain", "showers", "snowfall", "precipitation", "visibility",
                 "weather_code", "cloud_cover"]


@dataclass
class CleaningReport:
    rows_in: int = 0
    rows_out: int = 0
    duplicate_timestamps_removed: int = 0
    empty_columns_dropped: int = 0
    empty_columns_by_model: dict = field(default_factory=dict)
    physical_limit_violations: dict = field(default_factory=dict)
    irregular_steps: int = 0
    issue_time: str | None = None
    archived_rows: int = 0
    forecast_rows: int = 0

    def to_dict(self):
        return self.__dict__.copy()


def issue_time_of(export: OpenMeteoExport) -> pd.Timestamp | None:
    """The export's 'current' section timestamp marks when the data was fetched."""
    cur = export.sections.get("current")
    if cur is None or cur.frame.empty:
        return None
    return pd.Timestamp(cur.frame["time"].iloc[0])


def clean_hourly(export: OpenMeteoExport) -> tuple[Section, pd.DataFrame, CleaningReport]:
    """Return (section, cleaned wide numeric frame, report). Frame columns keep original names."""
    section = export.sections["hourly"]
    report = CleaningReport(rows_in=len(section.frame))
    df = section.frame.copy()
    value_cols = [c.column for c in section.columns]
    df[value_cols] = df[value_cols].apply(pd.to_numeric, errors="coerce")

    empty = [c for c in section.columns if df[c.column].isna().all()]
    report.empty_columns_dropped = len(empty)
    for c in empty:
        report.empty_columns_by_model[c.model] = report.empty_columns_by_model.get(c.model, 0) + 1
    df = df.drop(columns=[c.column for c in empty])

    for c in section.columns:
        if c.column not in df or c.variable not in PHYSICAL_LIMITS:
            continue
        lo, hi = PHYSICAL_LIMITS[c.variable]
        bad = (df[c.column] < lo) | (df[c.column] > hi)
        n = int(bad.sum())
        if n:
            report.physical_limit_violations[c.column] = n
            df.loc[bad, c.column] = np.nan

    before = len(df)
    df = df.drop_duplicates(subset="time", keep="first").sort_values("time").reset_index(drop=True)
    report.duplicate_timestamps_removed = before - len(df)
    report.irregular_steps = int((df["time"].diff().dropna() != pd.Timedelta(hours=1)).sum())

    issue = issue_time_of(export)
    report.issue_time = issue.isoformat() if issue is not None else None
    df["period"] = "archived"
    if issue is not None:
        df.loc[df["time"] >= issue, "period"] = "forecast"
    report.archived_rows = int((df["period"] == "archived").sum())
    report.forecast_rows = int((df["period"] == "forecast").sum())
    report.rows_out = len(df)
    return section, df, report


def model_view(section: Section, cleaned: pd.DataFrame, model: str = REFERENCE_MODEL) -> pd.DataFrame:
    """Time-indexed frame of one model's variables from the cleaned wide frame."""
    mapping = {c.column: c.variable for c in section.columns if c.model == model and c.column in cleaned}
    out = cleaned[["time", "period", *mapping]].rename(columns=mapping).set_index("time")
    return out


def to_risk_inputs(view: pd.DataFrame) -> pd.DataFrame:
    """Derive the US-unit quantities the risk engine consumes (vectorised, same factors as weather.units)."""
    out = pd.DataFrame(index=view.index)
    out["period"] = view["period"]
    rain_mm = view["rain"].add(view.get("showers", 0).fillna(0), fill_value=0) if "rain" in view else np.nan
    out["temperature_f"] = view["temperature_2m"].map(celsius_to_fahrenheit) if "temperature_2m" in view else np.nan
    out["relative_humidity_pct"] = view.get("relative_humidity_2m")
    out["pressure_msl_hpa"] = view.get("pressure_msl")
    out["wind_mph"] = view["wind_speed_10m"].map(kmh_to_mph)
    out["gust_mph"] = view["wind_gusts_10m"].map(kmh_to_mph) if "wind_gusts_10m" in view else np.nan
    out["wind_direction_deg"] = view.get("wind_direction_10m")
    out["rain_in_hr"] = pd.Series(rain_mm, index=view.index).map(mm_to_inches)
    out["snow_in_hr"] = view["snowfall"].map(cm_to_inches)
    out["precipitation_mm"] = view.get("precipitation")
    out["visibility_m"] = view.get("visibility")
    out["weather_code"] = view.get("weather_code")
    # a rain sum must be NaN when rain itself is NaN
    out.loc[view["rain"].isna(), "rain_in_hr"] = np.nan
    return out
