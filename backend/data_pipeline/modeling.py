"""Does a learned model add value on this dataset? An honest evaluation.

Task: predict sustained 10 m wind (mph) H hours ahead at the dataset location
from information available at time t only.

Leakage controls:
  * only the ARCHIVED period is used (the forecast snapshot is never a target);
  * features use values at t and earlier (lags), never t+k;
  * chronological split: train on the first 70 %, then a gap of H hours,
    then test on the remainder, so no target window overlaps the train set;
  * standardisation statistics and the hour-of-day climatology are fitted on
    the training set only.

Geographic split: impossible — the file has a single location. Results
therefore say nothing about other places, which is why no learned model is
used for route forecasts (those come from Open-Meteo's NWP forecasts).
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from risk_engine.engine import classify_wind

from .quality import _f

HORIZONS = [1, 3, 6]
RIDGE_LAMBDA = 1.0


def build_features(us: pd.DataFrame, horizon: int) -> pd.DataFrame:
    arch = us[us["period"] == "archived"].copy()
    d = pd.DataFrame(index=arch.index)
    d["wind"] = arch["wind_mph"]
    d["wind_lag1"] = arch["wind_mph"].shift(1)
    d["wind_lag3"] = arch["wind_mph"].shift(3)
    d["wind_lag6"] = arch["wind_mph"].shift(6)
    d["gust"] = arch["gust_mph"]
    d["pressure"] = arch["pressure_msl_hpa"]
    d["pressure_tend3"] = arch["pressure_msl_hpa"] - arch["pressure_msl_hpa"].shift(3)
    d["temp"] = arch["temperature_f"]
    rad = np.deg2rad(arch["wind_direction_deg"])
    d["dir_sin"], d["dir_cos"] = np.sin(rad), np.cos(rad)
    hour = arch.index.hour
    d["hour_sin"], d["hour_cos"] = np.sin(2 * np.pi * hour / 24), np.cos(2 * np.pi * hour / 24)
    d["target"] = arch["wind_mph"].shift(-horizon)
    return d.dropna()


def _metrics(y, p) -> dict:
    err = p - y
    return {"mae": _f(np.mean(np.abs(err))), "rmse": _f(np.sqrt(np.mean(err ** 2))), "bias": _f(np.mean(err))}


def evaluate(us: pd.DataFrame) -> dict:
    results = []
    for h in HORIZONS:
        d = build_features(us, h)
        n = len(d)
        split = int(n * 0.7)
        train, test = d.iloc[:split], d.iloc[split + h:]
        feats = [c for c in d.columns if c != "target"]
        mu, sd = train[feats].mean(), train[feats].std().replace(0, 1)
        xtr = np.c_[np.ones(len(train)), ((train[feats] - mu) / sd).values]
        xte = np.c_[np.ones(len(test)), ((test[feats] - mu) / sd).values]
        reg = RIDGE_LAMBDA * np.eye(xtr.shape[1])
        reg[0, 0] = 0
        beta = np.linalg.solve(xtr.T @ xtr + reg, xtr.T @ train["target"].values)
        pred_ridge = xte @ beta
        y = test["target"].values
        clim = train.groupby(train.index.hour)["target"].mean()
        pred_clim = np.array([clim.get(t.hour, train["target"].mean()) for t in test.index])
        pred_pers = test["wind"].values
        m_r, m_p, m_c = _metrics(y, pred_ridge), _metrics(y, pred_pers), _metrics(y, pred_clim)
        true_cls = [classify_wind(v) for v in y]
        results.append({
            "horizon_hours": h,
            "train": {"rows": len(train), "start": train.index.min().isoformat(), "end": train.index.max().isoformat()},
            "test": {"rows": len(test), "start": test.index.min().isoformat(), "end": test.index.max().isoformat()},
            "ridge": m_r, "persistence_baseline": m_p, "hour_of_day_climatology_baseline": m_c,
            "ridge_mae_improvement_vs_persistence_pct": _f((m_p["mae"] - m_r["mae"]) / m_p["mae"] * 100),
            "test_hours_above_low_wind_threshold": int(sum(c is not None and c > 1 for c in true_cls)),
            "coefficients": {name: _f(b) for name, b in zip(["intercept", *feats], beta)},
        })
    any_risky = any(r["test_hours_above_low_wind_threshold"] > 0 for r in results)
    gains = {r["horizon_hours"]: r["ridge_mae_improvement_vs_persistence_pct"] for r in results}
    best_gain = max(gains.values())
    verdict = ("does not meaningfully beat" if best_gain < 5 else "beats")
    return {
        "task": "Predict sustained 10 m wind speed (mph) H hours ahead at the dataset location",
        "model": f"Ridge regression (closed form, lambda={RIDGE_LAMBDA}) on lagged wind, gust, pressure, "
                 "pressure tendency, temperature, wind direction and hour of day",
        "split": "chronological 70/30 with an H-hour gap; archived period only; scaling fitted on train",
        "results": results,
        "mae_improvement_vs_persistence_pct_by_horizon": gains,
        "geographic_validation": "Not possible: the dataset contains one location.",
        "adds_value": bool(best_gain >= 5 and any_risky),
        "conclusion": (
            f"The ridge model {verdict} a simple persistence baseline (ridge error vs persistence by horizon: "
            + ", ".join(f"{h} h {-g:+.1f}% MAE" for h, g in gains.items())
            + "). It cannot be validated geographically (one location), and the test period contains "
            + ("few" if any_risky else "no")
            + " hours above the LOW wind band, so it cannot be shown to classify hazardous conditions. "
            "WeatherRoute therefore does not use a learned model for routing; route checkpoints use "
            "Open-Meteo numerical weather prediction forecasts."
        ),
    }
