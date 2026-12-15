import json
import math
from datetime import datetime, timedelta, timezone

import numpy as np
import pytest
import responses
from rest_framework.test import APIClient

from deep.data import parse
from deep.lab import FEATURES, risk_levels, run_lab
from deep.nn import MLP, Standardizer, kmeans

OM = "https://api.open-meteo.com/v1/forecast"


def synthetic_raw(days_past=40, days_future=10, seed=0, storm=True):
    """A plausible hourly series (diurnal temperature, wandering wind, occasional rain/snow) in Open-Meteo shape."""
    rng = np.random.default_rng(seed)
    start = (datetime.now(timezone.utc) - timedelta(days=days_past)).replace(minute=0, second=0, microsecond=0)
    n = 24 * (days_past + days_future)
    t = np.arange(n)
    temp = 2 + 8 * np.sin(2 * np.pi * (t % 24) / 24) + np.cumsum(rng.normal(0, 0.3, n)) * 0.2
    wind = np.clip(20 + 12 * np.sin(t / 37) + np.cumsum(rng.normal(0, 1, n)) * 0.3, 0, None)
    if storm:
        wind[n // 3: n // 3 + 30] += 60      # a windstorm in the history
    rain = np.where(rng.random(n) < 0.08, rng.gamma(1.5, 1.2, n), 0.0)
    snow = np.where((temp < 0) & (rng.random(n) < 0.1), rng.gamma(1.2, 0.6, n), 0.0)
    hourly = {
        "time": [(start + timedelta(hours=int(i))).strftime("%Y-%m-%dT%H:%M") for i in t],
        "temperature_2m": temp.tolist(), "relative_humidity_2m": np.clip(70 + 10 * np.sin(t / 11), 0, 100).tolist(),
        "dew_point_2m": (temp - 3).tolist(), "pressure_msl": (1013 + 8 * np.sin(t / 50)).tolist(),
        "cloud_cover": np.clip(50 + 40 * np.sin(t / 17), 0, 100).tolist(), "wind_speed_10m": wind.tolist(),
        "wind_gusts_10m": (wind * 1.6).tolist(), "wind_direction_10m": ((t * 7) % 360).tolist(),
        "rain": rain.tolist(), "showers": np.zeros(n).tolist(), "snowfall": snow.tolist(),
        "visibility": np.full(n, 20000.0).tolist(), "weather_code": np.zeros(n).tolist(),
    }
    return {"hourly": hourly, "hourly_units": {"wind_speed_10m": "km/h", "rain": "mm", "snowfall": "cm"}}


def test_mlp_regression_beats_variance_and_restores_best_weights():
    rng = np.random.default_rng(1)
    X = rng.normal(size=(600, 3))
    y = (X[:, 0] * 2 - X[:, 1] ** 2)[:, None]
    m = MLP([3, 32, 16, 1], seed=0)
    rep = m.fit(X[:500], y[:500], X[500:], y[500:], epochs=250)
    assert m.loss(X[500:], y[500:]) < 0.1 * float(np.var(y))
    assert rep.best_epoch >= 1 and min(rep.val_loss) == pytest.approx(m.loss(X[500:], y[500:]), rel=1e-4)


def test_softmax_and_sigmoid_heads_learn_separable_data():
    rng = np.random.default_rng(2)
    X = rng.normal(size=(400, 2))
    y = (X[:, 0] + X[:, 1] > 0).astype(float)
    sig = MLP([2, 8, 1], head="sigmoid")
    sig.fit(X, y, epochs=150)
    assert np.mean((sig.predict(X)[:, 0] > 0.5) == y) > 0.95
    soft = MLP([2, 8, 2], head="softmax")
    soft.fit(X, np.eye(2)[y.astype(int)], epochs=150)
    assert np.allclose(soft.predict(X).sum(1), 1)


def test_input_gradient_matches_finite_differences():
    rng = np.random.default_rng(3)
    m = MLP([4, 6, 5, 2], activations=["tanh", "tanh"], seed=4)
    x = rng.normal(size=(1, 4))
    g = m.input_gradient(x, 1)[0]
    eps = 1e-6
    num = [(m.predict(x + eps * np.eye(4)[i])[0, 1] - m.predict(x - eps * np.eye(4)[i])[0, 1]) / (2 * eps) for i in range(4)]
    assert np.allclose(g, num, atol=1e-6)


def test_kmeans_and_standardizer():
    X = np.vstack([np.random.default_rng(0).normal(c, 0.1, (50, 2)) for c in (0, 5, 10)])
    C, lab = kmeans(X, 3)
    assert sorted(np.round(C[:, 0]).astype(int).tolist()) == [0, 5, 10]
    s = Standardizer().fit(np.array([[1.0, 5.0], [3.0, 5.0]]))
    assert np.allclose(s.transform([[2.0, 5.0]]), [[0.0, 0.0]])


def test_parse_converts_units_and_finds_now():
    s = parse(synthetic_raw(), 40.0, -100.0, datetime.now(timezone.utc))
    assert s.n == 24 * 50
    assert abs(s.v["wind_mph"][0] - synthetic_raw()["hourly"]["wind_speed_10m"][0] * 0.621371) < 1e-9
    assert s.times[s.now_index] <= datetime.now(timezone.utc) < s.times[s.now_index] + timedelta(hours=1)


def test_lab_runs_all_features_and_never_changes_rule_levels():
    s = parse(synthetic_raw(), 40.0, -100.0, datetime.now(timezone.utc))
    r = run_lab(s, 42000)
    for key in ("wind_nowcast", "gust", "risk_outlook", "hazard", "saliency", "anomaly", "regimes", "analogs",
                "precip_type", "models"):
        assert key in r
    json.dumps(r, allow_nan=False)    # strict JSON: no NaN/inf leaks to the browser
    assert [h["h"] for h in r["wind_nowcast"]["horizons"]] == [1, 3, 6, 12]
    assert len(r["models"]) >= 6
    # the hazard series quotes the rule engine's level for each hour, unchanged
    levels = risk_levels(s, 42000)
    for row in r["hazard"].get("series", []):
        i = [t.isoformat() for t in s.times].index(row["t"])
        assert row["rule_level"] == levels[i]
    if r["saliency"]["status"] == "ok":
        assert {x["feature"] for x in r["saliency"]["ranking"]} == set(FEATURES)
        assert math.isclose(sum(x["importance"] for x in r["saliency"]["ranking"]), 1.0, abs_tol=0.01)


def test_lab_reports_single_class_instead_of_fake_probabilities():
    raw = synthetic_raw(storm=False)
    raw["hourly"]["wind_speed_10m"] = [5.0] * len(raw["hourly"]["time"])
    raw["hourly"]["rain"] = [0.0] * len(raw["hourly"]["time"])
    raw["hourly"]["snowfall"] = [0.0] * len(raw["hourly"]["time"])
    r = run_lab(parse(raw, 1, 1, datetime.now(timezone.utc)), 0)
    assert r["hazard"]["status"] == "single_class"
    assert r["risk_outlook"]["status"] == "single_class"
    assert r["precip_type"]["status"] == "single_class"
    assert r["saliency"]["status"] == "unavailable"


@pytest.mark.django_db
@responses.activate
def test_lab_endpoint_uses_live_open_meteo_with_past_days():
    responses.add(responses.GET, OM, json=synthetic_raw())
    res = APIClient().get("/api/dl/lab/", {"lat": 39.74, "lon": -104.99, "load_lbs": 30000})
    assert res.status_code == 200, res.content
    q = responses.calls[0].request.url
    assert "past_days=92" in q and "forecast_days=16" in q
    assert res.json()["cached"] is False
    again = APIClient().get("/api/dl/lab/", {"lat": 39.74, "lon": -104.99, "load_lbs": 30000})
    assert again.json()["cached"] is True and len(responses.calls) == 1


@pytest.mark.django_db
@responses.activate
def test_lab_endpoint_upstream_failure_is_503_and_validates():
    responses.add(responses.GET, OM, status=503, json={})
    res = APIClient().get("/api/dl/lab/", {"lat": 39.74, "lon": -104.99})
    assert res.status_code == 503
    assert APIClient().get("/api/dl/lab/", {"lat": 120, "lon": 0}).status_code == 400
