import pytest

from weather import units


@pytest.mark.parametrize("kmh,mph", [(0, 0), (1.609344, 1), (40.2336, 25), (88.51392, 55), (100, 62.137119)])
def test_kmh_to_mph(kmh, mph):
    assert units.kmh_to_mph(kmh) == pytest.approx(mph, abs=1e-6)


@pytest.mark.parametrize("mm,inch", [(0, 0), (25.4, 1), (2.54, 0.1), (6.35, 0.25), (12.7, 0.5)])
def test_mm_to_inches(mm, inch):
    assert units.mm_to_inches(mm) == pytest.approx(inch)


@pytest.mark.parametrize("cm,inch", [(0, 0), (2.54, 1), (1.27, 0.5), (7.62, 3.0)])
def test_cm_to_inches(cm, inch):
    assert units.cm_to_inches(cm) == pytest.approx(inch)


def test_temperature_and_distance():
    assert units.celsius_to_fahrenheit(0) == 32
    assert units.celsius_to_fahrenheit(-40) == -40
    assert units.meters_to_miles(1609.344) == pytest.approx(1)
    assert units.miles_to_meters(1) == pytest.approx(1609.344)


def test_none_passthrough():
    for fn in (units.kmh_to_mph, units.mm_to_inches, units.cm_to_inches, units.celsius_to_fahrenheit):
        assert fn(None) is None
