import pytest

from risk_engine.engine import RiskLevel as L
from risk_engine.engine import assess, classify_load, classify_rain, classify_snow, classify_wind


@pytest.mark.parametrize("wind,level", [
    (0, L.LOW), (24.99, L.LOW), (25, L.MODERATE), (34, L.MODERATE), (34.99, L.MODERATE), (35, L.HIGH),
    (44.99, L.HIGH), (45, L.SEVERE), (54.99, L.SEVERE), (55, L.NO_TRAVEL), (80, L.NO_TRAVEL),
])
def test_wind_thresholds(wind, level):
    assert classify_wind(wind) == level


@pytest.mark.parametrize("rain,level", [
    (0, L.LOW), (0.099, L.LOW), (0.10, L.MODERATE), (0.249, L.MODERATE), (0.25, L.HIGH), (0.499, L.HIGH),
    (0.50, L.SEVERE), (0.999, L.SEVERE), (1.00, L.SEVERE), (1.001, L.NO_TRAVEL), (2.5, L.NO_TRAVEL),
])
def test_rain_thresholds(rain, level):
    assert classify_rain(rain) == level


@pytest.mark.parametrize("snow,level", [
    (0, L.LOW), (0.499, L.LOW), (0.5, L.MODERATE), (0.999, L.MODERATE), (1.0, L.HIGH), (1.999, L.HIGH),
    (2.0, L.SEVERE), (3.0, L.SEVERE), (3.001, L.NO_TRAVEL), (6, L.NO_TRAVEL),
])
def test_snow_thresholds(snow, level):
    assert classify_snow(snow) == level


def test_float_artifacts_do_not_flip_bands():
    # 55 mph computed from km/h carries float noise; rounding to 0.01 mph keeps the band stable.
    assert classify_wind(88.51392 / 1.609344) == L.NO_TRAVEL
    assert classify_wind(24.994) == L.LOW
    assert classify_rain(2.54 / 25.4) == L.MODERATE  # exactly 0.10 in/hr after conversion


@pytest.mark.parametrize("wind,load,level", [
    (55, 0, L.NO_TRAVEL), (60, 10_000, L.NO_TRAVEL),
    (45, 30_000, None), (45, 30_001, L.NO_TRAVEL), (54.99, 30_001, L.NO_TRAVEL), (54.99, 30_000, None),
    (44.99, 30_001, None), (35, 40_000, None), (35, 40_001, L.SEVERE), (44.99, 45_000, L.SEVERE),
    (34.99, 80_000, None), (20, 80_000, None),
])
def test_load_rules(wind, load, level):
    assert classify_load(wind, load)[0] == level


def test_load_rule_escalates_overall():
    light = assess(40, 0, 0, 20_000)
    heavy = assess(40, 0, 0, 45_000)
    assert light.overall == L.HIGH
    assert heavy.overall == L.SEVERE
    assert "load" in heavy.governing_factors
    assert "40,000" in heavy.explanation

    assert assess(50, 0, 0, 30_000).overall == L.SEVERE
    assert assess(50, 0, 0, 30_001).overall == L.NO_TRAVEL


def test_overall_is_most_dangerous_factor():
    r = assess(wind_mph=10, rain_in_hr=0.3, snow_in_hr=2.2, load_lbs=10_000)
    assert (r.wind, r.rain, r.snow, r.overall) == (L.LOW, L.HIGH, L.SEVERE, L.SEVERE)
    assert r.governing_factors == ["snow"]
    assert "SEVERE" in r.explanation and r.advice


def test_all_low_explanation():
    r = assess(5, 0, 0, 30_000)
    assert r.overall == L.LOW and "no factor reaches a hazardous band" in r.explanation


def test_missing_data_is_transparent():
    r = assess(None, None, None, 30_000)
    assert r.overall is None and not r.data_complete
    assert "cannot be assessed" in r.explanation
    partial = assess(30, None, 0, 30_000)
    assert partial.overall == L.MODERATE and not partial.data_complete
    assert partial.missing_factors == ["rain"]
    assert "incomplete" in partial.explanation


def test_negative_inputs_rejected():
    with pytest.raises(ValueError):
        classify_wind(-1)
    with pytest.raises(ValueError):
        classify_rain(-0.1)
    with pytest.raises(ValueError):
        classify_load(10, -5)


def test_to_dict_labels():
    d = assess(56, 0, 0, 0).to_dict()
    assert d["overall"] == "NO TRAVEL" and d["overall_score"] == 5
