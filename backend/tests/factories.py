"""Helpers to build Open-Meteo / Mapbox payloads shaped exactly like the documented APIs."""
from datetime import datetime, timedelta, timezone

from routing.providers import RouteOption


def om_location(lat, lon, start: datetime, hours: int, wind_kmh=10.0, gust_kmh=20.0, rain_mm=0.0, showers_mm=0.0,
                snow_cm=0.0, temp_c=0.0, overrides=None):
    """One location in an Open-Meteo forecast response. overrides: {hour_index: {var: value}}."""
    times = [(start + timedelta(hours=h)).strftime("%Y-%m-%dT%H:%M") for h in range(hours)]
    hourly = {"time": times, "wind_speed_10m": [wind_kmh] * hours, "wind_gusts_10m": [gust_kmh] * hours,
              "rain": [rain_mm] * hours, "showers": [showers_mm] * hours, "snowfall": [snow_cm] * hours,
              "temperature_2m": [temp_c] * hours, "weather_code": [3] * hours}
    for h, values in (overrides or {}).items():
        for k, v in values.items():
            hourly[k][h] = v
    return {"latitude": lat, "longitude": lon, "generationtime_ms": 0.1, "utc_offset_seconds": 0, "timezone": "GMT",
            "timezone_abbreviation": "GMT", "elevation": 200.0,
            "hourly_units": {"time": "iso8601", "wind_speed_10m": "km/h", "wind_gusts_10m": "km/h", "rain": "mm",
                             "showers": "mm", "snowfall": "cm", "temperature_2m": "°C", "weather_code": "wmo code"},
            "hourly": hourly}


def line(lon0, lat0, lon1, lat1, n=40):
    return [[lon0 + (lon1 - lon0) * i / n, lat0 + (lat1 - lat0) * i / n] for i in range(n + 1)]


class FakeProvider:
    """Routing provider returning fixed routes (used to test the orchestrator without Mapbox)."""
    source = "mapbox"
    name = "Fake"

    def __init__(self, routes):
        self._routes = routes

    def routes(self, origin, destination):
        return self._routes


def route_option(i, coords, miles, hours, name=None):
    return RouteOption(index=i, name=name or f"Route {chr(65 + i)}", summary="I-00", distance_miles=miles,
                       duration_seconds=hours * 3600, coordinates=coords, source="mapbox")


def utc(*args):
    return datetime(*args, tzinfo=timezone.utc)
