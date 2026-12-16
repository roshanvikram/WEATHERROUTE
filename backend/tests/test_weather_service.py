import json
from datetime import date, datetime, timedelta, timezone
from urllib.parse import parse_qs, urlparse

import pytest
import requests
import responses

from core.exceptions import ExternalServiceError, ServiceUnavailable
from weather.services import (OpenMeteoClient, PointForecast, ceil_hour, horizon_end, hourly_series, request_window,
                              sample_at)

from .factories import om_location, utc

URL = "https://api.open-meteo.com/v1/forecast"
NOW = utc(2026, 12, 15, 6)


def pf_from(payload):
    hourly = payload["hourly"]
    times = [datetime.fromisoformat(t).replace(tzinfo=timezone.utc) for t in hourly["time"]]
    return PointForecast(payload["latitude"], payload["longitude"], times, {k: v for k, v in hourly.items() if k != "time"})


def test_ceil_hour():
    assert ceil_hour(utc(2026, 1, 1, 10)) == utc(2026, 1, 1, 10)
    assert ceil_hour(utc(2026, 1, 1, 10, 0, 1)) == utc(2026, 1, 1, 11)


def test_precip_uses_hour_containing_arrival_and_wind_is_interpolated():
    start = utc(2026, 12, 16, 0)
    payload = om_location(40, -100, start, 24, overrides={
        10: {"wind_speed_10m": 40.2336, "rain": 1.0}, 11: {"wind_speed_10m": 80.4672, "rain": 6.35, "showers": 6.35,
                                                           "snowfall": 2.54}})
    pf = pf_from(payload)
    s = sample_at(pf, utc(2026, 12, 16, 10, 30), now=NOW)
    # 10:30 lies in the hour ending 11:00 -> precipitation of the 11:00 stamp
    assert s.forecast_time == utc(2026, 12, 16, 11)
    assert s.rain_in_hr == pytest.approx(0.5)          # (6.35 + 6.35) mm / 25.4
    assert s.snow_in_hr == pytest.approx(1.0)          # 2.54 cm / 2.54
    assert s.wind_mph == pytest.approx(37.5)           # halfway between 25 and 50 mph
    assert s.status == "ok"
    on_hour = sample_at(pf, utc(2026, 12, 16, 10), now=NOW)
    assert on_hour.wind_mph == pytest.approx(25) and on_hour.rain_in_hr == pytest.approx(1 / 25.4)


def test_missing_values_are_reported_not_invented():
    start = utc(2026, 12, 16, 0)
    pf = pf_from(om_location(40, -100, start, 24, overrides={5: {"rain": None}}))
    s = sample_at(pf, utc(2026, 12, 16, 5), now=NOW)
    assert s.status == "partial" and s.rain_in_hr is None and s.missing == ["rain"]
    pf2 = pf_from(om_location(40, -100, start, 24, overrides={5: {"rain": None, "snowfall": None,
                                                                  "wind_speed_10m": None}}))
    assert sample_at(pf2, utc(2026, 12, 16, 5), now=NOW).status == "unavailable"


def test_beyond_horizon_and_errors():
    start = utc(2026, 12, 16, 0)
    pf = pf_from(om_location(40, -100, start, 24))
    assert sample_at(pf, utc(2026, 12, 17, 5), now=NOW).status == "beyond_horizon"
    assert sample_at(pf, horizon_end(NOW) + timedelta(hours=1), now=NOW).status == "beyond_horizon"
    assert sample_at(PointForecast(1, 1, error="down"), start, now=NOW).status == "unavailable"


def test_horizon_and_request_window():
    assert horizon_end(NOW) == utc(2026, 12, 30, 23)
    s, e, hours = request_window(utc(2026, 12, 15, 8, 20), 20 * 3600, now=NOW)
    assert (s, e, hours) == (date(2026, 12, 15), date(2026, 12, 17), 48)
    s, e, hours = request_window(utc(2026, 12, 29, 8), 60 * 3600, now=NOW)
    assert e == date(2026, 12, 30) and hours == 61   # clipped to the horizon
    assert request_window(utc(2027, 1, 5), 3600, now=NOW) is None


def test_hourly_series_marks_gaps():
    start = utc(2026, 12, 16, 0)
    pf = pf_from(om_location(40, -100, start, 10))
    series = hourly_series(pf, utc(2026, 12, 16, 2, 30), 12)
    assert series[0]["t"].startswith("2026-12-16T02:00") and series[0]["wind_mph"] is not None
    assert series[-1]["wind_mph"] is None   # beyond available data -> None, not extrapolated


@responses.activate
def test_batching_dedup_and_cache():
    start = utc(2026, 12, 16, 0)

    def callback(request):
        q = parse_qs(urlparse(request.url).query)
        lats = q["latitude"][0].split(",")
        lons = q["longitude"][0].split(",")
        body = [om_location(float(a), float(b), start, 48) for a, b in zip(lats, lons)]
        return 200, {}, json.dumps(body if len(body) > 1 else body[0])

    responses.add_callback(responses.GET, URL, callback=callback)
    points = [(40 + i * 0.1, -100.0) for i in range(120)] + [(40.001, -100.001)]  # last dedups with first
    client = OpenMeteoClient(batch_size=50)
    out = client.fetch(points, date(2026, 12, 16), date(2026, 12, 17))
    assert len(out) == 121 and len(responses.calls) == 3       # 120 unique points / 50 per request
    assert out[0] is out[-1] or out[0].latitude == out[-1].latitude
    q = parse_qs(urlparse(responses.calls[0].request.url).query)
    assert q["timezone"] == ["GMT"] and "wind_gusts_10m" in q["hourly"][0] and q["start_date"] == ["2026-12-16"]
    client.fetch(points[:10], date(2026, 12, 16), date(2026, 12, 17))
    assert len(responses.calls) == 3 and client.cache_hits == 10      # served from cache


@responses.activate
def test_single_location_response_is_a_dict():
    start = utc(2026, 12, 16, 0)
    responses.add(responses.GET, URL, json=om_location(40, -100, start, 24))
    out = OpenMeteoClient().fetch([(40, -100)], date(2026, 12, 16), date(2026, 12, 16))
    assert len(out[0].times) == 24 and out[0].error is None


@responses.activate
def test_api_error_marks_points_unavailable():
    responses.add(responses.GET, URL, json={"error": True, "reason": "Parameter 'start_date' is out of range"},
                  status=400)
    out = OpenMeteoClient().fetch([(40, -100), (41, -101)], date(2026, 12, 16), date(2026, 12, 16))
    assert all("start_date" in pf.error for pf in out)


@responses.activate
def test_unit_mismatch_is_rejected():
    payload = om_location(40, -100, utc(2026, 12, 16), 4)
    payload["hourly_units"]["wind_speed_10m"] = "mph"
    responses.add(responses.GET, URL, json=payload)
    out = OpenMeteoClient().fetch([(40, -100)], date(2026, 12, 16), date(2026, 12, 16))
    assert "expected 'km/h'" in out[0].error


@responses.activate
def test_timeouts_and_connection_errors_raise_clear_errors():
    from core.http import get_json
    responses.add(responses.GET, URL, body=requests.ConnectTimeout())
    with pytest.raises(ServiceUnavailable) as e:
        get_json("Open-Meteo", URL)
    assert e.value.error_code == "open_meteo_timeout"
    responses.replace(responses.GET, URL, body=requests.ConnectionError())
    with pytest.raises(ServiceUnavailable):
        get_json("Open-Meteo", URL)
    responses.replace(responses.GET, URL, status=429, json={})
    with pytest.raises(ServiceUnavailable) as e:
        get_json("Open-Meteo", URL)
    assert "rate limit" in e.value.message
    responses.replace(responses.GET, URL, status=401, json={"message": "bad token"})
    with pytest.raises(ExternalServiceError) as e:
        get_json("Mapbox", URL)
    assert e.value.status_code == 502


@responses.activate
def test_retry_policy_retries_server_errors(settings):
    import core.http
    settings.HTTP_MAX_RETRIES = 2
    core.http._session = None
    responses.add(responses.GET, URL, status=503, json={})
    responses.add(responses.GET, URL, status=503, json={})
    responses.add(responses.GET, URL, status=200, json={"ok": True})
    assert core.http.get_json("Open-Meteo", URL) == {"ok": True}
    assert len(responses.calls) == 3


@responses.activate
def test_unreachable_weather_service_stops_after_first_batch():
    """When the network is down, don't spend minutes failing every batch: mark all points and stop."""
    responses.add(responses.GET, URL, body=requests.ConnectionError("Failed to resolve 'api.open-meteo.com'"))
    client = OpenMeteoClient(batch_size=2)
    points = [(40 + i, -100.0) for i in range(6)]          # 3 batches
    out = client.fetch(points, date(2026, 12, 16), date(2026, 12, 17))
    assert len(responses.calls) == 1
    assert all(pf.error and "Could not reach" in pf.error for pf in out)


def test_dns_failure_is_not_retried(settings):
    from urllib3.exceptions import MaxRetryError, NameResolutionError

    import core.http
    settings.HTTP_MAX_RETRIES = 3
    core.http._session = None
    retry = core.http.get_session().get_adapter("https://x").max_retries
    with pytest.raises(MaxRetryError):
        retry.increment("GET", "/", error=NameResolutionError("api.open-meteo.com", None, OSError("nodename")))
    # other connection errors still get their retries
    from urllib3.exceptions import ProtocolError
    assert retry.increment("GET", "/", error=ProtocolError("reset")).total == 2


@responses.activate
def test_daily_limit_is_reported_at_once_not_waited_out():
    """Open-Meteo's daily limit sends Retry-After of many hours; the request must fail fast with a clear message."""
    responses.add(responses.GET, URL, status=429, headers={"Retry-After": "62251"},
                  json={"reason": "Daily API request limit exceeded. Please try again tomorrow.", "error": True})
    import core.http
    core.http._session = None
    client = OpenMeteoClient(batch_size=2)
    out = client.fetch([(40 + i, -100.0) for i in range(6)], date(2026, 12, 16), date(2026, 12, 17))
    assert len(responses.calls) == 1
    assert all("daily request limit" in pf.error for pf in out)


RELAY = "https://relay.example.test/api/weather/relay/"


@responses.activate
def test_refused_connection_uses_the_relay_and_then_skips_the_main_host(settings):
    settings.OPEN_METEO_FALLBACK_URL, settings.WEATHER_RELAY_TOKEN = RELAY, "s3cret"
    start = date(2026, 12, 16)
    responses.add(responses.GET, URL, status=429, json={"reason": "Daily API request limit exceeded.", "error": True})
    responses.add(responses.GET, RELAY, json=om_location(40, -100, start, 24))
    client = OpenMeteoClient()
    assert client.fetch([(40, -100)], start, start)[0].error is None
    assert client.fetch([(41, -100)], start, start)[0].error is None   # main host is not asked again for a while
    assert [c.request.url.split("?")[0] for c in responses.calls] == [URL, RELAY, RELAY]
    assert responses.calls[1].request.headers["X-Relay-Token"] == "s3cret"


@responses.activate
def test_a_bad_request_does_not_use_the_relay(settings):
    settings.OPEN_METEO_FALLBACK_URL = RELAY
    responses.add(responses.GET, URL, status=400, json={"reason": "Bad latitude", "error": True})
    pf = OpenMeteoClient().fetch([(40, -100)], date(2026, 12, 16), date(2026, 12, 16))[0]
    assert "Bad latitude" in pf.error and len(responses.calls) == 1


@pytest.mark.django_db
@responses.activate
def test_relay_needs_the_token_and_forwards_only_forecast_params(settings, client):
    settings.WEATHER_RELAY_TOKEN = ""
    assert client.get("/api/weather/relay/?latitude=40&longitude=-100").status_code == 404   # off when unset
    settings.WEATHER_RELAY_TOKEN = "s3cret"
    assert client.get("/api/weather/relay/?latitude=40&longitude=-100", HTTP_X_RELAY_TOKEN="wrong").status_code == 404
    responses.add(responses.GET, URL, json=om_location(40, -100, date(2026, 12, 16), 24))
    r = client.get("/api/weather/relay/?latitude=40&longitude=-100&apikey=x&evil=1", HTTP_X_RELAY_TOKEN="s3cret")
    assert r.status_code == 200 and r.json()["latitude"] == 40
    sent = parse_qs(urlparse(responses.calls[0].request.url).query)
    assert set(sent) == {"latitude", "longitude"}


@responses.activate
def test_deep_learning_lab_data_also_uses_the_relay(settings):
    from deep.data import fetch_live
    settings.OPEN_METEO_FALLBACK_URL, settings.WEATHER_RELAY_TOKEN = RELAY, "s3cret"
    responses.add(responses.GET, URL, status=429, json={"reason": "Daily API request limit exceeded.", "error": True})
    responses.add(responses.GET, RELAY, status=500, json={"reason": "stop here"})
    with pytest.raises(ExternalServiceError):
        fetch_live(11.0, 77.0)
    sent = parse_qs(urlparse(responses.calls[1].request.url).query)
    assert responses.calls[1].request.url.startswith(RELAY) and "past_days" in sent and "forecast_days" in sent
