from django.db import models


class Route(models.Model):
    """A drivable alternative returned by the routing provider, with its aggregated risk profile."""

    class Status(models.TextChoices):
        SAFE = "SAFE", "Safe (no NO TRAVEL checkpoints)"
        UNVERIFIED = "UNVERIFIED", "Unverified (missing forecast data)"
        UNSAFE = "UNSAFE", "Unsafe (contains a NO TRAVEL checkpoint)"

    trip = models.ForeignKey("trips.Trip", on_delete=models.CASCADE, related_name="routes")
    index = models.PositiveSmallIntegerField(help_text="Order returned by the provider (0 = provider primary)")
    name = models.CharField(max_length=255)
    summary = models.CharField(max_length=500, blank=True)
    distance_miles = models.FloatField()
    duration_seconds = models.FloatField()
    eta = models.DateTimeField()
    geometry = models.JSONField(help_text="GeoJSON LineString coordinates [[lon, lat], ...]")
    source = models.CharField(max_length=10)

    status = models.CharField(max_length=12, choices=Status.choices)
    rank = models.PositiveSmallIntegerField()
    is_recommended = models.BooleanField(default=False)
    low_miles = models.FloatField(default=0)
    moderate_miles = models.FloatField(default=0)
    high_miles = models.FloatField(default=0)
    severe_miles = models.FloatField(default=0)
    no_travel_miles = models.FloatField(default=0)
    unknown_miles = models.FloatField(default=0)
    average_risk = models.FloatField(null=True, blank=True, help_text="Distance-weighted mean, LOW=1 … NO TRAVEL=5")
    max_risk = models.PositiveSmallIntegerField(null=True, blank=True)

    class Meta:
        ordering = ["trip", "rank"]
        constraints = [models.UniqueConstraint(fields=["trip", "index"], name="uniq_route_index_per_trip")]
        indexes = [models.Index(fields=["status"]), models.Index(fields=["is_recommended"])]

    def __str__(self):
        return f"{self.name} ({self.distance_miles:.0f} mi, {self.status})"
