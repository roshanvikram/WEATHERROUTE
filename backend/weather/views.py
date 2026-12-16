"""Live point forecast: the Open-Meteo forecast for one location, with the risk level for each hour."""
from datetime import datetime, timedelta, timezone

from rest_framework import serializers
import hmac

from django.conf import settings
from django.http import Http404
from rest_framework.decorators import api_view, authentication_classes, throttle_classes
from rest_framework.response import Response

from core.exceptions import ServiceUnavailable
from risk_engine.engine import assess

from core.http import get_json

from .services import RELAY_PARAMS, SOURCE, OpenMeteoClient, floor_hour, horizon_end, hourly_series


class PointQuerySerializer(serializers.Serializer):
    lat = serializers.FloatField(min_value=-90, max_value=90)
    lon = serializers.FloatField(min_value=-180, max_value=180)
    load_lbs = serializers.IntegerField(min_value=0, max_value=100_000, default=0)
    hours = serializers.IntegerField(min_value=1, max_value=168, default=48)


@api_view(["GET"])
def point_forecast(request):
    """GET /api/weather/point/?lat=&lon=&load_lbs=&hours= — never simulated; 503 if the forecast is unavailable."""
    q = PointQuerySerializer(data=request.query_params)
    q.is_valid(raise_exception=True)
    d = q.validated_data
    now = datetime.now(timezone.utc)
    start = floor_hour(now)
    hours = min(d["hours"], int((horizon_end(now) - start).total_seconds() // 3600))
    pf = OpenMeteoClient().fetch([(d["lat"], d["lon"])], start.date(), (start + timedelta(hours=hours)).date())[0]
    if pf.error:
        raise ServiceUnavailable(f"The weather forecast is unavailable for this location: {pf.error}",
                                 code="weather_unavailable")
    series = hourly_series(pf, start, hours)
    for e in series:
        r = assess(e["wind_mph"], e["rain_in_hr"], e["snow_in_hr"], d["load_lbs"])
        e["level"] = int(r.overall) if r.overall is not None else None
        e["governing_factors"] = r.governing_factors
    rated = [e for e in series if e["level"] is not None]
    worst = max(rated, key=lambda e: (e["level"], -e["h"]), default=None)
    return Response({
        "latitude": d["lat"], "longitude": d["lon"], "load_lbs": d["load_lbs"], "source": SOURCE,
        "issued_at": now.isoformat(), "start": start.isoformat(), "hours": hours,
        "series": series,
        "worst": worst and {"t": worst["t"], "h": worst["h"], "level": worst["level"],
                            "governing_factors": worst["governing_factors"]},
    })



@api_view(["GET"])
@authentication_classes([])
@throttle_classes([])
def relay(request):
    """GET /api/weather/relay/ — forward a forecast request to Open-Meteo, for another WeatherRoute server whose own
    connection Open-Meteo refuses. Only with the shared X-Relay-Token; otherwise it does not exist (404)."""
    token = settings.WEATHER_RELAY_TOKEN
    if not token or not hmac.compare_digest(request.headers.get("X-Relay-Token", ""), token):
        raise Http404
    params = {k: request.query_params[k] for k in RELAY_PARAMS if k in request.query_params}
    return Response(get_json("Open-Meteo", settings.OPEN_METEO_BASE_URL, params))
