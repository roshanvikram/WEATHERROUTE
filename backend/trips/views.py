from django.db.models import Prefetch
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from core.exceptions import WeatherRouteError
from recommendations.engine import RouteRiskProfile, Segment
from risk_engine.engine import assess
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
    load_sensitivity: GET /api/trips/{id}/load-sensitivity/?loads=20000,40000  re-rate stored weather at other loads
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

    @action(detail=True, methods=["get"], url_path="load-sensitivity")
    def load_sensitivity(self, request, pk=None):
        """Re-rate every stored checkpoint at other truck loads with the same risk engine (weather unchanged)."""
        trip = detail_queryset().get(pk=self.get_object().pk)
        raw = request.query_params.get("loads")
        if raw:
            try:
                loads = sorted({int(x) for x in raw.split(",") if x.strip()})
            except ValueError:
                raise WeatherRouteError("loads must be comma-separated whole pounds.", code="validation_error")
        else:
            loads = sorted(set(range(0, 80_001, 5_000)) | {30_001, 40_001, trip.load_lbs})
        if not loads or len(loads) > 60 or loads[0] < 0 or loads[-1] > 100_000:
            raise WeatherRouteError("Give 1-60 loads between 0 and 100,000 lb.", code="validation_error")
        routes = []
        for route in trip.routes.all():
            cps = list(route.checkpoints.all())
            rows = []
            for load in loads:
                segs = [Segment(c.segment_miles, assess(c.wind_mph, c.rain_in_hr, c.snow_in_hr, load).overall) for c in cps]
                p = RouteRiskProfile(str(route.index), route.name, route.duration_seconds, route.distance_miles, segs).compute()
                rows.append({"load_lbs": load, "status": p.status, "max_risk": int(p.max_risk) if p.max_risk else None,
                             "no_travel_miles": p.miles["NO TRAVEL"], "severe_miles": p.miles["SEVERE"],
                             "high_miles": p.miles["HIGH"], "average_risk": p.average_risk})
            routes.append({"route_id": route.id, "index": route.index, "name": route.name, "rows": rows})
        return Response({"trip_id": str(trip.id), "trip_load_lbs": trip.load_lbs, "loads": loads, "routes": routes})
