from django.urls import include, path
from rest_framework.routers import DefaultRouter

from ai import views as ai_views
from analytics import views as analytics_views
from core import views as core_views
from deep import views as deep_views
from risk_engine import views as risk_views
from routing import views as routing_views
from accounts import views as accounts_views
from trips.views import TripViewSet
from weather import views as weather_views

router = DefaultRouter(trailing_slash=True)
router.register("trips", TripViewSet, basename="trip")

urlpatterns = [
    path("api/auth/register/", accounts_views.register, name="auth-register"),
    path("api/auth/login/", accounts_views.login, name="auth-login"),
    path("api/auth/logout/", accounts_views.logout, name="auth-logout"),
    path("api/auth/me/", accounts_views.me, name="auth-me"),
    path("api/auth/password/", accounts_views.change_password, name="auth-password"),
    path("api/health/", core_views.health, name="health"),
    path("api/config/", core_views.app_config, name="config"),
    path("api/geocode/", routing_views.geocode, name="geocode"),
    path("api/weather/point/", weather_views.point_forecast, name="weather-point"),
    path("api/weather/relay/", weather_views.relay, name="weather-relay"),
    path("api/risk/thresholds/", risk_views.thresholds, name="risk-thresholds"),
    path("api/risk/evaluate/", risk_views.evaluate, name="risk-evaluate"),
    path("api/analytics/summary/", analytics_views.summary, name="analytics-summary"),
    path("api/analytics/dataset/", analytics_views.dataset, name="analytics-dataset"),
    path("api/ai/status/", ai_views.status, name="ai-status"),
    path("api/ai/agents/<str:key>/run/", ai_views.run, name="ai-run"),
    path("api/dl/lab/", deep_views.lab, name="dl-lab"),
    path("api/", include(router.urls)),
]
