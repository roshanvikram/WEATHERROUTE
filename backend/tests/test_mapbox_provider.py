import pytest
import responses

from core.exceptions import ExternalServiceError, RouteNotFound
from routing.providers import DemoProvider, MapboxProvider, get_provider

from .factories import line

DIRECTIONS = "https://api.mapbox.com/directions/v5/mapbox/driving/"


def mapbox_route(coords, meters, seconds, summary):
    n = len(coords) - 1
    return {"distance": meters, "duration": seconds, "weight": seconds,
            "geometry": {"type": "LineString", "coordinates": coords},
            "legs": [{"summary": summary, "distance": meters, "duration": seconds,
                      "annotation": {"distance": [meters / n] * n, "duration": [seconds / n] * n}}]}


@responses.activate
def test_mapbox_routes_parsed_without_fabrication():
    coords = line(-87.63, 41.88, -86.16, 39.77)
    responses.add(responses.GET, DIRECTIONS + "-87.630000,41.880000;-86.160000,39.770000", json={
        "code": "Ok", "routes": [mapbox_route(coords, 296_000, 10_000, "I 65"),
                                 mapbox_route(coords, 310_000, 10_800, "US 41")]})
    routes = MapboxProvider("pk.test").routes((-87.63, 41.88), (-86.16, 39.77))
    assert len(routes) == 2   # only what Mapbox returned
    assert routes[0].distance_miles == pytest.approx(296_000 / 1609.344)
    assert routes[0].name == "Route A via I 65" and len(routes[0].vertex_durations) == len(coords) - 1
    q = responses.calls[0].request.url
    assert "alternatives=true" in q and "annotations=distance%2Cduration" in q and "access_token=pk.test" in q
    # cached: no second request
    MapboxProvider("pk.test").routes((-87.63, 41.88), (-86.16, 39.77))
    assert len(responses.calls) == 1


@responses.activate
def test_mapbox_no_route_and_auth_errors():
    url = DIRECTIONS + "0.000000,0.000000;1.000000,1.000000"
    responses.add(responses.GET, url, json={"code": "NoRoute", "message": "No route found", "routes": []})
    with pytest.raises(RouteNotFound):
        MapboxProvider("pk.x").routes((0, 0), (1, 1))
    responses.replace(responses.GET, url, status=401, json={"message": "Not Authorized - Invalid Token"})
    with pytest.raises(ExternalServiceError) as e:
        MapboxProvider("pk.y").routes((0, 0), (1, 1))
    assert "credentials" in e.value.message


@responses.activate
def test_mapbox_geocode():
    responses.add(responses.GET, "https://api.mapbox.com/search/geocode/v6/forward", json={"features": [
        {"geometry": {"coordinates": [-87.63, 41.88]},
         "properties": {"full_address": "Chicago, Illinois, United States",
                        "coordinates": {"longitude": -87.63, "latitude": 41.88}}}]})
    places = MapboxProvider("pk.t").geocode("Chicago")
    assert places[0].label.startswith("Chicago") and places[0].latitude == 41.88


def test_provider_selection(settings):
    settings.MAPBOX_ACCESS_TOKEN = ""
    assert isinstance(get_provider(), DemoProvider)
    settings.MAPBOX_ACCESS_TOKEN = "pk.abc"
    assert isinstance(get_provider(), MapboxProvider)
    settings.FORCE_DEMO_ROUTING = True
    assert isinstance(get_provider(), DemoProvider)


def test_demo_routes_are_labelled_and_distinct():
    routes = DemoProvider().routes((-87.63, 41.88), (-104.99, 39.74))
    assert len(routes) == 3 and all(r.source == "demo" and "demo" in r.name.lower() for r in routes)
    assert routes[0].distance_miles < routes[1].distance_miles and routes[0].distance_miles < routes[2].distance_miles
    assert routes[0].coordinates[0] == [-87.63, 41.88] and routes[0].coordinates[-1] == [-104.99, 39.74]
    with pytest.raises(RouteNotFound):
        DemoProvider().routes((1, 1), (1, 1))
