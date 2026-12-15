from rest_framework.decorators import api_view
from rest_framework.response import Response

from core.exceptions import WeatherRouteError

from .services import DatasetArtefactsMissing, dataset_insights, usage_summary


@api_view(["GET"])
def summary(request):
    return Response(usage_summary(user=request.user))


@api_view(["GET"])
def dataset(request):
    try:
        return Response(dataset_insights())
    except DatasetArtefactsMissing as exc:
        raise WeatherRouteError(f"Dataset reports have not been built ({exc}). Run "
                                "`python manage.py build_dataset_reports`.", code="dataset_reports_missing",
                                status_code=404)
