from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from data_pipeline.cleaning import clean_hourly, model_view, to_risk_inputs
from data_pipeline.loader import load_export
from data_pipeline.modeling import build_features, evaluate

RAW = Path(__file__).resolve().parents[2] / "data" / "raw" / "open-meteo-52.51N13.42E38m.csv"

MINI = """latitude,longitude,elevation,utc_offset_seconds,timezone,timezone_abbreviation
40.0,-100.0,500.0,0,GMT,GMT

time,wind_speed_10m_best_match (km/h),rain_best_match (mm),snowfall_best_match (cm),wind_speed_10m_model_x (km/h)
2026-01-01T00:00,10.0,0.0,0.0,NaN
time,wind_speed_10m_best_match (km/h),rain_best_match (mm),showers_best_match (mm),snowfall_best_match (cm),temperature_2m_best_match (°C),wind_speed_10m_model_x (km/h),rain_model_x (mm)
2025-12-31T22:00,40.2336,2.54,0.0,0.0,1.0,NaN,-5
2025-12-31T23:00,20.0,0.0,0.0,0.0,1.0,NaN,0
2026-01-01T00:00,16.09344,0.0,0.0,2.54,0.0,NaN,0
2026-01-01T00:00,16.09344,0.0,0.0,2.54,0.0,NaN,0
2026-01-01T01:00,999,0.0,0.0,0.0,0.0,NaN,0
time,wind_speed_10m_max_best_match (km/h)
2025-12-31,40.0
2026-01-01,30.0
"""


@pytest.fixture
def mini(tmp_path):
    p = tmp_path / "mini.csv"
    p.write_text(MINI)
    return load_export(p)


def test_loader_detects_sections_and_columns(mini):
    assert list(mini.sections) == ["current", "hourly", "daily"]
    assert mini.metadata["latitude"] == 40.0
    h = mini.sections["hourly"]
    assert set(h.models) == {"best_match", "model_x"}
    assert "showers" in h.variables and h.units()["wind_speed_10m"] == "km/h"


def test_cleaning_pipeline(mini):
    section, df, report = clean_hourly(mini)
    assert report.duplicate_timestamps_removed == 1
    assert report.empty_columns_dropped == 1                         # model_x wind is all NaN
    assert report.physical_limit_violations == {"rain_model_x (mm)": 1, "wind_speed_10m_best_match (km/h)": 1}
    assert report.issue_time.startswith("2026-01-01T00:00")
    assert report.archived_rows == 2 and report.forecast_rows == 2
    us = to_risk_inputs(model_view(section, df))
    assert us["wind_mph"].iloc[0] == pytest.approx(25.0)
    assert us["rain_in_hr"].iloc[0] == pytest.approx(0.1)
    assert us["snow_in_hr"].iloc[2] == pytest.approx(1.0)
    assert np.isnan(us["wind_mph"].iloc[3])                             # 999 km/h removed


def test_loader_rejects_non_open_meteo(tmp_path):
    p = tmp_path / "x.csv"
    p.write_text("a,b\n1,2\n")
    with pytest.raises(ValueError):
        load_export(p)


@pytest.mark.skipif(not RAW.exists(), reason="raw dataset not present")
def test_real_dataset_structure_and_no_leakage():
    export = load_export(RAW)
    assert {k: len(s.frame) for k, s in export.sections.items()} == {"current": 1, "hourly": 2592, "daily": 108}
    assert len(export.sections["hourly"].models) == 25 and len(export.sections["hourly"].variables) == 75
    section, df, report = clean_hourly(export)
    us = to_risk_inputs(model_view(section, df))
    assert report.archived_rows + report.forecast_rows == 2592
    feats = build_features(us, 6)
    assert feats.index.max() < pd.Timestamp(report.issue_time)        # only archived rows are used
    ev = evaluate(us)
    for r in ev["results"]:
        gap = pd.Timestamp(r["test"]["start"]) - pd.Timestamp(r["train"]["end"])
        assert gap >= pd.Timedelta(hours=r["horizon_hours"])           # target windows never overlap
