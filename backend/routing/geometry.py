"""Route geometry: distances, interpolation, checkpoint sampling and arrival times. Pure functions."""
from __future__ import annotations

import math
from bisect import bisect_right
from dataclasses import dataclass
from datetime import datetime, timedelta

EARTH_RADIUS_MILES = 3958.7613  # mean Earth radius (IUGG), miles


def haversine_miles(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * EARTH_RADIUS_MILES * math.asin(min(1.0, math.sqrt(a)))


def cumulative_distances(coords: list[list[float]]) -> list[float]:
    """coords are [lon, lat]. Returns cumulative miles at each vertex (first = 0)."""
    out = [0.0]
    for (lo1, la1), (lo2, la2) in zip(coords[:-1], coords[1:]):
        out.append(out[-1] + haversine_miles(lo1, la1, lo2, la2))
    return out


def interpolate(xs: list[float], ys: list[float], x: float) -> float:
    """Linear interpolation of y at x over ascending xs (clamped)."""
    if x <= xs[0]:
        return ys[0]
    if x >= xs[-1]:
        return ys[-1]
    i = bisect_right(xs, x) - 1
    x0, x1 = xs[i], xs[i + 1]
    if x1 == x0:
        return ys[i]
    t = (x - x0) / (x1 - x0)
    return ys[i] + t * (ys[i + 1] - ys[i])


def point_at_distance(coords: list[list[float]], cum: list[float], d: float) -> tuple[float, float]:
    """(lon, lat) at distance d (miles) along the polyline. Linear in lon/lat within a segment (segments are short)."""
    if d <= 0:
        return tuple(coords[0])
    if d >= cum[-1]:
        return tuple(coords[-1])
    i = bisect_right(cum, d) - 1
    seg = cum[i + 1] - cum[i]
    t = 0.0 if seg == 0 else (d - cum[i]) / seg
    (lo1, la1), (lo2, la2) = coords[i], coords[i + 1]
    return lo1 + t * (lo2 - lo1), la1 + t * (la2 - la1)


@dataclass
class Checkpoint:
    sequence: int
    lon: float
    lat: float
    distance_miles: float
    segment_start_miles: float
    segment_end_miles: float
    elapsed_seconds: float
    eta: datetime

    @property
    def segment_miles(self) -> float:
        return self.segment_end_miles - self.segment_start_miles


def generate_checkpoints(coords: list[list[float]], route_distance_miles: float, route_duration_seconds: float,
                         departure: datetime, interval_miles: float,
                         vertex_durations: list[float] | None = None) -> list[Checkpoint]:
    """Sample a checkpoint at the origin, every `interval_miles`, and at the destination.

    * Distances are measured along the geometry and scaled so the total equals the provider's route distance.
    * Arrival time uses the provider's per-segment duration annotations when available (captures slow and fast
      stretches); otherwise time is distributed proportionally to distance (constant average speed).
    * Each checkpoint represents the stretch of road closer to it than to its neighbours (midpoint rule), so the
      segment lengths sum exactly to the route distance.
    """
    if interval_miles <= 0:
        raise ValueError("interval_miles must be positive")
    if len(coords) < 2:
        raise ValueError("route geometry needs at least two coordinates")
    cum = cumulative_distances(coords)
    geom_total = cum[-1]
    scale = (route_distance_miles / geom_total) if geom_total > 0 else 1.0
    cum_scaled = [c * scale for c in cum]
    total = route_distance_miles

    if vertex_durations and len(vertex_durations) == len(coords) - 1:
        cum_time = [0.0]
        for dur in vertex_durations:
            cum_time.append(cum_time[-1] + max(0.0, dur))
        time_scale = route_duration_seconds / cum_time[-1] if cum_time[-1] > 0 else 1.0
        cum_time = [t * time_scale for t in cum_time]
    else:
        cum_time = [route_duration_seconds * (c / total) if total > 0 else 0.0 for c in cum_scaled]

    marks = []
    d = 0.0
    while d < total - 1e-9:
        marks.append(d)
        d += interval_miles
    # Destination is always a checkpoint; drop a sampled mark that would sit within 1% of an interval of it.
    if marks and total - marks[-1] < interval_miles * 0.01:
        marks.pop()
    marks.append(total)

    checkpoints = []
    for i, dist in enumerate(marks):
        lon, lat = point_at_distance(coords, cum_scaled, dist)
        start = 0.0 if i == 0 else (marks[i - 1] + dist) / 2
        end = total if i == len(marks) - 1 else (dist + marks[i + 1]) / 2
        elapsed = interpolate(cum_scaled, cum_time, dist)
        checkpoints.append(Checkpoint(i, lon, lat, dist, start, end, elapsed, departure + timedelta(seconds=elapsed)))
    return checkpoints
