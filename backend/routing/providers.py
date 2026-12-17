"""Routing and geocoding providers.

* MapboxProvider: Mapbox Directions API v5 (driving profile, alternatives) and Geocoding API v6.
* OsrmProvider: real road routes from OSRM (open source, OpenStreetMap roads), no key needed. Used when no Mapbox
  token is configured. When OSRM finds fewer than three routes, the others are real-road routes that OSRM plans
  through a point off to each side. If OSRM cannot be reached, routes fall back to the DemoProvider.
* DemoProvider: synthetic corridors, used only when neither Mapbox nor OSRM can route. Routes are SYNTHETIC corridors between the
  real origin/destination coordinates (great-circle arc plus two offset arcs) and are labelled as demo data
  everywhere they appear. Geocoding uses a built-in gazetteer of real US city coordinates.
"""
from __future__ import annotations

import hashlib
import json
import math
from dataclasses import dataclass, field

from django.conf import settings
from django.core.cache import cache

from core.exceptions import ExternalServiceError, RouteNotFound, ServiceUnavailable, WeatherRouteError
from core.http import get_json
from weather.units import meters_to_miles

from .gazetteer import CITIES
from .geometry import cumulative_distances, haversine_miles


@dataclass
class RouteOption:
    index: int
    name: str
    summary: str
    distance_miles: float
    duration_seconds: float
    coordinates: list[list[float]]
    source: str
    vertex_durations: list[float] | None = None
    notes: list[str] = field(default_factory=list)


@dataclass
class Place:
    label: str
    latitude: float
    longitude: float
    source: str

    def to_dict(self):
        return {"label": self.label, "latitude": self.latitude, "longitude": self.longitude, "source": self.source}


def _cache_key(prefix: str, payload) -> str:
    return prefix + ":" + hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()[:32]


class MapboxProvider:
    source = "mapbox"
    name = "Mapbox"

    def __init__(self, token: str, base: str | None = None):
        self.token = token
        self.base = (base or settings.MAPBOX_API_BASE).rstrip("/")

    def routes(self, origin: tuple[float, float], destination: tuple[float, float]) -> list[RouteOption]:
        """origin/destination are (lon, lat). Returns up to 3 routes exactly as Mapbox provides them."""
        key = _cache_key("mbx-route", [round(v, 5) for v in (*origin, *destination)])
        cached = cache.get(key)
        if cached is not None:
            return [RouteOption(**r) for r in cached]
        coords = f"{origin[0]:.6f},{origin[1]:.6f};{destination[0]:.6f},{destination[1]:.6f}"
        data = get_json("Mapbox Directions", f"{self.base}/directions/v5/mapbox/driving/{coords}", {
            "alternatives": "true", "geometries": "geojson", "overview": "full", "steps": "false",
            "annotations": "distance,duration", "access_token": self.token,
        })
        if data.get("code") != "Ok" or not data.get("routes"):
            raise RouteNotFound(data.get("message") or "No drivable route was found between these locations.",
                                details={"provider_code": data.get("code")})
        options = []
        for i, r in enumerate(data["routes"][:3]):
            durations = []
            for leg in r.get("legs", []):
                durations.extend(leg.get("annotation", {}).get("duration", []))
            summary = " · ".join(leg.get("summary", "") for leg in r.get("legs", []) if leg.get("summary"))
            options.append(RouteOption(
                index=i, name=f"Route {chr(65 + i)}" + (f" via {summary}" if summary else ""), summary=summary,
                distance_miles=meters_to_miles(r["distance"]), duration_seconds=float(r["duration"]),
                coordinates=r["geometry"]["coordinates"], source=self.source,
                vertex_durations=durations or None,
            ))
        cache.set(key, [o.__dict__ for o in options], settings.ROUTE_CACHE_SECONDS)
        return options

    def geocode(self, query: str, limit: int = 6) -> list[Place]:
        key = _cache_key("mbx-geo", [query.lower(), limit])
        cached = cache.get(key)
        if cached is not None:
            return [Place(**p) for p in cached]
        data = get_json("Mapbox Geocoding", f"{self.base}/search/geocode/v6/forward", {
            "q": query, "autocomplete": "true", "limit": limit,
            "types": "place,locality,postcode,address,street", "access_token": self.token,
        })
        places = []
        for feat in data.get("features", []):
            props = feat.get("properties", {})
            coords = props.get("coordinates") or {}
            lon = coords.get("longitude", (feat.get("geometry") or {}).get("coordinates", [None, None])[0])
            lat = coords.get("latitude", (feat.get("geometry") or {}).get("coordinates", [None, None])[1])
            if lon is None or lat is None:
                continue
            label = props.get("full_address") or props.get("place_formatted") or props.get("name")
            places.append(Place(label, float(lat), float(lon), self.source))
        cache.set(key, [p.__dict__ for p in places], settings.GEOCODE_CACHE_SECONDS)
        return places


class DemoProvider:
    source = "demo"
    name = "Demo (synthetic corridors)"
    AVERAGE_TRUCK_SPEED_MPH = 55.0
    MAX_STRAIGHT_LINE_MILES = 3500
    # Lateral offsets as a fraction of trip length, and the resulting extra-distance labels.
    CORRIDORS = [("Demo corridor A (direct)", 0.0), ("Demo corridor B (northern arc)", 0.10),
                 ("Demo corridor C (southern arc)", -0.14)]

    def routes(self, origin: tuple[float, float], destination: tuple[float, float]) -> list[RouteOption]:
        (lon1, lat1), (lon2, lat2) = origin, destination
        if abs(lon1 - lon2) < 1e-4 and abs(lat1 - lat2) < 1e-4:
            raise RouteNotFound("Origin and destination are the same place.")
        if haversine_miles(lon1, lat1, lon2, lat2) > self.MAX_STRAIGHT_LINE_MILES:
            raise RouteNotFound(
                f"These places are more than {self.MAX_STRAIGHT_LINE_MILES:,} miles apart in a straight line. "
                "Demo routing draws synthetic corridors and cannot plan intercontinental trips; choose two places on "
                "the same landmass, or set MAPBOX_ACCESS_TOKEN for real road routing.")
        options = []
        for i, (name, offset) in enumerate(self.CORRIDORS):
            coords = self._arc(lon1, lat1, lon2, lat2, offset)
            dist = cumulative_distances(coords)[-1]
            options.append(RouteOption(
                index=i, name=name, summary="Synthetic demo geometry — not a real road route", distance_miles=dist,
                duration_seconds=dist / self.AVERAGE_TRUCK_SPEED_MPH * 3600, coordinates=coords, source=self.source,
                notes=["Demo mode: no Mapbox token configured, so this corridor is synthetic. Distance is measured "
                       "along the drawn line and duration assumes a 55 mph average."],
            ))
        return options

    @staticmethod
    def _arc(lon1, lat1, lon2, lat2, offset_frac, n=160):
        """Quadratic Bézier from origin to destination, bulging perpendicular by offset_frac of the length."""
        kx = math.cos(math.radians((lat1 + lat2) / 2))  # local equirectangular scaling
        x1, y1, x2, y2 = lon1 * kx, lat1, lon2 * kx, lat2
        mx, my = (x1 + x2) / 2, (y1 + y2) / 2
        dx, dy = x2 - x1, y2 - y1
        length = math.hypot(dx, dy)
        px, py = (-dy / length, dx / length) if length else (0, 0)
        cx, cy = mx + px * offset_frac * length * 2, my + py * offset_frac * length * 2
        pts = []
        for k in range(n + 1):
            t = k / n
            x = (1 - t) ** 2 * x1 + 2 * (1 - t) * t * cx + t ** 2 * x2
            y = (1 - t) ** 2 * y1 + 2 * (1 - t) * t * cy + t ** 2 * y2
            pts.append([round(x / kx, 6), round(y, 6)])
        return pts

    def geocode(self, query: str, limit: int = 6) -> list[Place]:
        """Worldwide search via Open-Meteo; the offline US list only if that service cannot be reached."""
        if settings.GEOCODER == "open-meteo":
            try:
                from .geocoding import search
                return search(query, limit)
            except (ServiceUnavailable, ExternalServiceError):
                pass
        return self.builtin_geocode(query, limit)

    def builtin_geocode(self, query: str, limit: int = 6) -> list[Place]:
        q = query.strip().lower()
        if not q:
            return []
        # Match "Dallas", "dall" and also the "Dallas, TX" label this provider returns.
        q = " ".join(q.replace(",", " ").split())
        def key(c):
            return f"{c[0]} {c[1]}".lower()
        starts = [c for c in CITIES if key(c).startswith(q)]
        contains = [c for c in CITIES if q in key(c) and c not in starts]
        return [Place(f"{name}, {state}", lat, lon, self.source) for name, state, lat, lon in (starts + contains)[:limit]]


class OsrmProvider(DemoProvider):
    """Real road routes from an OSRM server. Place search is the same as DemoProvider's (Open-Meteo, worldwide)."""
    source = "osrm"
    name = "OSRM (OpenStreetMap roads)"
    VIA_OFFSETS = (0.12, -0.12)        # side detours, as a fraction of the straight-line trip length
    MAX_DETOUR = 1.35                  # an alternative may be at most this much longer than the shortest route
    SAME_ROUTE_MILES = 3.0             # points this close to an existing route count as shared road
    SAME_ROUTE_SHARE = 0.85            # an alternative sharing more road than this is the same route

    def __init__(self, base: str | None = None):
        self.base = (base or settings.OSRM_BASE_URL).rstrip("/")

    def routes(self, origin: tuple[float, float], destination: tuple[float, float]) -> list[RouteOption]:
        """origin/destination are (lon, lat). Up to 3 real-road routes; demo corridors only if OSRM is down."""
        (lon1, lat1), (lon2, lat2) = origin, destination
        if abs(lon1 - lon2) < 1e-4 and abs(lat1 - lat2) < 1e-4:
            raise RouteNotFound("Origin and destination are the same place.")
        key = _cache_key("osrm-route", [round(v, 5) for v in (*origin, *destination)])
        cached = cache.get(key)
        if cached is not None:
            return [RouteOption(**r) for r in cached]
        try:
            found = self._request([origin, destination], alternatives=True)
            if not found:
                raise RouteNotFound("No drivable route was found between these places.")
            shortest = min(r["distance"] for r in found)
            for via in self._side_points(origin, destination):
                if len(found) >= 3:
                    break
                for r in self._request([origin, via, destination]):
                    if r["distance"] <= shortest * self.MAX_DETOUR and not self._same_as_any(r, found):
                        found.append(r)
        except (ServiceUnavailable, ExternalServiceError):
            # OSRM is down or refused: label the trip honestly as demo routing rather than fail it.
            self.source, self.name = DemoProvider.source, DemoProvider.name
            return DemoProvider.routes(self, origin, destination)
        found.sort(key=lambda r: r["duration"])
        options = []
        for i, r in enumerate(found[:3]):
            durations, roads = [], []
            for leg in r.get("legs", []):
                durations.extend(leg.get("annotation", {}).get("duration", []))
                for n in (leg.get("summary") or "").split(","):
                    if n.strip() and n.strip() not in roads:
                        roads.append(n.strip())
            summary = ", ".join(roads[:2])
            coords = r["geometry"]["coordinates"]
            options.append(RouteOption(
                index=i, name=f"Route {chr(65 + i)}" + (f" via {summary}" if summary else ""), summary=summary,
                distance_miles=meters_to_miles(r["distance"]), duration_seconds=float(r["duration"]),
                coordinates=coords, source=self.source,
                vertex_durations=durations if len(durations) == len(coords) - 1 else None,
                notes=["Road route from OSRM (OpenStreetMap). Travel time is OSRM's car estimate; a loaded truck "
                       "is often slower."],
            ))
        cache.set(key, [o.__dict__ for o in options], settings.ROUTE_CACHE_SECONDS)
        return options

    def _request(self, points, *, alternatives: bool = False) -> list[dict]:
        coords = ";".join(f"{lon:.6f},{lat:.6f}" for lon, lat in points)
        data = get_json("OSRM", f"{self.base}/route/v1/driving/{coords}", {
            "alternatives": "3" if alternatives else "false", "overview": "full", "geometries": "geojson",
            "steps": "true", "annotations": "duration",
        }, read_timeout=25)
        if data.get("code") == "NoRoute":
            return []
        if data.get("code") != "Ok":
            raise ExternalServiceError(f"OSRM could not route this trip ({data.get('code')}).", code="osrm_error")
        for r in data.get("routes", []):
            for leg in r.get("legs", []):
                leg.pop("steps", None)   # only needed for the road names in leg summaries
        return data.get("routes", [])

    def _side_points(self, origin, destination):
        """Points off to each side of the trip's midpoint (lon, lat), for real-road alternatives through them."""
        (lon1, lat1), (lon2, lat2) = origin, destination
        kx = math.cos(math.radians((lat1 + lat2) / 2))
        dx, dy = (lon2 - lon1) * kx, lat2 - lat1
        length = math.hypot(dx, dy)
        if not length:
            return []
        mx, my = (lon1 * kx + lon2 * kx) / 2, (lat1 + lat2) / 2
        return [((mx - dy / length * f * length) / kx, my + dx / length * f * length) for f in self.VIA_OFFSETS]

    def _same_as_any(self, route: dict, existing: list[dict]) -> bool:
        pts = route["geometry"]["coordinates"]
        sample = pts[::max(1, len(pts) // 60)]
        for other in existing:
            ref = other["geometry"]["coordinates"]
            ref = ref[::max(1, len(ref) // 400)]
            near = sum(1 for lon, lat in sample
                       if min(haversine_miles(lon, lat, rl, rt) for rl, rt in ref) <= self.SAME_ROUTE_MILES)
            if near / len(sample) > self.SAME_ROUTE_SHARE:
                return True
        return False


def get_provider():
    if settings.FORCE_DEMO_ROUTING:
        return DemoProvider()
    if settings.MAPBOX_ACCESS_TOKEN:
        return MapboxProvider(settings.MAPBOX_ACCESS_TOKEN)
    if settings.OSRM_BASE_URL:
        return OsrmProvider()
    return DemoProvider()


def validate_coordinates(lat: float, lon: float):
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise WeatherRouteError("Coordinates are out of range.", code="invalid_coordinates")
