"""Trip analysis orchestrator: routes → checkpoints → weather → risk → recommendation → persistence."""
from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from django.db import transaction

from core.exceptions import ServiceUnavailable
from recommendations.engine import RouteRiskProfile, Segment, recommend
from recommendations.models import RouteRecommendation
from risk_engine.engine import assess
from risk_engine.models import RiskAssessment
from routing.geometry import generate_checkpoints
from routing.models import Route
from routing.providers import get_provider
from weather.models import WeatherCheckpoint
from weather.services import SOURCE as WEATHER_SOURCE
from weather.services import FORECAST_DAYS, OpenMeteoClient, WeatherSample, hourly_series, request_window, sample_at

from .models import Trip

logger = logging.getLogger("weatherroute.trips")


@dataclass
class TripRequest:
    origin_label: str
    origin_lat: float
    origin_lon: float
    destination_label: str
    destination_lat: float
    destination_lon: float
    departure_at: datetime
    load_lbs: int
    interval_miles: int
    owner: object = None  # signed-in user, or None for anonymous API use


def _level_int(level):
    return int(level) if level is not None else None


def _series_with_risk(series: list[dict], load_lbs: int) -> list[dict]:
    for entry in series:
        r = assess(entry["wind_mph"], entry["rain_in_hr"], entry["snow_in_hr"], load_lbs)
        entry["level"] = _level_int(r.overall)
    return series


def analyze_trip(req: TripRequest, *, provider=None, weather_client: OpenMeteoClient | None = None,
                 now: datetime | None = None) -> Trip:
    now = now or datetime.now(timezone.utc)
    provider = provider or get_provider()
    weather_client = weather_client or OpenMeteoClient()
    warnings: list[str] = []

    options = provider.routes((req.origin_lon, req.origin_lat), (req.destination_lon, req.destination_lat))
    if provider.source == "demo":
        warnings.append("Demo routing: no Mapbox token is configured, so the three corridors are synthetic lines "
                        "between the real origin and destination. Weather along them is still the live forecast.")
    if len(options) < 3:
        warnings.append(f"The routing service returned {len(options)} route{'s' if len(options) != 1 else ''} "
                        "for this trip; no additional alternatives were invented.")

    # 1. Checkpoints for every route.
    route_cps = []
    for opt in options:
        cps = generate_checkpoints(opt.coordinates, opt.distance_miles, opt.duration_seconds, req.departure_at,
                                   req.interval_miles, opt.vertex_durations)
        route_cps.append(cps)

    # 2. One batched weather fetch for all checkpoints of all routes.
    longest = max(o.duration_seconds for o in options)
    window = request_window(req.departure_at, longest, now=now)
    all_points = [(c.lat, c.lon) for cps in route_cps for c in cps]
    if window is None:
        forecasts = [None] * len(all_points)
        series_hours = 48
    else:
        start_d, end_d, series_hours = window
        forecasts = weather_client.fetch(all_points, start_d, end_d)
        if forecasts and all(f.error for f in forecasts):
            raise ServiceUnavailable("Weather forecasts are unavailable right now, so route risk cannot be assessed. "
                                     "Please try again in a few minutes.", code="weather_unavailable",
                                     details={"reason": forecasts[0].error})
        failed = sum(1 for f in forecasts if f.error)
        if failed:
            warnings.append(f"Weather data could not be retrieved for {failed} checkpoint location(s); "
                            "those stretches are marked as unknown.")

    # 3. Sample, assess and build risk profiles.
    profiles, built = [], []
    k = 0
    for opt, cps in zip(options, route_cps):
        segs, cp_rows = [], []
        for cp in cps:
            pf = forecasts[k]
            k += 1
            if pf is None:
                sample = WeatherSample(None, status="beyond_horizon", missing=["wind", "rain", "snow"])
                series = []
            else:
                sample = sample_at(pf, cp.eta, now=now)
                series = _series_with_risk(hourly_series(pf, req.departure_at, series_hours), req.load_lbs)
            risk = assess(sample.wind_mph, sample.rain_in_hr, sample.snow_in_hr, req.load_lbs)
            segs.append(Segment(cp.segment_miles, risk.overall))
            cp_rows.append((cp, sample, risk, series))
        profile = RouteRiskProfile(str(opt.index), opt.name, opt.duration_seconds, opt.distance_miles, segs).compute()
        profiles.append(profile)
        built.append((opt, cp_rows, profile))

    beyond = sum(1 for _, rows, _ in built for _, s, _, _ in rows if s.status == "beyond_horizon")
    if beyond:
        warnings.append(f"{beyond} checkpoint arrival time(s) fall beyond the {FORECAST_DAYS}-day forecast horizon; "
                        "their weather is unknown and was not estimated.")

    rec = recommend(profiles)
    rank_of = {r["key"]: r["rank"] for r in rec.ranking}
    weather_sources = {("unavailable" if s.status == "unavailable" else WEATHER_SOURCE)
                       for _, rows, _ in built for _, s, _, _ in rows}
    weather_source = WEATHER_SOURCE if weather_sources == {WEATHER_SOURCE} else (
        "unavailable" if weather_sources == {"unavailable"} else f"{WEATHER_SOURCE} (partial)")

    # 4. Persist atomically.
    with transaction.atomic():
        trip = Trip.objects.create(
            origin_label=req.origin_label, origin_lat=req.origin_lat, origin_lon=req.origin_lon,
            destination_label=req.destination_label, destination_lat=req.destination_lat,
            destination_lon=req.destination_lon, departure_at=req.departure_at, load_lbs=req.load_lbs,
            interval_miles=req.interval_miles, routing_source=provider.source, weather_source=weather_source,
            outcome=rec.outcome, warnings=warnings, owner=req.owner,
        )
        route_by_key = {}
        for opt, cp_rows, profile in built:
            route = Route.objects.create(
                trip=trip, index=opt.index, name=opt.name, summary=opt.summary,
                distance_miles=round(opt.distance_miles, 2), duration_seconds=round(opt.duration_seconds, 1),
                eta=req.departure_at + timedelta(seconds=opt.duration_seconds), geometry=opt.coordinates,
                source=opt.source, status=profile.status, rank=rank_of[profile.key],
                is_recommended=(profile.key == rec.recommended_key),
                low_miles=profile.miles["LOW"], moderate_miles=profile.miles["MODERATE"],
                high_miles=profile.high_miles, severe_miles=profile.severe_miles,
                no_travel_miles=profile.no_travel_miles, unknown_miles=profile.unknown_miles,
                average_risk=profile.average_risk, max_risk=_level_int(profile.max_risk),
            )
            route_by_key[profile.key] = route
            cp_objs = WeatherCheckpoint.objects.bulk_create([
                WeatherCheckpoint(
                    route=route, sequence=cp.sequence, latitude=round(cp.lat, 6), longitude=round(cp.lon, 6),
                    distance_miles=round(cp.distance_miles, 3), segment_start_miles=round(cp.segment_start_miles, 3),
                    segment_end_miles=round(cp.segment_end_miles, 3), eta=cp.eta, forecast_time=s.forecast_time,
                    wind_mph=_r(s.wind_mph), gust_mph=_r(s.gust_mph), rain_in_hr=_r(s.rain_in_hr, 3),
                    snow_in_hr=_r(s.snow_in_hr, 3), temperature_f=_r(s.temperature_f, 1), weather_code=s.weather_code,
                    data_status=s.status, source=WEATHER_SOURCE if s.status != "unavailable" else "unavailable",
                    hourly_series=series,
                ) for cp, s, _, series in cp_rows
            ])
            RiskAssessment.objects.bulk_create([
                RiskAssessment(
                    checkpoint=obj, overall_level=_level_int(r.overall), wind_level=_level_int(r.wind),
                    rain_level=_level_int(r.rain), snow_level=_level_int(r.snow), load_level=_level_int(r.load),
                    governing_factors=r.governing_factors, explanation=r.explanation, advice=r.advice,
                    data_complete=r.data_complete,
                ) for obj, (_, _, r, _) in zip(cp_objs, cp_rows)
            ])
        RouteRecommendation.objects.create(
            trip=trip, recommended_route=route_by_key.get(rec.recommended_key), outcome=rec.outcome,
            headline=rec.headline, explanation=rec.explanation,
            ranking=[{**r, "route_id": route_by_key[r["key"]].id} for r in rec.ranking],
        )
    logger.info("trip analysed id=%s routes=%s outcome=%s weather_requests=%s cache_hits=%s", trip.id, len(options),
                rec.outcome, weather_client.requests_made, weather_client.cache_hits)
    return trip


def _r(v, digits=2):
    return None if v is None else round(v, digits)


def load_sensitivity_rows(trip: Trip, loads: list[int]) -> list[dict]:
    """Re-rate every stored checkpoint of each route at other truck loads (weather unchanged)."""
    routes = []
    for route in trip.routes.all():
        cps = list(route.checkpoints.all())
        rows = []
        for load in loads:
            segs = [Segment(c.segment_miles, assess(c.wind_mph, c.rain_in_hr, c.snow_in_hr, load).overall) for c in cps]
            p = RouteRiskProfile(str(route.index), route.name, route.duration_seconds, route.distance_miles, segs).compute()
            rows.append({"load_lbs": load, "status": p.status, "max_risk": int(p.max_risk) if p.max_risk else None,
                         "no_travel_miles": p.miles["NO TRAVEL"], "severe_miles": p.miles["SEVERE"],
                         "high_miles": p.miles["HIGH"], "average_risk": p.average_risk})
        routes.append({"route_id": route.id, "index": route.index, "name": route.name, "rows": rows})
    return routes
