import pytest
import responses
from rest_framework.test import APIClient

from .test_api import OM, mock_open_meteo

pytestmark = pytest.mark.django_db


@responses.activate
def test_point_forecast_rates_each_hour_with_load():
    mock_open_meteo(wind_kmh=50 * 1.609344)  # 50 mph sustained everywhere
    r = APIClient().get("/api/weather/point/", {"lat": 41.88, "lon": -87.63, "load_lbs": 35000, "hours": 12})
    assert r.status_code == 200, r.content
    body = r.json()
    assert body["hours"] == 12 and len(body["series"]) == 13
    # 45-54 mph with > 30,000 lb is NO TRAVEL (level 5) per the load rule
    assert {e["level"] for e in body["series"]} == {5}
    assert body["worst"]["level"] == 5 and "load" in body["worst"]["governing_factors"]


@responses.activate
def test_point_forecast_light_load_is_severe_not_no_travel():
    mock_open_meteo(wind_kmh=50 * 1.609344)
    body = APIClient().get("/api/weather/point/", {"lat": 41.88, "lon": -87.63, "load_lbs": 20000, "hours": 6}).json()
    assert {e["level"] for e in body["series"]} == {4}


@responses.activate
def test_point_forecast_upstream_failure_is_503_not_fabricated():
    responses.add(responses.GET, OM, status=503, json={})
    r = APIClient().get("/api/weather/point/", {"lat": 41.88, "lon": -87.63})
    assert r.status_code == 503 and r.json()["error"]["code"] == "weather_unavailable"


def test_point_forecast_validates_coordinates():
    r = APIClient().get("/api/weather/point/", {"lat": 120, "lon": 0})
    assert r.status_code == 400 and r.json()["error"]["code"] == "validation_error"
