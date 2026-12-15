from django.db import models


class RouteRecommendation(models.Model):
    trip = models.OneToOneField("trips.Trip", on_delete=models.CASCADE, related_name="recommendation")
    recommended_route = models.ForeignKey("routing.Route", on_delete=models.SET_NULL, null=True, blank=True,
                                          related_name="+")
    outcome = models.CharField(max_length=32)
    headline = models.CharField(max_length=255)
    explanation = models.TextField()
    ranking = models.JSONField(default=list, help_text="Ordered route comparison with the deciding criterion")
    created_at = models.DateTimeField(auto_now_add=True)
