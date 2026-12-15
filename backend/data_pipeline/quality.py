"""Dataset audit: summary, missing values, distributions, correlations, outliers."""
from __future__ import annotations

import hashlib

import numpy as np
import pandas as pd

from .cleaning import KEY_VARIABLES, PHYSICAL_LIMITS
from .loader import OpenMeteoExport, REFERENCE_MODEL

CATEGORY_RULES = [
    ("wind", ("wind_",)), ("rain", ("rain", "showers")), ("snow", ("snowfall", "snow_depth")),
    ("precipitation", ("precipitation",)), ("temperature", ("temperature", "apparent_temperature", "dew_point")),
    ("humidity", ("relative_humidity", "vapour_pressure")), ("pressure", ("pressure",)),
    ("cloud_visibility", ("cloud_cover", "visibility")), ("weather_event_code", ("weather_code",)),
    ("radiation_sun", ("radiation", "irradiance", "sunshine", "uv_index", "daylight", "sunrise", "sunset",
                       "is_day")),
    ("soil", ("soil_",)), ("atmosphere", ("cape", "lifted_index", "boundary_layer", "freezing_level",
                                          "total_column", "evapotranspiration", "et0")),
    ("astronomy", ("moon",)),
]


def categorize(variable: str) -> str:
    for cat, prefixes in CATEGORY_RULES:
        if any(variable.startswith(p) or p in variable for p in prefixes):
            return cat
    return "other"


def _f(x):
    if x is None or (isinstance(x, float) and (np.isnan(x) or np.isinf(x))):
        return None
    if isinstance(x, (np.floating, np.integer)):
        x = x.item()
    return round(x, 4) if isinstance(x, float) else x


def sha256(path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def section_summary(export: OpenMeteoExport) -> list[dict]:
    out = []
    for name, sec in export.sections.items():
        f = sec.frame
        values = f.drop(columns="time")
        numeric_cols = values.select_dtypes(include="number").columns
        text_cols = [c for c in values.columns if c not in numeric_cols]
        iso_cols = [c.column for c in sec.columns if c.unit == "iso8601"]
        step = f["time"].diff().dropna()
        out.append({
            "section": name, "header_line": sec.first_line, "rows": len(f), "columns": f.shape[1],
            "models": len(sec.models), "variables": len(sec.variables),
            "time_start": f["time"].min().isoformat(), "time_end": f["time"].max().isoformat(),
            "time_step": str(step.mode().iloc[0]) if not step.empty else None,
            "duplicate_timestamps": int(f["time"].duplicated().sum()),
            "duplicate_rows": int(f.duplicated().sum()),
            "all_empty_columns": int(values.isna().all().sum()),
            "cells": int(values.size), "missing_cells": int(values.isna().sum().sum()),
            "missing_pct": _f(values.isna().sum().sum() / max(values.size, 1) * 100),
            "dtypes": {"datetime": 1 + len(iso_cols), "numeric": len(numeric_cols),
                       "text_or_mixed": len([c for c in text_cols if c not in iso_cols])},
            "timestamp_columns": ["time", *iso_cols][:10],
            "timestamp_column_count": 1 + len(iso_cols),
        })
    return out


def variable_catalog(export: OpenMeteoExport) -> list[dict]:
    sec = export.sections["hourly"]
    units = sec.units()
    models_per_var = {}
    for c in sec.columns:
        if not sec.frame[c.column].isna().all():
            models_per_var.setdefault(c.variable, set()).add(c.model)
    return [{"variable": v, "unit": units.get(v, ""), "category": categorize(v),
             "models_with_data": len(models_per_var.get(v, ()))} for v in sec.variables]


def missing_report(export: OpenMeteoExport) -> dict:
    sec = export.sections["hourly"]
    f = sec.frame
    per_model = {}
    for model in sec.models:
        cols = [c for c in sec.columns if c.model == model]
        sub = f[[c.column for c in cols]].apply(pd.to_numeric, errors="coerce")
        key = {c.variable: _f(sub[c.column].isna().mean() * 100) for c in cols if c.variable in KEY_VARIABLES}
        valid_t = f["time"][sub.notna().any(axis=1)]
        per_model[model] = {
            "overall_missing_pct": _f(sub.isna().values.mean() * 100),
            "key_variable_missing_pct": key,
            "empty_columns": int(sub.isna().all().sum()),
            "coverage_start": valid_t.min().isoformat() if not valid_t.empty else None,
            "coverage_end": valid_t.max().isoformat() if not valid_t.empty else None,
        }
    return per_model


def distribution_report(view: pd.DataFrame, us: pd.DataFrame) -> dict:
    out = {}
    for col in ["temperature_f", "relative_humidity_pct", "pressure_msl_hpa", "wind_mph", "gust_mph",
                "rain_in_hr", "snow_in_hr", "visibility_m"]:
        s = us[col].dropna()
        if s.empty:
            continue
        desc = s.describe(percentiles=[0.05, 0.25, 0.5, 0.75, 0.95, 0.99])
        counts, edges = np.histogram(s, bins=20)
        out[col] = {"stats": {k: _f(v) for k, v in desc.items()},
                    "zero_share_pct": _f((s == 0).mean() * 100),
                    "histogram": [{"from": _f(edges[i]), "to": _f(edges[i + 1]), "count": int(counts[i])}
                                  for i in range(len(counts))]}
    return out


def correlation_report(us: pd.DataFrame) -> dict:
    cols = ["temperature_f", "relative_humidity_pct", "pressure_msl_hpa", "wind_mph", "gust_mph", "rain_in_hr",
            "snow_in_hr", "visibility_m"]
    arch = us[us["period"] == "archived"][cols].dropna(axis=1, how="all")
    corr = arch.corr(method="pearson").round(3)
    pairs = []
    for i, a in enumerate(corr.columns):
        for b in corr.columns[i + 1:]:
            pairs.append({"a": a, "b": b, "r": _f(corr.loc[a, b])})
    pairs.sort(key=lambda p: -abs(p["r"] or 0))
    return {"method": "pearson", "period": "archived", "matrix": {a: {b: _f(corr.loc[a, b]) for b in corr.columns}
                                                                 for a in corr.columns},
            "strongest_pairs": pairs[:8]}


def outlier_report(export: OpenMeteoExport) -> dict:
    sec = export.sections["hourly"]
    f = sec.frame
    out = {}
    for var in KEY_VARIABLES:
        cols = [c.column for c in sec.columns if c.variable == var]
        vals = f[cols].apply(pd.to_numeric, errors="coerce")
        ref = [c.column for c in sec.columns if c.variable == var and c.model == REFERENCE_MODEL]
        s = vals[ref[0]].dropna() if ref else pd.Series(dtype=float)
        q1, q3 = (s.quantile(0.25), s.quantile(0.75)) if not s.empty else (np.nan, np.nan)
        iqr = q3 - q1
        lo, hi = PHYSICAL_LIMITS.get(var, (-np.inf, np.inf))
        flat = vals.values.ravel()
        flat = flat[~np.isnan(flat)]
        z = np.abs((s - s.mean()) / s.std()) if not s.empty and s.std() > 0 else pd.Series(dtype=float)
        out[var] = {
            "reference_model_iqr_outliers": int(((s < q1 - 1.5 * iqr) | (s > q3 + 1.5 * iqr)).sum()) if iqr > 0 else 0,
            "reference_model_z_gt_4": int((z > 4).sum()),
            "reference_model_min": _f(s.min()) if not s.empty else None,
            "reference_model_max": _f(s.max()) if not s.empty else None,
            "all_models_min": _f(flat.min()) if flat.size else None,
            "all_models_max": _f(flat.max()) if flat.size else None,
            "physical_limit_violations_all_models": int(((flat < lo) | (flat > hi)).sum()),
            "physical_limits": [lo, hi],
        }
    return out


def content_flags(export: OpenMeteoExport, cleaning_report) -> dict:
    variables = set(export.sections["hourly"].variables)
    has = lambda *names: any(n in variables for n in names)  # noqa: E731
    return {
        "historical_weather": cleaning_report.archived_rows > 0,
        "forecast_weather": cleaning_report.forecast_rows > 0,
        "wind_speed": has("wind_speed_10m"), "wind_gusts": has("wind_gusts_10m"),
        "rainfall": has("rain", "showers"), "snowfall": has("snowfall"), "temperature": has("temperature_2m"),
        "humidity": has("relative_humidity_2m"), "atmospheric_pressure": has("pressure_msl", "surface_pressure"),
        "geographic_coordinates": "single point (file metadata), not per-row",
        "weather_event_labels": "WMO weather_code per hour (numeric code, not curated event labels)",
        "road_or_traffic_information": False,
    }
