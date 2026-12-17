import pytest
from django.core.cache import cache


@pytest.fixture(autouse=True)
def _isolated_settings(settings):
    settings.CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
    settings.MAPBOX_ACCESS_TOKEN = ""
    settings.GROQ_API_KEY = ""   # tests never call a real AI service
    settings.AI_PROVIDER = ""
    settings.FORCE_DEMO_ROUTING = False
    settings.OSRM_BASE_URL = ""   # tests opt in to OSRM routing
    settings.GEOCODER = "builtin"  # tests never hit the live geocoder unless they opt in
    settings.HTTP_MAX_RETRIES = 0
    settings.OPEN_METEO_FALLBACK_URL = ""   # tests opt in to the relay
    settings.WEATHER_RELAY_TOKEN = ""
    settings.SECURE_SSL_REDIRECT = False
    settings.REST_FRAMEWORK = {**settings.REST_FRAMEWORK, "DEFAULT_THROTTLE_CLASSES": []}
    import core.http
    core.http._session = None
    cache.clear()
    yield
    cache.clear()
    core.http._session = None
