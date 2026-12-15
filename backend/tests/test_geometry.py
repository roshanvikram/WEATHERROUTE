from datetime import datetime, timedelta, timezone

import pytest

from routing.geometry import cumulative_distances, generate_checkpoints, haversine_miles, point_at_distance

DEP = datetime(2026, 12, 16, 8, 0, tzinfo=timezone.utc)


def straight_line(miles: float, n: int = 50):
    # Along the equator 1 degree of longitude = 69.0934 miles with the mean radius.
    deg = miles / haversine_miles(0, 0, 1, 0)
    return [[deg * i / n, 0.0] for i in range(n + 1)]


def test_haversine_known_distances():
    assert haversine_miles(0, 0, 1, 0) == pytest.approx(69.09, abs=0.01)
    # Chicago -> Indianapolis great-circle ≈ 165 miles
    assert haversine_miles(-87.6298, 41.8781, -86.1581, 39.7684) == pytest.approx(165, abs=2)


def test_checkpoints_at_exact_multiples():
    coords = straight_line(100)
    cps = generate_checkpoints(coords, 100, 7200, DEP, 25)
    assert [round(c.distance_miles, 6) for c in cps] == [0, 25, 50, 75, 100]
    assert sum(c.segment_miles for c in cps) == pytest.approx(100)
    assert cps[0].segment_miles == pytest.approx(12.5) and cps[2].segment_miles == pytest.approx(25)


@pytest.mark.parametrize("interval,expected", [(10, 14), (25, 6), (50, 4)])
def test_checkpoint_counts_include_destination(interval, expected):
    cps = generate_checkpoints(straight_line(123), 123, 3600 * 2, DEP, interval)
    assert len(cps) == expected
    assert cps[-1].distance_miles == pytest.approx(123)
    assert sum(c.segment_miles for c in cps) == pytest.approx(123)
    assert cps[-1].lon == pytest.approx(straight_line(123)[-1][0])


def test_no_duplicate_destination_checkpoint():
    cps = generate_checkpoints(straight_line(100.2), 100.2, 3600, DEP, 25)
    assert [round(c.distance_miles, 1) for c in cps] == [0, 25, 50, 75, 100.2]


def test_uniform_arrival_times():
    cps = generate_checkpoints(straight_line(100), 100, 2 * 3600, DEP, 25)
    assert cps[0].eta == DEP
    assert cps[2].eta == DEP + timedelta(hours=1)
    assert cps[-1].eta == DEP + timedelta(hours=2)


def test_arrival_times_follow_provider_durations():
    coords = [[0, 0], [0.5, 0], [1, 0]]
    total = cumulative_distances(coords)[-1]
    # first half slow (3 h), second half fast (1 h)
    cps = generate_checkpoints(coords, total, 4 * 3600, DEP, total / 2, vertex_durations=[3 * 3600, 3600])
    assert cps[1].eta == DEP + timedelta(hours=3)
    assert cps[-1].eta == DEP + timedelta(hours=4)


def test_distance_scaled_to_provider_distance():
    coords = straight_line(100)
    cps = generate_checkpoints(coords, 110, 3600, DEP, 50)  # provider says road is 110 mi
    assert [round(c.distance_miles, 6) for c in cps] == [0, 50, 100, 110]
    assert sum(c.segment_miles for c in cps) == pytest.approx(110)


def test_point_interpolation():
    coords = [[0, 0], [2, 0]]
    cum = cumulative_distances(coords)
    lon, lat = point_at_distance(coords, cum, cum[-1] / 4)
    assert lon == pytest.approx(0.5) and lat == 0


def test_invalid_inputs():
    with pytest.raises(ValueError):
        generate_checkpoints(straight_line(10), 10, 600, DEP, 0)
    with pytest.raises(ValueError):
        generate_checkpoints([[0, 0]], 10, 600, DEP, 10)
