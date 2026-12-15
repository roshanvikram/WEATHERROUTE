import json

import pytest
import responses
from accounts.models import AuthToken
from rest_framework.test import APIClient

import ai.agents as agents_mod
from routing.providers import DemoProvider

from .test_ai import FakeClient, text, tool_use
from .test_api import mock_open_meteo, payload

pytestmark = pytest.mark.django_db
PW = "Truck-Route-2026"


def signup(c=None, email="ana@example.com", name="Ana", password=PW):
    c = c or APIClient()
    return c.post("/api/auth/register/", {"name": name, "email": email, "password": password}, format="json")


def authed(email="ana@example.com"):
    r = signup(email=email)
    assert r.status_code == 201, r.content
    c = APIClient()
    c.credentials(HTTP_AUTHORIZATION=f"Token {r.json()['token']}")
    return c, r.json()


def test_register_login_me_logout():
    r = signup(email="  Ana@Example.com ")
    assert r.status_code == 201
    body = r.json()
    assert body["user"] == {**body["user"], "name": "Ana", "email": "ana@example.com"} and len(body["token"]) == 40

    # same email again (any case) is refused
    dup = signup(email="ANA@example.com")
    assert dup.status_code == 400 and "already exists" in dup.json()["error"]["message"]

    c = APIClient()
    bad = c.post("/api/auth/login/", {"email": "ana@example.com", "password": "wrong-password"}, format="json")
    assert bad.status_code == 401 and bad.json()["error"]["code"] == "invalid_credentials"
    ok = c.post("/api/auth/login/", {"email": "ANA@example.com", "password": PW}, format="json")
    assert ok.status_code == 200 and ok.json()["token"] != body["token"]  # one token per sign-in

    c.credentials(HTTP_AUTHORIZATION=f"Token {ok.json()['token']}")
    assert c.get("/api/auth/me/").json()["user"]["email"] == "ana@example.com"
    assert c.patch("/api/auth/me/", {"name": "Ana Driver"}, format="json").json()["user"]["name"] == "Ana Driver"
    assert c.post("/api/auth/logout/").status_code == 204
    assert not AuthToken.objects.filter(key=ok.json()["token"]).exists()
    assert c.get("/api/auth/me/").status_code == 401


def test_sign_out_on_one_device_keeps_the_others_signed_in():
    signup()
    devices = []
    for _ in range(2):
        tok = APIClient().post("/api/auth/login/", {"email": "ana@example.com", "password": PW}, format="json").json()["token"]
        c = APIClient()
        c.credentials(HTTP_AUTHORIZATION=f"Token {tok}")
        devices.append(c)
    assert devices[0].post("/api/auth/logout/").status_code == 204
    assert devices[0].get("/api/auth/me/").status_code == 401
    assert devices[1].get("/api/auth/me/").status_code == 200


def test_stale_token_never_blocks_signing_in_or_up():
    stale = APIClient()
    stale.credentials(HTTP_AUTHORIZATION="Token " + "x" * 40)
    assert signup(stale).status_code == 201
    r = stale.post("/api/auth/login/", {"email": "ana@example.com", "password": PW}, format="json")
    assert r.status_code == 200 and r.json()["user"]["email"] == "ana@example.com"


@pytest.mark.parametrize("override,field", [
    ({"password": "short1"}, "password"),           # too short
    ({"password": "password123"}, "password"),      # too common
    ({"password": "12345678901"}, "password"),      # numeric only
    ({"email": "not-an-email"}, "email"),
    ({"name": ""}, "name"),
])
def test_register_validation(override, field):
    body = {"name": "Ana", "email": "ana@example.com", "password": PW, **override}
    r = APIClient().post("/api/auth/register/", body, format="json")
    assert r.status_code == 400 and field in r.json()["error"]["details"]


def test_me_requires_token_and_bad_token_rejected():
    assert APIClient().get("/api/auth/me/").status_code == 401
    c = APIClient()
    c.credentials(HTTP_AUTHORIZATION="Token " + "x" * 40)
    assert c.get("/api/auth/me/").status_code == 401


def test_change_password_rotates_token():
    c, s = authed()
    wrong = c.post("/api/auth/password/", {"current_password": "nope", "new_password": "Another-Pass-77"}, format="json")
    assert wrong.status_code == 400
    weak = c.post("/api/auth/password/", {"current_password": PW, "new_password": "123"}, format="json")
    assert weak.status_code == 400
    r = c.post("/api/auth/password/", {"current_password": PW, "new_password": "Another-Pass-77"}, format="json")
    assert r.status_code == 200 and r.json()["token"] != s["token"]
    assert c.get("/api/auth/me/").status_code == 401  # old token revoked
    other = APIClient()
    other.credentials(HTTP_AUTHORIZATION=f"Token {r.json()['token']}")
    assert other.get("/api/auth/me/").status_code == 200  # the device that changed it stays signed in
    login = APIClient().post("/api/auth/login/", {"email": "ana@example.com", "password": "Another-Pass-77"},
                             format="json")
    assert login.status_code == 200


def test_login_is_rate_limited(settings):
    settings.REST_FRAMEWORK = {**settings.REST_FRAMEWORK,
                               "DEFAULT_THROTTLE_RATES": {**settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"],
                                                          "auth": "3/minute"}}
    from rest_framework.throttling import SimpleRateThrottle
    SimpleRateThrottle.THROTTLE_RATES = settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]
    try:
        c = APIClient()
        codes = [c.post("/api/auth/login/", {"email": "x@example.com", "password": "nope"}, format="json").status_code
                 for _ in range(4)]
    finally:
        from rest_framework.settings import api_settings
        SimpleRateThrottle.THROTTLE_RATES = api_settings.DEFAULT_THROTTLE_RATES
    assert codes == [401, 401, 401, 429]


@responses.activate
def test_trips_are_private_per_user():
    mock_open_meteo()
    ana, _ = authed("ana@example.com")
    bo, _ = authed("bo@example.com")
    anon = APIClient()

    t_ana = ana.post("/api/trips/analyze/", payload(), format="json").json()["id"]
    t_anon = anon.post("/api/trips/analyze/", payload(), format="json").json()["id"]

    assert [t["id"] for t in ana.get("/api/trips/").json()["results"]] == [t_ana]
    assert bo.get("/api/trips/").json()["count"] == 0
    assert [t["id"] for t in anon.get("/api/trips/").json()["results"]] == [t_anon]

    for c in (bo, anon):
        assert c.get(f"/api/trips/{t_ana}/").status_code == 404
        assert c.get(f"/api/trips/{t_ana}/load-sensitivity/").status_code == 404
        assert c.delete(f"/api/trips/{t_ana}/").status_code == 404
    assert ana.get(f"/api/trips/{t_ana}/").status_code == 200
    assert ana.get(f"/api/trips/{t_anon}/").status_code == 404

    assert ana.get("/api/analytics/summary/").json()["totals"]["trips"] == 1
    assert bo.get("/api/analytics/summary/").json()["totals"]["trips"] == 0


@responses.activate
def test_agents_cannot_read_other_users_trips(settings, monkeypatch):
    settings.ANTHROPIC_API_KEY = "sk-test"
    mock_open_meteo()
    ana, _ = authed("ana@example.com")
    bo, _ = authed("bo@example.com")
    t_ana = ana.post("/api/trips/analyze/", payload(), format="json").json()["id"]

    # Bo cannot point a trip agent at Ana's trip
    r = bo.post("/api/ai/agents/briefing/run/", {"trip_id": t_ana}, format="json")
    assert r.status_code == 404
    # ...nor make the copilot fetch it by id through a tool
    fake = FakeClient([{"content": [tool_use("get_trip", {"trip_id": t_ana})], "stop": "tool_use"},
                       {"content": [text("Cannot see it.")], "stop": "end_turn"}])
    monkeypatch.setattr(agents_mod, "get_client", lambda: fake)
    r = bo.post("/api/ai/agents/copilot/run/", {"message": "open that trip"}, format="json")
    events = [json.loads(x[6:]) for x in b"".join(r.streaming_content).decode().split("\n\n") if x]
    result = next(e for e in events if e["type"] == "tool_result")
    assert result["ok"] is False

    # Ana can
    fake2 = FakeClient([{"content": [tool_use("get_trip", {"trip_id": t_ana})], "stop": "tool_use"},
                        {"content": [text("Here it is.")], "stop": "end_turn"}])
    monkeypatch.setattr(agents_mod, "get_client", lambda: fake2)
    r = ana.post("/api/ai/agents/briefing/run/", {"trip_id": t_ana}, format="json")
    events = [json.loads(x[6:]) for x in b"".join(r.streaming_content).decode().split("\n\n") if x]
    assert next(e for e in events if e["type"] == "tool_result")["ok"] is True


@pytest.mark.parametrize("q,first", [("Dallas, TX", "Dallas, TX"), ("dallas tx", "Dallas, TX"), ("Dall", "Dallas, TX"),
                                     ("Salt Lake City, UT", "Salt Lake City, UT")])
def test_demo_geocoder_matches_its_own_labels(q, first):
    assert DemoProvider().geocode(q)[0].label == first


# ---------------------------------------------------------------- worldwide geocoding
GEO = "https://geocoding-api.open-meteo.com/v1/search"


def _om(name, lat, lon, admin1, country, cc, pop):
    return {"name": name, "latitude": lat, "longitude": lon, "admin1": admin1, "country": country,
            "country_code": cc, "population": pop}


@responses.activate
def test_open_meteo_geocoder_worldwide(settings):
    settings.GEOCODER = "open-meteo"
    responses.add(responses.GET, GEO, json={"results": [
        _om("Coimbatore", 11.00555, 76.96612, "Tamil Nadu", "India", "IN", 2136916)]})
    r = APIClient().get("/api/geocode/?q=Coimbatore")
    body = r.json()
    assert r.status_code == 200 and body["source"] == "open-meteo" and body["is_demo"] is False
    assert body["results"][0]["label"] == "Coimbatore, Tamil Nadu, India"
    assert "name=Coimbatore" in responses.calls[0].request.url


@responses.activate
def test_open_meteo_geocoder_ranks_by_region_hint(settings):
    settings.GEOCODER = "open-meteo"
    responses.add(responses.GET, GEO, json={"results": [
        _om("Paris", 48.85, 2.35, "Île-de-France", "France", "FR", 2138551),
        _om("Paris", 33.66, -95.55, "Texas", "United States", "US", 24782)]})
    assert DemoProvider().geocode("Paris, TX")[0].label == "Paris, Texas, United States"
    assert "name=Paris&" in responses.calls[0].request.url  # searched by name only
    assert DemoProvider().geocode("Paris, France")[0].label == "Paris, Île-de-France, France"


@responses.activate
def test_geocoder_falls_back_to_builtin_list_when_offline(settings):
    settings.GEOCODER = "open-meteo"
    responses.add(responses.GET, GEO, status=503)
    r = APIClient().get("/api/geocode/?q=Dallas")
    assert r.json()["source"] == "demo" and r.json()["results"][0]["label"] == "Dallas, TX"


def test_demo_routing_refuses_intercontinental_trips():
    from core.exceptions import RouteNotFound
    with pytest.raises(RouteNotFound, match="intercontinental"):
        DemoProvider().routes((76.97, 11.0), (-87.63, 41.88))  # Coimbatore -> Chicago
    assert len(DemoProvider().routes((76.97, 11.0), (80.27, 13.08))) == 3  # Coimbatore -> Chennai


@responses.activate
def test_open_meteo_geocoder_prefers_bigger_exact_match(settings):
    settings.GEOCODER = "open-meteo"
    responses.add(responses.GET, GEO, json={"results": [
        _om("Kochi", 33.56, 133.53, "Kochi", "Japan", "JP", 332059),
        _om("Kochi", 9.94, 76.26, "Kerala", "India", "IN", 633553),
        _om("Kōchi", 34.9, 138.1, "Shizuoka", "Japan", "JP", 7203)]})
    labels = [p.label for p in DemoProvider().geocode("Kochi")]
    assert labels == ["Kochi, Kerala, India", "Kochi, Japan", "Kōchi, Shizuoka, Japan"]
