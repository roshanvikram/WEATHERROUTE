"""Aggregates over saved analyses, and access to the processed dataset artefacts."""
from __future__ import annotations

import json
from functools import lru_cache

from django.conf import settings
from django.db.models import Avg, Count, Q, Sum

from risk_engine.engine import RiskLevel
from risk_engine.models import RiskAssessment
from routing.models import Route
from accounts.auth import visible_trips


def usage_summary(recent: int = 12, user=None) -> dict:
    trips = visible_trips(user)
    routes = Route.objects.filter(trip__in=trips)
    totals = routes.aggregate(
        routes=Count("id"), recommended=Count("id", filter=Q(is_recommended=True)),
        low=Sum("low_miles"), moderate=Sum("moderate_miles"), high=Sum("high_miles"), severe=Sum("severe_miles"),
        no_travel=Sum("no_travel_miles"), unknown=Sum("unknown_miles"), distance=Sum("distance_miles"),
    )
    rec_totals = routes.filter(is_recommended=True).aggregate(
        severe=Sum("severe_miles"), high=Sum("high_miles"), avg_risk=Avg("average_risk"))
    cp_levels = dict(RiskAssessment.objects.filter(checkpoint__route__trip__in=trips).values_list("overall_level").annotate(n=Count("id")))
    outcomes = dict(trips.values_list("outcome").annotate(n=Count("id")))
    recent_trips = []
    for t in trips.prefetch_related("routes").order_by("-created_at")[:recent]:
        recent_trips.append({
            "id": str(t.id), "label": f"{t.origin_label.split(',')[0]} → {t.destination_label.split(',')[0]}",
            "created_at": t.created_at, "outcome": t.outcome, "routing_source": t.routing_source,
            "routes": [{"name": r.name, "rank": r.rank, "distance_miles": r.distance_miles,
                        "duration_hours": round(r.duration_seconds / 3600, 2), "severe_miles": r.severe_miles,
                        "high_miles": r.high_miles, "is_recommended": r.is_recommended, "status": r.status}
                       for r in sorted(t.routes.all(), key=lambda r: r.index)],
        })
    r2 = lambda v: round(v or 0, 2)  # noqa: E731
    return {
        "totals": {
            "trips": trips.count(), "routes_analyzed": totals["routes"], "recommended_routes": totals["recommended"],
            "no_safe_route_trips": outcomes.get("NO_SAFE_ROUTE", 0),
            "demo_trips": trips.filter(routing_source="demo").count(),
            "miles_analyzed": r2(totals["distance"]),
            "severe_miles_all_routes": r2(totals["severe"]), "high_miles_all_routes": r2(totals["high"]),
            "severe_miles_recommended": r2(rec_totals["severe"]), "high_miles_recommended": r2(rec_totals["high"]),
            "average_risk_recommended": round(rec_totals["avg_risk"], 3) if rec_totals["avg_risk"] else None,
        },
        "outcomes": outcomes,
        "risk_miles": {"LOW": r2(totals["low"]), "MODERATE": r2(totals["moderate"]), "HIGH": r2(totals["high"]),
                       "SEVERE": r2(totals["severe"]), "NO TRAVEL": r2(totals["no_travel"]),
                       "UNKNOWN": r2(totals["unknown"])},
        "checkpoint_levels": {**{lvl.label: cp_levels.get(int(lvl), 0) for lvl in RiskLevel},
                              "UNKNOWN": cp_levels.get(None, 0)},
        "recent_trips": recent_trips,
    }


class DatasetArtefactsMissing(FileNotFoundError):
    pass


@lru_cache(maxsize=1)
def _load(name: str, mtime: float):
    return json.loads((settings.DATASET_PROCESSED_DIR / name).read_text())


def load_artefact(name: str) -> dict:
    path = settings.DATASET_PROCESSED_DIR / name
    if not path.exists():
        raise DatasetArtefactsMissing(name)
    return _load(name, path.stat().st_mtime)


def dataset_insights() -> dict:
    quality = load_artefact("quality_report.json")
    return {
        "insights": load_artefact("insights.json"),
        "model_evaluation": load_artefact("model_evaluation.json"),
        "quality": {k: quality[k] for k in ("generated_at", "file", "metadata", "sections", "content", "cleaning",
                                            "correlation_best_match", "models")},
        "missing_by_model": {m: {"overall_missing_pct": d["overall_missing_pct"],
                                 "coverage_start": d["coverage_start"], "coverage_end": d["coverage_end"]}
                             for m, d in quality["missing_by_model"].items()},
    }
