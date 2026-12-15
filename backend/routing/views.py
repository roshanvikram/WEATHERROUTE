from rest_framework.decorators import api_view
from rest_framework.response import Response

from core.exceptions import WeatherRouteError

from .providers import get_provider


@api_view(["GET"])
def geocode(request):
    """GET /api/geocode/?q=Chicago — location autocomplete (Mapbox; without a token, Open-Meteo's worldwide search)."""
    q = (request.query_params.get("q") or "").strip()
    if len(q) < 2:
        raise WeatherRouteError("Type at least 2 characters to search for a location.", code="query_too_short")
    if len(q) > 200:
        raise WeatherRouteError("Search text is too long.", code="query_too_long")
    provider = get_provider()
    places = provider.geocode(q)
    source = places[0].source if places else provider.source
    return Response({"source": source, "is_demo": source == "demo",
                     "results": [p.to_dict() for p in places]})
