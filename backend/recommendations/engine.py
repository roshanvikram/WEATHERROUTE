"""Route comparison and recommendation — pure business logic.

Ranking (lexicographic, lower is better):
  0. status: SAFE < UNVERIFIED < UNSAFE. A route with any NO TRAVEL checkpoint is UNSAFE and can never be
     recommended. A route with checkpoints lacking forecast data is UNVERIFIED (risk not fully known).
  (UNSAFE routes are additionally ordered by NO TRAVEL miles first, for information only.)
  1. fewest SEVERE miles
  2. fewest HIGH miles
  3. lowest distance-weighted average risk (LOW=1 … NO TRAVEL=5, over miles with data)
  4. shortest travel time

Miles are compared at 0.01 mi resolution and average risk at 0.001 so float noise cannot decide a ranking.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from risk_engine.engine import RiskLevel

STATUS_ORDER = {"SAFE": 0, "UNVERIFIED": 1, "UNSAFE": 2}


@dataclass
class Segment:
    miles: float
    level: RiskLevel | None      # None = no forecast data


@dataclass
class RouteRiskProfile:
    key: str
    name: str
    duration_seconds: float
    distance_miles: float
    segments: list[Segment]
    miles: dict[str, float] = field(default_factory=dict)
    unknown_miles: float = 0.0
    average_risk: float | None = None
    max_risk: RiskLevel | None = None
    status: str = "SAFE"

    def compute(self) -> "RouteRiskProfile":
        self.miles = {lvl.label: 0.0 for lvl in RiskLevel}
        weighted = known = 0.0
        for s in self.segments:
            if s.level is None:
                self.unknown_miles += s.miles
                continue
            self.miles[s.level.label] += s.miles
            weighted += int(s.level) * s.miles
            known += s.miles
        self.miles = {k: round(v, 2) for k, v in self.miles.items()}
        self.unknown_miles = round(self.unknown_miles, 2)
        self.average_risk = round(weighted / known, 3) if known > 0 else None
        levels = [s.level for s in self.segments if s.level is not None]
        self.max_risk = max(levels) if levels else None
        if self.max_risk == RiskLevel.NO_TRAVEL:
            self.status = "UNSAFE"
        elif self.unknown_miles > 0:
            self.status = "UNVERIFIED"
        else:
            self.status = "SAFE"
        return self

    @property
    def severe_miles(self) -> float:
        return self.miles["SEVERE"]

    @property
    def high_miles(self) -> float:
        return self.miles["HIGH"]

    @property
    def no_travel_miles(self) -> float:
        return self.miles["NO TRAVEL"]

    def sort_key(self):
        return (STATUS_ORDER[self.status], round(self.no_travel_miles, 2), round(self.severe_miles, 2),
                round(self.high_miles, 2), round(self.average_risk if self.average_risk is not None else 99, 3),
                round(self.duration_seconds, 0))


@dataclass
class Recommendation:
    outcome: str
    recommended_key: str | None
    headline: str
    explanation: str
    ranking: list[dict]


CRITERIA = ["status", "NO TRAVEL miles", "SEVERE miles", "HIGH miles", "average risk", "travel time"]


def _deciding_criterion(a: RouteRiskProfile, b: RouteRiskProfile) -> str:
    for name, va, vb in zip(CRITERIA, a.sort_key(), b.sort_key()):
        if va != vb:
            return name
    return "tie (provider order)"


def _hm(seconds: float) -> str:
    m = int(round(seconds / 60))
    return f"{m // 60} h {m % 60:02d} min"


def _describe_win(best: RouteRiskProfile, other: RouteRiskProfile, criterion: str) -> str:
    if criterion == "status":
        return f"{other.name} is {other.status.lower()}"
    if criterion == "NO TRAVEL miles":
        return f"{other.name} has {other.no_travel_miles:.1f} NO TRAVEL miles vs {best.no_travel_miles:.1f}"
    if criterion == "SEVERE miles":
        return f"{other.name} has {other.severe_miles:.1f} severe miles vs {best.severe_miles:.1f}"
    if criterion == "HIGH miles":
        return f"{other.name} has {other.high_miles:.1f} high-risk miles vs {best.high_miles:.1f}"
    if criterion == "average risk":
        return f"{other.name} has a higher average risk ({other.average_risk:.2f} vs {best.average_risk:.2f})"
    if criterion == "travel time":
        return f"{other.name} takes longer ({_hm(other.duration_seconds)} vs {_hm(best.duration_seconds)})"
    return f"{other.name} is equivalent; provider order used"


def recommend(profiles: list[RouteRiskProfile]) -> Recommendation:
    if not profiles:
        raise ValueError("at least one route is required")
    for p in profiles:
        if not p.miles:
            p.compute()
    ranked = sorted(profiles, key=lambda p: p.sort_key())  # stable: ties keep provider order
    best = ranked[0]

    ranking = []
    for pos, p in enumerate(ranked, start=1):
        ranking.append({
            "key": p.key, "rank": pos, "name": p.name, "status": p.status,
            "severe_miles": p.severe_miles, "high_miles": p.high_miles, "no_travel_miles": p.no_travel_miles,
            "unknown_miles": p.unknown_miles, "average_risk": p.average_risk,
            "duration_seconds": p.duration_seconds, "distance_miles": round(p.distance_miles, 2),
            "decided_by": None if pos == 1 else _deciding_criterion(best, p),
        })

    if best.status == "UNSAFE":
        worst_note = ", ".join(f"{p.name}: {p.no_travel_miles:.1f} NO TRAVEL miles" for p in ranked)
        return Recommendation(
            "NO_SAFE_ROUTE", None, "No safe route is available for this departure.",
            "Every route crosses at least one NO TRAVEL checkpoint at the time the truck would arrive "
            f"({worst_note}). Do not depart as planned: delay departure or reduce the load and re-check.",
            ranking,
        )

    reasons = [_describe_win(best, p, _deciding_criterion(best, p)) for p in ranked[1:]]
    count = len(profiles)
    intro = (f"{best.name} is recommended out of {count} route{'s' if count != 1 else ''}. " if count > 1 else
             f"{best.name} is the only route the routing service returned. ")
    body = (f"It has {best.severe_miles:.1f} severe miles, {best.high_miles:.1f} high-risk miles, an average risk "
            f"of {best.average_risk:.2f} (1 = low, 5 = no travel) and takes {_hm(best.duration_seconds)}.")
    if reasons:
        body += " Compared with the alternatives: " + "; ".join(reasons) + "."
    unsafe = [p.name for p in ranked if p.status == "UNSAFE"]
    if unsafe:
        body += f" Not recommended under any circumstances: {', '.join(unsafe)} (NO TRAVEL conditions)."

    if best.status == "UNVERIFIED":
        return Recommendation(
            "RECOMMENDED_WITH_CAVEATS", best.key, f"{best.name} is the best available, but not fully verified.",
            intro + body + f" Forecast data is missing for {best.unknown_miles:.1f} miles of this route (arrival is "
            "beyond the forecast horizon or the weather service did not answer), so conditions there are unknown.",
            ranking,
        )
    caution = ""
    if best.severe_miles > 0:
        caution = " Caution: this route still includes SEVERE conditions — consider delaying departure."
    elif best.high_miles > 0:
        caution = " Caution: expect HIGH-risk stretches; drive slowly and allow extra time."
    return Recommendation("SAFE_ROUTE_FOUND", best.key, f"Take {best.name}.", intro + body + caution, ranking)
