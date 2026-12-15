from django.db import models


class WeatherCheckpoint(models.Model):
    """A sampled point on a route with the forecast valid at the truck's expected arrival time."""

    class DataStatus(models.TextChoices):
        OK = "ok", "Forecast available"
        PARTIAL = "partial", "Some variables missing"
        BEYOND_HORIZON = "beyond_horizon", "Arrival is beyond the forecast horizon"
        UNAVAILABLE = "unavailable", "Weather service unavailable"

    route = models.ForeignKey("routing.Route", on_delete=models.CASCADE, related_name="checkpoints")
    sequence = models.PositiveIntegerField()
    latitude = models.FloatField()
    longitude = models.FloatField()
    distance_miles = models.FloatField(help_text="Cumulative distance from origin")
    segment_start_miles = models.FloatField()
    segment_end_miles = models.FloatField()
    eta = models.DateTimeField()
    forecast_time = models.DateTimeField(null=True, blank=True, help_text="Forecast hour used (UTC)")
    wind_mph = models.FloatField(null=True, blank=True)
    gust_mph = models.FloatField(null=True, blank=True)
    rain_in_hr = models.FloatField(null=True, blank=True)
    snow_in_hr = models.FloatField(null=True, blank=True)
    temperature_f = models.FloatField(null=True, blank=True)
    weather_code = models.PositiveSmallIntegerField(null=True, blank=True)
    data_status = models.CharField(max_length=16, choices=DataStatus.choices)
    source = models.CharField(max_length=40)
    hourly_series = models.JSONField(default=list, blank=True,
                                     help_text="Hourly forecast at this point from departure (for heatmap slider)")

    class Meta:
        ordering = ["route", "sequence"]
        constraints = [models.UniqueConstraint(fields=["route", "sequence"], name="uniq_checkpoint_seq_per_route")]

    @property
    def segment_miles(self) -> float:
        return self.segment_end_miles - self.segment_start_miles
