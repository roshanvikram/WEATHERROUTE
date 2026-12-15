"""GET /api/dl/lab/?lat=&lon=&load_lbs= — train the ten deep-learning features on live data for one point."""
from datetime import datetime, timezone

from django.core.cache import cache
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .data import fetch_live
from .lab import run_lab


class LabQuery(serializers.Serializer):
    lat = serializers.FloatField(min_value=-90, max_value=90)
    lon = serializers.FloatField(min_value=-180, max_value=180)
    load_lbs = serializers.IntegerField(min_value=0, max_value=100_000, default=0)
    refresh = serializers.BooleanField(default=False)


def lab_result(lat: float, lon: float, load_lbs: int, *, refresh: bool = False) -> dict:
    now = datetime.now(timezone.utc)
    key = f"dl:lab:v1:{lat:.2f}:{lon:.2f}:{load_lbs}:{now:%Y%m%d%H}"
    if not refresh:
        hit = cache.get(key)
        if hit is not None:
            return {**hit, "cached": True}
    result = run_lab(fetch_live(lat, lon, now=now), load_lbs)
    cache.set(key, result, 3600)
    return {**result, "cached": False}


@api_view(["GET"])
def lab(request):
    q = LabQuery(data=request.query_params)
    q.is_valid(raise_exception=True)
    d = q.validated_data
    return Response(lab_result(d["lat"], d["lon"], d["load_lbs"], refresh=d["refresh"]))
