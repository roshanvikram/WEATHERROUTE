import pytest

from recommendations.engine import RouteRiskProfile, Segment, recommend
from risk_engine.engine import RiskLevel as L


def profile(key, segs, hours=10.0):
    return RouteRiskProfile(key, f"Route {key}", hours * 3600, sum(m for m, _ in segs),
                            [Segment(m, lvl) for m, lvl in segs]).compute()


def test_profile_aggregation():
    p = profile("A", [(10, L.LOW), (5, L.HIGH), (5, L.SEVERE)])
    assert p.miles["LOW"] == 10 and p.high_miles == 5 and p.severe_miles == 5
    assert p.average_risk == pytest.approx((10 * 1 + 5 * 3 + 5 * 4) / 20)
    assert p.status == "SAFE" and p.max_risk == L.SEVERE


def test_rank_by_severe_miles_first():
    a = profile("A", [(90, L.LOW), (10, L.SEVERE)], hours=5)
    b = profile("B", [(50, L.LOW), (50, L.HIGH)], hours=9)   # more high miles but fewer severe
    rec = recommend([a, b])
    assert rec.recommended_key == "B" and rec.ranking[1]["decided_by"] == "SEVERE miles"


def test_rank_by_high_miles_second():
    a = profile("A", [(80, L.LOW), (20, L.HIGH)], hours=5)
    b = profile("B", [(40, L.MODERATE), (50, L.MODERATE), (10, L.HIGH)], hours=9)
    rec = recommend([a, b])
    assert rec.recommended_key == "B" and rec.ranking[1]["decided_by"] == "HIGH miles"


def test_rank_by_average_risk_third():
    a = profile("A", [(50, L.MODERATE), (50, L.LOW)], hours=5)
    b = profile("B", [(100, L.LOW)], hours=9)
    rec = recommend([a, b])
    assert rec.recommended_key == "B" and rec.ranking[1]["decided_by"] == "average risk"


def test_rank_by_travel_time_last():
    a = profile("A", [(100, L.LOW)], hours=9)
    b = profile("B", [(120, L.LOW)], hours=8)
    rec = recommend([a, b])
    assert rec.recommended_key == "B" and rec.ranking[1]["decided_by"] == "travel time"


def test_unsafe_route_never_recommended_even_if_better_otherwise():
    a = profile("A", [(99, L.LOW), (1, L.NO_TRAVEL)], hours=2)
    b = profile("B", [(50, L.SEVERE), (50, L.HIGH)], hours=20)
    rec = recommend([a, b])
    assert a.status == "UNSAFE"
    assert rec.recommended_key == "B" and rec.outcome == "SAFE_ROUTE_FOUND"
    assert "Not recommended under any circumstances: Route A" in rec.explanation
    assert "SEVERE" in rec.explanation   # caution about remaining severe conditions


def test_all_unsafe_reports_no_safe_route():
    rec = recommend([profile("A", [(10, L.NO_TRAVEL)]), profile("B", [(5, L.LOW), (5, L.NO_TRAVEL)])])
    assert rec.outcome == "NO_SAFE_ROUTE" and rec.recommended_key is None
    assert "No safe route" in rec.headline


def test_unverified_routes_rank_after_verified_and_carry_caveat():
    a = profile("A", [(50, L.LOW), (50, None)], hours=1)
    b = profile("B", [(100, L.MODERATE)], hours=9)
    assert a.status == "UNVERIFIED" and a.unknown_miles == 50
    assert recommend([a, b]).recommended_key == "B"
    rec = recommend([a])
    assert rec.outcome == "RECOMMENDED_WITH_CAVEATS" and "missing" in rec.explanation


def test_single_route_and_ties_keep_provider_order():
    rec = recommend([profile("A", [(10, L.LOW)])])
    assert rec.recommended_key == "A" and "only route" in rec.explanation
    tie = recommend([profile("X", [(10, L.LOW)], 3), profile("Y", [(10, L.LOW)], 3)])
    assert tie.recommended_key == "X" and tie.ranking[1]["decided_by"].startswith("tie")


def test_float_noise_does_not_decide():
    a = profile("A", [(10.000000001, L.HIGH)], hours=5)
    b = profile("B", [(10.0, L.HIGH)], hours=4)
    assert recommend([a, b]).recommended_key == "B"   # decided by time, not by 1e-9 miles
