import uuid

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models


class Trip(models.Model):
    """One route analysis request and its context. Children: routes -> checkpoints -> risk assessments."""

    class Outcome(models.TextChoices):
        SAFE_ROUTE_FOUND = "SAFE_ROUTE_FOUND", "Safe route found"
        RECOMMENDED_WITH_CAVEATS = "RECOMMENDED_WITH_CAVEATS", "Recommended with caveats"
        NO_SAFE_ROUTE = "NO_SAFE_ROUTE", "No safe route available"

    class DataSource(models.TextChoices):
        LIVE = "live", "Live"
        DEMO = "demo", "Demo"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.CASCADE,
                              related_name="trips")
    origin_label = models.CharField(max_length=255)
    origin_lat = models.FloatField(validators=[MinValueValidator(-90), MaxValueValidator(90)])
    origin_lon = models.FloatField(validators=[MinValueValidator(-180), MaxValueValidator(180)])
    destination_label = models.CharField(max_length=255)
    destination_lat = models.FloatField(validators=[MinValueValidator(-90), MaxValueValidator(90)])
    destination_lon = models.FloatField(validators=[MinValueValidator(-180), MaxValueValidator(180)])
    departure_at = models.DateTimeField()
    load_lbs = models.PositiveIntegerField()
    interval_miles = models.PositiveSmallIntegerField()
    routing_source = models.CharField(max_length=10, choices=DataSource.choices)
    weather_source = models.CharField(max_length=40)  # e.g. "open-meteo", "unavailable", "open-meteo (partial)"
    outcome = models.CharField(max_length=32, choices=Outcome.choices)
    warnings = models.JSONField(default=list, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["outcome"]), models.Index(fields=["departure_at"])]

    def __str__(self):
        return f"{self.origin_label} → {self.destination_label} @ {self.departure_at:%Y-%m-%d %H:%M}"
