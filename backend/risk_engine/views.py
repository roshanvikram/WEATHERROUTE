from rest_framework.decorators import api_view
from rest_framework.response import Response

from trips.serializers import RiskEvaluateSerializer

from .engine import THRESHOLD_TABLE, assess


@api_view(["GET"])
def thresholds(request):
    return Response(THRESHOLD_TABLE)


@api_view(["POST"])
def evaluate(request):
    """Classify a single set of conditions — used by the Settings 'risk calculator' and for transparency."""
    s = RiskEvaluateSerializer(data=request.data)
    s.is_valid(raise_exception=True)
    d = s.validated_data
    result = assess(d.get("wind_mph"), d.get("rain_in_hr"), d.get("snow_in_hr"), d["load_lbs"])
    return Response(result.to_dict())
