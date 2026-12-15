import os

from django.conf import settings
from django.db import connection
from rest_framework.decorators import api_view
from rest_framework.response import Response

from risk_engine.engine import THRESHOLD_TABLE
from routing.providers import get_provider
from weather.services import FORECAST_DAYS, horizon_end


@api_view(["GET"])
def health(request):
    """Liveness + database connectivity."""
    try:
        with connection.cursor() as cur:
            cur.execute("SELECT 1")
        db = "ok"
    except Exception:  # noqa: BLE001 - report, don't crash the health check
        db = "unavailable"
    return Response({"status": "ok" if db == "ok" else "degraded", "database": db}, status=200 if db == "ok" else 503)


@api_view(["GET"])
def app_config(request):
    """What the frontend needs to know about data sources so it can label demo vs live data honestly."""
    provider = get_provider()
    geo_source = provider.source if provider.source != "demo" or settings.GEOCODER != "open-meteo" else "open-meteo"
    return Response({
        "routing": {"source": provider.source, "provider": provider.name, "is_demo": provider.source == "demo"},
        "geocoding": {"source": geo_source, "is_demo": geo_source == "demo"},
        "weather": {"source": "open-meteo", "provider": "Open-Meteo Forecast API", "is_demo": False,
                    "forecast_days": FORECAST_DAYS, "horizon_end": horizon_end().isoformat()},
        "map": {"mapbox_public_token": os.getenv("MAPBOX_PUBLIC_TOKEN", "")},
        "risk_thresholds": THRESHOLD_TABLE,
        "checkpoint_intervals": [10, 25, 50],
        "debug": settings.DEBUG,
    })
