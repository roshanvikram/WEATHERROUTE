"""Tools the Claude agents can call. Each runs real WeatherRoute code (routing, live Open-Meteo weather, the
rule-based risk engine, the deep-learning lab) and returns compact JSON. Inputs are model output, so every
tool validates its arguments; a bad call comes back as an error result, never an exception."""
from __future__ import annotations

import math
from contextvars import ContextVar
from datetime import datetime, timedelta, timezone

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db.models import Prefetch
from rest_framework import serializers

from accounts.auth import visible_trips
from core.exceptions import WeatherRouteError
from risk_engine.engine import THRESHOLD_TABLE, RiskLevel, assess
from routing.models import Route
from routing.providers import get_provider
from trips.models import Trip
from trips.serializers import RiskEvaluateSerializer, TripAnalyzeRequestSerializer
from trips.services import TripRequest, analyze_trip, load_sensitivity_rows
from weather.models import WeatherCheckpoint
from weather.services import OpenMeteoClient, floor_hour, hourly_series, horizon_end, sample_at

LABELS = {int(l): l.label for l in RiskLevel}


class ToolError(Exception):
    pass


# The user the agent acts for (set per run by ai.views). Agents only see and create that user's trips.
ACTING_USER: ContextVar = ContextVar("weatherroute_ai_user", default=None)


def _label(v):
    return LABELS.get(int(v)) if v else None


def _trip(trip_id: str) -> Trip:
    try:
        return (visible_trips(ACTING_USER.get()).select_related("recommendation__recommended_route")
                .prefetch_related(Prefetch("routes", queryset=Route.objects.order_by("rank")),
                                  Prefetch("routes__checkpoints", queryset=WeatherCheckpoint.objects.order_by("sequence")))
                .get(pk=trip_id))
    except (Trip.DoesNotExist, DjangoValidationError, ValueError):
        raise ToolError(f"No trip with id {trip_id!r}.")


def _cp_brief(c: WeatherCheckpoint) -> dict:
    r = assess(c.wind_mph, c.rain_in_hr, c.snow_in_hr, 0)
    return {"seq": c.sequence, "mile": round(c.distance_miles, 1), "lat": round(c.latitude, 3),
            "lon": round(c.longitude, 3), "eta_utc": c.eta.isoformat(), "wind_mph": c.wind_mph, "gust_mph": c.gust_mph,
            "rain_in_hr": c.rain_in_hr, "snow_in_hr": c.snow_in_hr, "temp_f": c.temperature_f,
            "data_status": c.data_status, "weather_only_level": _label(r.overall)}


def trip_summary(trip: Trip, *, hazards_per_route: int = 5) -> dict:
    rec = getattr(trip, "recommendation", None)
    routes = []
    for r in trip.routes.all():
        cps = list(r.checkpoints.all())
        rated = []
        for c in cps:
            a = assess(c.wind_mph, c.rain_in_hr, c.snow_in_hr, trip.load_lbs)
            rated.append((int(a.overall) if a.overall else 0, c, a))
        top = sorted(rated, key=lambda x: (-x[0], x[1].sequence))[:hazards_per_route]
        routes.append({
            "route_index": r.index, "name": r.name, "rank": r.rank, "recommended": r.is_recommended,
            "status": r.status, "distance_miles": round(r.distance_miles, 1),
            "duration_hours": round(r.duration_seconds / 3600, 2), "eta_utc": r.eta.isoformat(),
            "max_risk": _label(r.max_risk), "average_risk": r.average_risk,
            "miles_by_level": {"LOW": r.low_miles, "MODERATE": r.moderate_miles, "HIGH": r.high_miles,
                               "SEVERE": r.severe_miles, "NO TRAVEL": r.no_travel_miles, "UNKNOWN": r.unknown_miles},
            "checkpoints": len(cps),
            "worst_checkpoints": [{**_cp_brief(c), "level": _label(lvl), "governing": a.governing_factors,
                                   "explanation": a.explanation} for lvl, c, a in top if lvl],
        })
    return {
        "trip_id": str(trip.id), "origin": trip.origin_label, "destination": trip.destination_label,
        "departure_utc": trip.departure_at.isoformat(), "load_lbs": trip.load_lbs,
        "interval_miles": trip.interval_miles, "routing_source": trip.routing_source,
        "weather_source": trip.weather_source, "outcome": trip.outcome,
        "recommendation": rec and {"route": rec.recommended_route.name if rec.recommended_route else None,
                                   "headline": getattr(rec, "headline", None), "explanation": getattr(rec, "explanation", None)},
        "warnings": trip.warnings, "analysed_at": trip.created_at.isoformat(), "routes": routes,
    }


# ------------------------------------------------------------------ executors
def t_geocode(args):
    q = str(args.get("query", "")).strip()
    if not q:
        raise ToolError("query is required.")
    provider = get_provider()
    places = provider.geocode(q, limit=5)
    return {"source": provider.source, "results": [p.to_dict() for p in places]}


def _resolve(place) -> dict:
    if isinstance(place, dict) and "latitude" in place and "longitude" in place:
        return {"label": str(place.get("label") or f"{place['latitude']:.3f}, {place['longitude']:.3f}"),
                "latitude": float(place["latitude"]), "longitude": float(place["longitude"])}
    q = place.get("query") if isinstance(place, dict) else place
    if not q:
        raise ToolError("Each place needs a query or latitude/longitude.")
    hits = get_provider().geocode(str(q), limit=1)
    if not hits:
        raise ToolError(f"Could not find a place called {q!r}.")
    return hits[0].to_dict()


def t_analyze_trip(args):
    data = {"origin": _resolve(args.get("origin")), "destination": _resolve(args.get("destination")),
            "departure_at": args.get("departure_utc"), "load_lbs": args.get("load_lbs"),
            "interval_miles": args.get("interval_miles", 25)}
    s = TripAnalyzeRequestSerializer(data=data)
    if not s.is_valid():
        raise ToolError(f"Invalid trip request: {s.errors}")
    d = s.validated_data
    user = ACTING_USER.get()
    trip = analyze_trip(TripRequest(
        origin_label=d["origin"]["label"], origin_lat=d["origin"]["latitude"], origin_lon=d["origin"]["longitude"],
        destination_label=d["destination"]["label"], destination_lat=d["destination"]["latitude"],
        destination_lon=d["destination"]["longitude"], departure_at=d["departure_at"], load_lbs=d["load_lbs"],
        interval_miles=int(d["interval_miles"]),
        owner=user if getattr(user, "is_authenticated", False) else None))
    return trip_summary(_trip(str(trip.pk)), hazards_per_route=3)


def t_get_trip(args):
    return trip_summary(_trip(str(args.get("trip_id", ""))))


def t_checkpoints(args):
    trip = _trip(str(args.get("trip_id", "")))
    min_level = int(args.get("min_level", 1) or 1)
    want = args.get("route_index")
    out = []
    for r in trip.routes.all():
        if want is not None and r.index != int(want):
            continue
        rows = []
        for c in r.checkpoints.all():
            a = assess(c.wind_mph, c.rain_in_hr, c.snow_in_hr, trip.load_lbs)
            lvl = int(a.overall) if a.overall else 0
            if lvl >= min_level or (lvl == 0 and min_level <= 1):
                rows.append({**_cp_brief(c), "level": _label(lvl) or "UNKNOWN", "governing": a.governing_factors})
        out.append({"route_index": r.index, "name": r.name, "checkpoints": rows[:80], "truncated": len(rows) > 80})
    return {"trip_id": str(trip.id), "load_lbs": trip.load_lbs, "routes": out}


def t_point_forecast(args):
    try:
        lat, lon = float(args["latitude"]), float(args["longitude"])
    except (KeyError, TypeError, ValueError):
        raise ToolError("latitude and longitude are required numbers.")
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        raise ToolError("Coordinates out of range.")
    load = int(args.get("load_lbs", 0) or 0)
    hours = max(1, min(int(args.get("hours", 48) or 48), 168))
    now = datetime.now(timezone.utc)
    start = floor_hour(now)
    hours = min(hours, int((horizon_end(now) - start).total_seconds() // 3600))
    pf = OpenMeteoClient().fetch([(lat, lon)], start.date(), (start + timedelta(hours=hours)).date())[0]
    if pf.error:
        raise ToolError(f"Live forecast unavailable: {pf.error}")
    series = hourly_series(pf, start, hours)
    step = 1 if hours <= 24 else 3
    rows, worst = [], None
    for e in series:
        r = assess(e["wind_mph"], e["rain_in_hr"], e["snow_in_hr"], load)
        lvl = int(r.overall) if r.overall else None
        if lvl and (worst is None or lvl > worst["level_n"]):
            worst = {"t": e["t"], "level": _label(lvl), "level_n": lvl, "governing": r.governing_factors,
                     "wind_mph": e["wind_mph"], "rain_in_hr": e["rain_in_hr"], "snow_in_hr": e["snow_in_hr"]}
        if e["h"] % step == 0:
            rows.append({"t": e["t"], "wind": e["wind_mph"], "gust": e["gust_mph"], "rain": e["rain_in_hr"],
                         "snow": e["snow_in_hr"], "temp_f": e["temperature_f"], "level": _label(lvl)})
    return {"source": "open-meteo (live)", "issued_utc": now.isoformat(), "latitude": lat, "longitude": lon,
            "load_lbs": load, "hours": hours, "sampled_every_h": step, "worst": worst, "series": rows}


def t_evaluate_risk(args):
    s = RiskEvaluateSerializer(data={k: args.get(k) for k in ("wind_mph", "rain_in_hr", "snow_in_hr", "load_lbs")})
    if not s.is_valid():
        raise ToolError(f"Invalid inputs: {s.errors}")
    d = s.validated_data
    return assess(d.get("wind_mph"), d.get("rain_in_hr"), d.get("snow_in_hr"), d["load_lbs"]).to_dict()


def t_thresholds(_args):
    return THRESHOLD_TABLE


def t_load_sensitivity(args):
    trip = _trip(str(args.get("trip_id", "")))
    loads = args.get("loads") or [0, 20000, 30000, 30001, 35000, 40000, 40001, 45000, 60000, 80000]
    try:
        loads = sorted({int(x) for x in loads})
    except (TypeError, ValueError):
        raise ToolError("loads must be whole pounds.")
    if not loads or len(loads) > 30 or loads[0] < 0 or loads[-1] > 100_000:
        raise ToolError("Give 1-30 loads between 0 and 100,000 lb.")
    return {"trip_id": str(trip.id), "trip_load_lbs": trip.load_lbs,
            "routes": [{k: v for k, v in r.items() if k != "route_id"} for r in load_sensitivity_rows(trip, loads)]}


def departure_options(trip: Trip, delays=range(0, 25, 2)) -> list[dict]:
    out = []
    for r in trip.routes.all():
        rows = []
        cps = list(r.checkpoints.all())
        for d in delays:
            worst, missing = 0, 0
            for c in cps:
                s = c.hourly_series or []
                if not s:
                    missing += 1
                    continue
                t0 = datetime.fromisoformat(s[0]["t"])
                idx = math.ceil((c.eta - t0).total_seconds() / 3600 + d - 1e-9)
                lvl = s[idx].get("level") if 0 <= idx < len(s) else None
                if lvl is None:
                    missing += 1
                else:
                    worst = max(worst, int(lvl))
            rows.append({"delay_h": d, "depart_utc": (trip.departure_at + timedelta(hours=d)).isoformat(),
                         "worst_level": _label(worst) if worst else None, "checkpoints_without_data": missing,
                         "no_travel": worst == int(RiskLevel.NO_TRAVEL)})
        out.append({"route_index": r.index, "name": r.name, "options": rows})
    return out


def t_departure_options(args):
    trip = _trip(str(args.get("trip_id", "")))
    return {"trip_id": str(trip.id), "method": "Stored hourly forecast at each checkpoint, hour ceil(ETA + delay).",
            "routes": departure_options(trip)}


def recheck(trip: Trip) -> dict:
    """Fetch the live forecast again for every checkpoint and compare with the stored analysis."""
    now = datetime.now(timezone.utc)
    client = OpenMeteoClient()
    routes = []
    for r in trip.routes.all():
        cps = list(r.checkpoints.all())
        if not cps:
            continue
        start = min(c.eta for c in cps)
        end = max(c.eta for c in cps) + timedelta(hours=1)
        pfs = client.fetch([(c.latitude, c.longitude) for c in cps], start.date(), end.date())
        changes, worst_then, worst_now = [], 0, 0
        for c, pf in zip(cps, pfs):
            then = assess(c.wind_mph, c.rain_in_hr, c.snow_in_hr, trip.load_lbs).overall
            ws = sample_at(pf, c.eta, now)
            cur = assess(ws.wind_mph, ws.rain_in_hr, ws.snow_in_hr, trip.load_lbs).overall
            worst_then, worst_now = max(worst_then, int(then or 0)), max(worst_now, int(cur or 0))
            if (then or 0) != (cur or 0) or (ws.wind_mph is not None and c.wind_mph is not None
                                              and abs(ws.wind_mph - c.wind_mph) >= 5):
                changes.append({"seq": c.sequence, "mile": round(c.distance_miles, 1), "eta_utc": c.eta.isoformat(),
                                "level_then": _label(then), "level_now": _label(cur),
                                "wind_then": c.wind_mph, "wind_now": ws.wind_mph,
                                "rain_then": c.rain_in_hr, "rain_now": ws.rain_in_hr,
                                "snow_then": c.snow_in_hr, "snow_now": ws.snow_in_hr, "status_now": ws.status})
        routes.append({"route_index": r.index, "name": r.name, "checkpoints": len(cps),
                       "worst_then": _label(worst_then), "worst_now": _label(worst_now),
                       "now_unsafe": worst_now == int(RiskLevel.NO_TRAVEL), "changed": len(changes),
                       "changes": changes[:25]})
    return {"trip_id": str(trip.id), "analysed_at": trip.created_at.isoformat(), "rechecked_at": now.isoformat(),
            "source": "open-meteo (live)", "routes": routes}


def t_recheck(args):
    return recheck(_trip(str(args.get("trip_id", ""))))


def t_dl_insights(args):
    from deep.views import lab_result
    try:
        lat, lon = float(args["latitude"]), float(args["longitude"])
    except (KeyError, TypeError, ValueError):
        raise ToolError("latitude and longitude are required numbers.")
    r = lab_result(lat, lon, int(args.get("load_lbs", 0) or 0))
    return {
        "now_utc": r["now"], "data_note": r["data_note"],
        "wind_nowcast": r["wind_nowcast"]["horizons"], "gust": {k: r["gust"].get(k) for k in
                                                                  ("val_mae", "baseline_mae", "skill_pct", "max_disagreement_mph")},
        "risk_outlook": {k: v for k, v in r["risk_outlook"].items()},
        "hazard": {k: v for k, v in r["hazard"].items() if k != "series"},
        "top_features": (r["saliency"].get("ranking") or [])[:6],
        "anomalies": {"count": r["anomaly"]["flagged_count"], "examples": r["anomaly"]["flagged"][:6]},
        "regimes": [{k: v for k, v in g.items() if k != "centroid"} for g in r["regimes"]["regimes"]],
        "analog_days": r["analogs"]["days"][:3],
        "precip_type": {k: v for k, v in r["precip_type"].items() if k != "series"},
        "models": [{k: m[k] for k in ("title", "architecture", "params", "metrics")} for m in r["models"]],
    }


def _schema(props: dict, required: list[str]) -> dict:
    return {"type": "object", "properties": props, "required": required}


PLACE = {"type": "object", "description": "A place: either {query: 'City, ST'} or {label, latitude, longitude}.",
         "properties": {"query": {"type": "string"}, "label": {"type": "string"},
                        "latitude": {"type": "number"}, "longitude": {"type": "number"}}}
TRIP_ID = {"trip_id": {"type": "string", "description": "UUID of an analysed trip"}}
LATLON = {"latitude": {"type": "number"}, "longitude": {"type": "number"},
          "load_lbs": {"type": "integer", "description": "Truck load in pounds (0-100000)"}}

TOOLS = {
    "geocode_place": (t_geocode, "Find coordinates for a place name (city, address). Returns up to 5 matches.",
                      _schema({"query": {"type": "string"}}, ["query"])),
    "analyze_trip": (t_analyze_trip,
                     "Run a full WeatherRoute analysis: alternative routes, checkpoints, live Open-Meteo weather at each "
                     "checkpoint's ETA, rule-based risk and the recommendation. Saves the trip and returns its summary "
                     "and trip_id. Departure must be an ISO-8601 time with offset, within the 16-day forecast window.",
                     _schema({"origin": PLACE, "destination": PLACE,
                              "departure_utc": {"type": "string", "description": "e.g. 2026-12-16T14:00:00+00:00"},
                              "load_lbs": {"type": "integer"},
                              "interval_miles": {"type": "integer", "enum": [10, 25, 50]}},
                             ["origin", "destination", "departure_utc", "load_lbs"])),
    "get_trip": (t_get_trip, "Summary of an analysed trip: outcome, recommendation, each route's status, miles per "
                             "risk level and its worst checkpoints.", _schema(TRIP_ID, ["trip_id"])),
    "list_checkpoints": (t_checkpoints, "Checkpoints of a trip (optionally one route) at or above a risk level "
                                        "(1=LOW … 5=NO TRAVEL), with weather and ETA.",
                         _schema({**TRIP_ID, "route_index": {"type": "integer"},
                                  "min_level": {"type": "integer", "minimum": 1, "maximum": 5}}, ["trip_id"])),
    "point_forecast": (t_point_forecast, "Live hourly Open-Meteo forecast for one point with the rule-based risk "
                                         "level per hour and the worst hour.",
                       _schema({**LATLON, "hours": {"type": "integer", "minimum": 1, "maximum": 168}},
                               ["latitude", "longitude"])),
    "evaluate_risk": (t_evaluate_risk, "Classify one set of conditions with the official risk thresholds.",
                      _schema({"wind_mph": {"type": "number"}, "rain_in_hr": {"type": "number"},
                               "snow_in_hr": {"type": "number"}, "load_lbs": {"type": "integer"}}, ["load_lbs"])),
    "get_thresholds": (t_thresholds, "The official risk thresholds and load rules.", _schema({}, [])),
    "load_sensitivity": (t_load_sensitivity, "Re-rate a trip's routes at other loads (same weather) to find the "
                                             "heaviest load each route stays safe at.",
                         _schema({**TRIP_ID, "loads": {"type": "array", "items": {"type": "integer"}}}, ["trip_id"])),
    "departure_options": (t_departure_options, "Worst risk level per route if departure is delayed 0-24 h "
                                               "(2 h steps), from the stored hourly forecast.",
                          _schema(TRIP_ID, ["trip_id"])),
    "recheck_trip": (t_recheck, "Fetch the live forecast again for every checkpoint of a trip and report what "
                                "changed since it was analysed.", _schema(TRIP_ID, ["trip_id"])),
    "dl_insights": (t_dl_insights, "Train the deep-learning lab on live data for a point (past 92 days) and "
                                   "return neural nowcasts, hazard probability, anomalies, regimes, analog days "
                                   "and each model's validation skill. Takes a few seconds.",
                    _schema(LATLON, ["latitude", "longitude"])),
}


def tool_specs(names: list[str]) -> list[dict]:
    return [{"name": n, "description": TOOLS[n][1], "input_schema": TOOLS[n][2], "eager_input_streaming": True}
            for n in names]


def execute(name: str, args) -> tuple[bool, dict]:
    if name not in TOOLS:
        return False, {"error": f"Unknown tool {name}."}
    if not isinstance(args, dict):
        return False, {"error": "INVALID_JSON: tool input must be an object."}
    try:
        return True, TOOLS[name][0](args)
    except ToolError as exc:
        return False, {"error": str(exc)}
    except WeatherRouteError as exc:
        return False, {"error": exc.message, "code": exc.error_code}
    except serializers.ValidationError as exc:
        return False, {"error": str(exc.detail)}
