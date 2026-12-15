from datetime import datetime, timedelta, timezone

from rest_framework import serializers

from recommendations.models import RouteRecommendation
from risk_engine.engine import RiskLevel
from risk_engine.models import RiskAssessment
from routing.models import Route
from weather.models import WeatherCheckpoint
from weather.services import FORECAST_DAYS, horizon_end

from .models import Trip

MAX_LOAD_LBS = 100_000
INTERVAL_CHOICES = (10, 25, 50)


def level_label(value):
    return RiskLevel(value).label if value else None


# ---------- input ----------

class PlaceInputSerializer(serializers.Serializer):
    label = serializers.CharField(max_length=255, trim_whitespace=True)
    latitude = serializers.FloatField(min_value=-90, max_value=90)
    longitude = serializers.FloatField(min_value=-180, max_value=180)


class TripAnalyzeRequestSerializer(serializers.Serializer):
    origin = PlaceInputSerializer()
    destination = PlaceInputSerializer()
    departure_at = serializers.DateTimeField(help_text="ISO 8601 with a UTC offset, e.g. 2026-12-16T08:00:00-06:00")
    load_lbs = serializers.IntegerField(min_value=0, max_value=MAX_LOAD_LBS, error_messages={
        "max_value": f"Load weight must be {MAX_LOAD_LBS:,} lb or less.",
        "min_value": "Load weight cannot be negative.",
    })
    interval_miles = serializers.ChoiceField(choices=INTERVAL_CHOICES, error_messages={
        "invalid_choice": "Checkpoint interval must be 10, 25 or 50 miles."})

    def validate_departure_at(self, value: datetime):
        value = value.astimezone(timezone.utc)
        now = datetime.now(timezone.utc)
        if value < now - timedelta(hours=1):
            raise serializers.ValidationError("Departure time is in the past. Choose a time from now onwards.")
        if value > horizon_end(now):
            raise serializers.ValidationError(
                f"Departure must be within the {FORECAST_DAYS}-day weather forecast window "
                f"(on or before {horizon_end(now):%b %d, %Y %H:%M} UTC).")
        return value

    def validate(self, attrs):
        o, d = attrs["origin"], attrs["destination"]
        if abs(o["latitude"] - d["latitude"]) < 1e-3 and abs(o["longitude"] - d["longitude"]) < 1e-3:
            raise serializers.ValidationError({"destination": ["Destination must be different from the origin."]})
        return attrs


class RiskEvaluateSerializer(serializers.Serializer):
    wind_mph = serializers.FloatField(min_value=0, max_value=300, required=False, allow_null=True)
    rain_in_hr = serializers.FloatField(min_value=0, max_value=50, required=False, allow_null=True)
    snow_in_hr = serializers.FloatField(min_value=0, max_value=50, required=False, allow_null=True)
    load_lbs = serializers.IntegerField(min_value=0, max_value=MAX_LOAD_LBS)


# ---------- output ----------

class RiskAssessmentSerializer(serializers.ModelSerializer):
    overall = serializers.SerializerMethodField()
    wind = serializers.SerializerMethodField()
    rain = serializers.SerializerMethodField()
    snow = serializers.SerializerMethodField()
    load = serializers.SerializerMethodField()

    class Meta:
        model = RiskAssessment
        fields = ["overall", "overall_level", "wind", "rain", "snow", "load", "governing_factors", "explanation",
                  "advice", "data_complete"]

    def get_overall(self, o): return level_label(o.overall_level)
    def get_wind(self, o): return level_label(o.wind_level)
    def get_rain(self, o): return level_label(o.rain_level)
    def get_snow(self, o): return level_label(o.snow_level)
    def get_load(self, o): return level_label(o.load_level)


class CheckpointSerializer(serializers.ModelSerializer):
    risk = RiskAssessmentSerializer()
    segment_miles = serializers.FloatField(read_only=True)

    class Meta:
        model = WeatherCheckpoint
        fields = ["id", "sequence", "latitude", "longitude", "distance_miles", "segment_start_miles",
                  "segment_end_miles", "segment_miles", "eta", "forecast_time", "wind_mph", "gust_mph", "rain_in_hr",
                  "snow_in_hr", "temperature_f", "weather_code", "data_status", "source", "risk", "hourly_series"]


class RouteSerializer(serializers.ModelSerializer):
    checkpoints = CheckpointSerializer(many=True)
    max_risk_label = serializers.SerializerMethodField()

    class Meta:
        model = Route
        fields = ["id", "index", "name", "summary", "distance_miles", "duration_seconds", "eta", "geometry", "source",
                  "status", "rank", "is_recommended", "low_miles", "moderate_miles", "high_miles", "severe_miles",
                  "no_travel_miles", "unknown_miles", "average_risk", "max_risk", "max_risk_label", "checkpoints"]

    def get_max_risk_label(self, o): return level_label(o.max_risk)


class RecommendationSerializer(serializers.ModelSerializer):
    class Meta:
        model = RouteRecommendation
        fields = ["outcome", "recommended_route", "headline", "explanation", "ranking", "created_at"]


class TripDetailSerializer(serializers.ModelSerializer):
    routes = RouteSerializer(many=True)
    recommendation = RecommendationSerializer()

    class Meta:
        model = Trip
        fields = ["id", "origin_label", "origin_lat", "origin_lon", "destination_label", "destination_lat",
                  "destination_lon", "departure_at", "load_lbs", "interval_miles", "routing_source", "weather_source",
                  "outcome", "warnings", "created_at", "recommendation", "routes"]


class TripListSerializer(serializers.ModelSerializer):
    recommended_route = serializers.SerializerMethodField()
    route_count = serializers.SerializerMethodField()
    risk_summary = serializers.SerializerMethodField()

    class Meta:
        model = Trip
        fields = ["id", "origin_label", "destination_label", "departure_at", "load_lbs", "interval_miles",
                  "routing_source", "weather_source", "outcome", "created_at", "route_count", "recommended_route",
                  "risk_summary"]

    def _routes(self, o):
        return list(o.routes.all())

    def get_route_count(self, o):
        return len(self._routes(o))

    def get_recommended_route(self, o):
        r = next((r for r in self._routes(o) if r.is_recommended), None)
        if r is None:
            return None
        return {"id": r.id, "name": r.name, "distance_miles": r.distance_miles, "duration_seconds": r.duration_seconds,
                "eta": r.eta, "status": r.status}

    def get_risk_summary(self, o):
        routes = self._routes(o)
        best = next((r for r in routes if r.is_recommended), None) or (min(routes, key=lambda r: r.rank) if routes else None)
        if best is None:
            return None
        return {"route_name": best.name, "severe_miles": best.severe_miles, "high_miles": best.high_miles,
                "no_travel_miles": best.no_travel_miles, "average_risk": best.average_risk,
                "max_risk": level_label(best.max_risk), "status": best.status}
