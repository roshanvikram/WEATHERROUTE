from django.db.models import Prefetch
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from routing.models import Route
from weather.models import WeatherCheckpoint

from .models import Trip
from .serializers import TripAnalyzeRequestSerializer, TripDetailSerializer, TripListSerializer
from .services import TripRequest, analyze_trip


def detail_queryset():
    checkpoints = WeatherCheckpoint.objects.select_related("risk").order_by("sequence")
    routes = Route.objects.order_by("rank").prefetch_related(Prefetch("checkpoints", queryset=checkpoints))
    return Trip.objects.select_related("recommendation").prefetch_related(Prefetch("routes", queryset=routes))


class TripViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.DestroyModelMixin,
                  viewsets.GenericViewSet):
    """
    list:     GET    /api/trips/            saved analyses (newest first, paginated: ?limit=&offset=)
    retrieve: GET    /api/trips/{id}/       full analysis (routes, checkpoints, risk, recommendation)
    destroy:  DELETE /api/trips/{id}/
    analyze:  POST   /api/trips/analyze/    run a new analysis and save it
    """

    def get_queryset(self):
        if self.action == "retrieve":
            return detail_queryset()
        qs = Trip.objects.prefetch_related(Prefetch("routes", queryset=Route.objects.defer("geometry")))
        outcome = self.request.query_params.get("outcome")
        return qs.filter(outcome=outcome) if outcome else qs

    def get_serializer_class(self):
        if self.action == "analyze":
            return TripAnalyzeRequestSerializer
        return TripDetailSerializer if self.action == "retrieve" else TripListSerializer

    @action(detail=False, methods=["post"])
    def analyze(self, request):
        serializer = TripAnalyzeRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        trip = analyze_trip(TripRequest(
            origin_label=d["origin"]["label"], origin_lat=d["origin"]["latitude"], origin_lon=d["origin"]["longitude"],
            destination_label=d["destination"]["label"], destination_lat=d["destination"]["latitude"],
            destination_lon=d["destination"]["longitude"], departure_at=d["departure_at"], load_lbs=d["load_lbs"],
            interval_miles=int(d["interval_miles"]),
        ))
        trip = detail_queryset().get(pk=trip.pk)
        return Response(TripDetailSerializer(trip).data, status=status.HTTP_201_CREATED)
