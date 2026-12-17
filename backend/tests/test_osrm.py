import re

import pytest
import requests
import responses

from routing.providers import DemoProvider, OsrmProvider, get_provider

BASE = "https://osrm.example.test"
ROUTE_URL = re.compile(r"https://osrm\.example\.test/route/v1/driving/.*")


def osrm_route(coords, seconds_per_step=60.0, summary="I 35"):
    n = len(coords)
    dist = sum(((coords[i + 1][0] - coords[i][0]) ** 2 + (coords[i + 1][1] - coords[i][1]) ** 2) ** 0.5
               for i in range(n - 1)) * 111_000
    return {"distance": dist, "duration": seconds_per_step * (n - 1), "geometry": {"coordinates": coords},
            "legs": [{"summary": summary, "steps": [{}], "annotation": {"duration": [seconds_per_step] * (n - 1)}}]}


def line(lon1, lat1, lon2, lat2, n=30):
    return [[lon1 + (lon2 - lon1) * k / n, lat1 + (lat2 - lat1) * k / n] for k in range(n + 1)]


@pytest.fixture
def osrm(settings):
    settings.OSRM_BASE_URL = BASE
    return settings


def test_osrm_is_used_without_a_mapbox_token(osrm):
    assert isinstance(get_provider(), OsrmProvider)
    osrm.MAPBOX_ACCESS_TOKEN = "pk.test"
    assert get_provider().source == "mapbox"


@responses.activate
def test_real_alternatives_are_used_and_names_come_from_roads(osrm):
    a = osrm_route(line(-96.8, 32.78, -97.52, 35.47), summary="I 35, I 35")
    b = osrm_route(line(-96.8, 32.78, -96.2, 35.0) + line(-96.2, 35.0, -97.52, 35.47)[1:], summary="US 75")
    c = osrm_route(line(-96.8, 32.78, -98.2, 34.0) + line(-98.2, 34.0, -97.52, 35.47)[1:], summary="US 81")
    responses.add(responses.GET, ROUTE_URL, json={"code": "Ok", "routes": [a, b, c]})
    p = OsrmProvider()
    routes = p.routes((-96.8, 32.78), (-97.52, 35.47))
    assert p.source == "osrm" and len(routes) == 3 and len(responses.calls) == 1
    assert routes[0].name == "Route A via I 35"
    assert all(r.vertex_durations and len(r.vertex_durations) == len(r.coordinates) - 1 for r in routes)


@responses.activate
def test_missing_alternatives_come_from_real_routes_via_side_points(osrm):
    direct = osrm_route(line(-96.8, 32.78, -97.52, 35.47))
    east = osrm_route(line(-96.8, 32.78, -96.0, 34.1) + line(-96.0, 34.1, -97.52, 35.47)[1:], 61, "US 69")
    same = osrm_route(line(-96.8, 32.78, -97.52, 35.47), 62)       # a "detour" that is really the same road
    responses.add(responses.GET, ROUTE_URL, json={"code": "Ok", "routes": [direct]})
    responses.add(responses.GET, ROUTE_URL, json={"code": "Ok", "routes": [east]})
    responses.add(responses.GET, ROUTE_URL, json={"code": "Ok", "routes": [same]})
    routes = OsrmProvider().routes((-96.8, 32.78), (-97.52, 35.47))
    assert len(routes) == 2 and len(responses.calls) == 3
    assert ";" in responses.calls[1].request.url.split("/driving/")[1].split("?")[0].replace(";", "", 1)  # via point


@responses.activate
def test_osrm_down_falls_back_to_labelled_demo_routes(osrm):
    responses.add(responses.GET, ROUTE_URL, body=requests.ConnectionError("down"))
    p = OsrmProvider()
    routes = p.routes((-96.8, 32.78), (-97.52, 35.47))
    assert p.source == "demo" and len(routes) == 3 and routes[0].source == "demo"
    assert routes[0].name.startswith("Demo corridor")


@responses.activate
def test_no_road_between_places_is_a_route_not_found(osrm):
    from core.exceptions import RouteNotFound
    responses.add(responses.GET, ROUTE_URL, json={"code": "NoRoute", "routes": []})
    with pytest.raises(RouteNotFound):
        OsrmProvider().routes((-96.8, 32.78), (2.35, 48.85))
