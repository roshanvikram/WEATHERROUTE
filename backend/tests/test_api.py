import json
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlparse

import pytest
import responses
from rest_framework.test import APIClient

from risk_engine.models import RiskAssessment
from routing.models import Route
from trips.models import Trip
from weather.models import WeatherCheckpoint

from .factories import om_location

OM = "https://api.open-meteo.com/v1/forecast"
pytestmark = pytest.mark.django_db


def departure(hours=2):
    return (datetime.now(timezone.utc) + timedelta(hours=hours)).replace(minute=0, second=0, microsecond=0)


def payload(**over):
    body = {"origin": {"label": "Chicago, IL", "latitude": 41.8781, "longitude": -87.6298},
            "destination": {"label": "Indianapolis, IN", "latitude": 39.7684, "longitude": -86.1581},
            "departure_at": departure().isoformat(), "load_lbs": 35000, "interval_miles": 25}
    body.update(over)
    return body


def mock_open_meteo(wind_kmh=10.0, rain_mm=0.0, snow_cm=0.0, wind_by_lon=None):
    """Answer every batched request; wind_by_lon(lon) -> km/h lets tests vary weather by place."""
    start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)

    def cb(request):
        q = parse_qs(urlparse(request.url).query)
        lats, lons = q["latitude"][0].split(","), q["longitude"][0].split(",")
        body = [om_location(float(a), float(b), start, 24 * 4,
                            wind_kmh=wind_by_lon(float(a), float(b)) if wind_by_lon else wind_kmh,
                            rain_mm=rain_mm, snow_cm=snow_cm) for a, b in zip(lats, lons)]
        return 200, {}, json.dumps(body if len(body) > 1 else body[0])

    responses.add_callback(responses.GET, OM, callback=cb)


@responses.activate
def test_analyze_persists_full_trip_in_demo_mode():
    mock_open_meteo()
    res = APIClient().post("/api/trips/analyze/", payload(), format="json")
    assert res.status_code == 201, res.content
    d = res.json()
    assert d["routing_source"] == "demo" and d["weather_source"] == "open-meteo"
    assert any("Demo routing" in w for w in d["warnings"])
    assert d["outcome"] == "SAFE_ROUTE_FOUND" and len(d["routes"]) == 3
    assert sum(r["is_recommended"] for r in d["routes"]) == 1
    rec = next(r for r in d["routes"] if r["is_recommended"])
    assert d["recommendation"]["recommended_route"] == rec["id"] and rec["rank"] == 1
    cp = rec["checkpoints"][1]
    assert cp["distance_miles"] == pytest.approx(25) and cp["risk"]["overall"] == "LOW"
    assert cp["wind_mph"] == pytest.approx(10 / 1.609344, abs=0.01) and len(cp["hourly_series"]) == 49
    # database persistence and relationships
    trip = Trip.objects.get(pk=d["id"])
    assert trip.routes.count() == 3
    n_cp = WeatherCheckpoint.objects.filter(route__trip=trip).count()
    assert n_cp == sum(len(r["checkpoints"]) for r in d["routes"])
    assert RiskAssessment.objects.filter(checkpoint__route__trip=trip).count() == n_cp
    for r in trip.routes.all():
        assert sum(c.segment_miles for c in r.checkpoints.all()) == pytest.approx(r.distance_miles, abs=0.01)


@responses.activate
def test_high_wind_heavy_load_makes_all_routes_unsafe():
    mock_open_meteo(wind_kmh=50 * 1.609344)   # 50 mph everywhere
    d = APIClient().post("/api/trips/analyze/", payload(load_lbs=35000), format="json").json()
    assert d["outcome"] == "NO_SAFE_ROUTE"
    assert d["recommendation"]["recommended_route"] is None
    assert all(r["status"] == "UNSAFE" and not r["is_recommended"] for r in d["routes"])
    light = APIClient().post("/api/trips/analyze/", payload(load_lbs=30000), format="json").json()
    assert light["outcome"] == "SAFE_ROUTE_FOUND"          # same wind, load at the limit -> SEVERE, not NO TRAVEL
    assert light["routes"][0]["severe_miles"] == pytest.approx(light["routes"][0]["distance_miles"], abs=0.01)


@responses.activate
def test_storm_on_one_corridor_steers_recommendation():
    # Strong wind only south of 40.3N: the southern arc (corridor C) crosses it, so it must not win.
    mock_open_meteo(wind_by_lon=lambda lat, lon: 70.0 if lat < 40.0 and lon < -87.0 else 10.0)
    d = APIClient().post("/api/trips/analyze/", payload(), format="json").json()
    rec = next(r for r in d["routes"] if r["is_recommended"])
    assert rec["severe_miles"] == min(r["severe_miles"] for r in d["routes"])


@responses.activate
def test_weather_outage_returns_503_with_clear_message():
    responses.add(responses.GET, OM, status=503, json={})
    res = APIClient().post("/api/trips/analyze/", payload(), format="json")
    assert res.status_code == 503
    assert res.json()["error"]["code"] == "weather_unavailable"
    assert Trip.objects.count() == 0


@pytest.mark.parametrize("override,message", [
    ({"interval_miles": 30}, "10, 25 or 50"),
    ({"load_lbs": 150000}, "100,000"),
    ({"load_lbs": -1}, "negative"),
    ({"departure_at": (datetime.now(timezone.utc) - timedelta(hours=3)).isoformat()}, "in the past"),
    ({"departure_at": (datetime.now(timezone.utc) + timedelta(days=20)).isoformat()}, "16-day"),
    ({"destination": {"label": "Chicago", "latitude": 41.8781, "longitude": -87.6298}}, "different from the origin"),
    ({"origin": {"label": "X", "latitude": 95, "longitude": 0}}, "Latitude"),
])
def test_validation_errors(override, message):
    res = APIClient().post("/api/trips/analyze/", payload(**override), format="json")
    assert res.status_code == 400
    err = res.json()["error"]
    assert err["code"] == "validation_error" and message.lower() in json.dumps(err).lower()


@responses.activate
def test_history_list_retrieve_delete():
    mock_open_meteo()
    c = APIClient()
    tid = c.post("/api/trips/analyze/", payload(), format="json").json()["id"]
    lst = c.get("/api/trips/").json()
    assert lst["count"] == 1
    item = lst["results"][0]
    assert item["recommended_route"]["name"] and item["risk_summary"]["status"] == "SAFE" and item["route_count"] == 3
    assert c.get(f"/api/trips/{tid}/").json()["id"] == tid
    assert c.get("/api/trips/?outcome=NO_SAFE_ROUTE").json()["count"] == 0
    assert c.delete(f"/api/trips/{tid}/").status_code == 204
    assert c.get(f"/api/trips/{tid}/").status_code == 404
    assert WeatherCheckpoint.objects.count() == 0 and Route.objects.count() == 0   # cascade


@responses.activate
def test_analytics_summary():
    mock_open_meteo()
    APIClient().post("/api/trips/analyze/", payload(), format="json")
    s = APIClient().get("/api/analytics/summary/").json()
    assert s["totals"]["trips"] == 1 and s["totals"]["routes_analyzed"] == 3 and s["totals"]["recommended_routes"] == 1
    assert s["checkpoint_levels"]["LOW"] > 0 and s["risk_miles"]["LOW"] > 0
    assert len(s["recent_trips"][0]["routes"]) == 3


def test_geocode_demo_and_validation():
    c = APIClient()
    d = c.get("/api/geocode/?q=chic").json()
    assert d["is_demo"] and d["results"][0]["label"] == "Chicago, IL"
    assert c.get("/api/geocode/?q=c").status_code == 400


def test_config_health_thresholds_and_evaluate():
    c = APIClient()
    cfg = c.get("/api/config/").json()
    assert cfg["routing"]["is_demo"] is True and cfg["weather"]["is_demo"] is False
    assert c.get("/api/health/").json()["database"] == "ok"
    assert "wind_mph" in c.get("/api/risk/thresholds/").json()
    r = c.post("/api/risk/evaluate/", {"wind_mph": 40, "rain_in_hr": 0, "snow_in_hr": 0, "load_lbs": 45000},
               format="json").json()
    assert r["overall"] == "SEVERE" and r["load"] == "SEVERE"


def test_dataset_endpoint():
    res = APIClient().get("/api/analytics/dataset/")
    assert res.status_code == 200
    d = res.json()
    assert d["insights"]["location"]["latitude"] == pytest.approx(52.51, abs=0.01)
    assert d["model_evaluation"]["results"]


def test_dataset_endpoint_missing_reports(settings, tmp_path):
    settings.DATASET_PROCESSED_DIR = tmp_path
    res = APIClient().get("/api/analytics/dataset/")
    assert res.status_code == 404 and res.json()["error"]["code"] == "dataset_reports_missing"


@responses.activate
def test_load_sensitivity_applies_load_rules_to_stored_weather():
    mock_open_meteo(wind_kmh=47 * 1.609344)   # 47 mph everywhere: SEVERE light, NO TRAVEL above 30,000 lb
    trip = APIClient().post("/api/trips/analyze/", payload(load_lbs=10000), format="json").json()
    r = APIClient().get(f"/api/trips/{trip['id']}/load-sensitivity/", {"loads": "20000,30000,30001"})
    assert r.status_code == 200, r.content
    rows = {row["load_lbs"]: row for row in r.json()["routes"][0]["rows"]}
    assert rows[30000]["status"] == "SAFE" and rows[30000]["max_risk"] == 4
    assert rows[30001]["status"] == "UNSAFE" and rows[30001]["max_risk"] == 5


@responses.activate
def test_load_sensitivity_rejects_bad_loads():
    mock_open_meteo()
    trip = APIClient().post("/api/trips/analyze/", payload(), format="json").json()
    r = APIClient().get(f"/api/trips/{trip['id']}/load-sensitivity/", {"loads": "abc"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "validation_error"
