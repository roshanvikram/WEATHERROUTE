from django.db import models


class RiskAssessment(models.Model):
    """Risk classification of one checkpoint. Levels: 1 LOW, 2 MODERATE, 3 HIGH, 4 SEVERE, 5 NO TRAVEL."""

    LEVEL_CHOICES = [(1, "LOW"), (2, "MODERATE"), (3, "HIGH"), (4, "SEVERE"), (5, "NO TRAVEL")]

    checkpoint = models.OneToOneField("weather.WeatherCheckpoint", on_delete=models.CASCADE, related_name="risk")
    overall_level = models.PositiveSmallIntegerField(choices=LEVEL_CHOICES, null=True, blank=True, db_index=True)
    wind_level = models.PositiveSmallIntegerField(choices=LEVEL_CHOICES, null=True, blank=True)
    rain_level = models.PositiveSmallIntegerField(choices=LEVEL_CHOICES, null=True, blank=True)
    snow_level = models.PositiveSmallIntegerField(choices=LEVEL_CHOICES, null=True, blank=True)
    load_level = models.PositiveSmallIntegerField(choices=LEVEL_CHOICES, null=True, blank=True)
    governing_factors = models.JSONField(default=list)
    explanation = models.TextField()
    advice = models.CharField(max_length=255, blank=True)
    data_complete = models.BooleanField(default=True)
