"""Django settings for WeatherRoute. All deployment-specific values come from environment variables."""
from __future__ import annotations

import os
from pathlib import Path

import dj_database_url
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = BASE_DIR.parent
load_dotenv(BASE_DIR / ".env")


def env_bool(name: str, default: bool = False) -> bool:
    return os.getenv(name, str(default)).strip().lower() in ("1", "true", "yes", "on")


def env_list(name: str, default: str = "") -> list[str]:
    return [item.strip() for item in os.getenv(name, default).split(",") if item.strip()]


DEBUG = env_bool("DJANGO_DEBUG", False)
SECRET_KEY = os.getenv("DJANGO_SECRET_KEY") or ("dev-insecure-key-change-me" if DEBUG else None)
if not SECRET_KEY:
    raise RuntimeError("DJANGO_SECRET_KEY must be set when DJANGO_DEBUG is false")

ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1")
ON_VERCEL = bool(os.getenv("VERCEL"))
if ON_VERCEL:
    # Every deployment gets its own *.vercel.app URL; custom domains are added with DJANGO_ALLOWED_HOSTS.
    ALLOWED_HOSTS += [".vercel.app"]
CSRF_TRUSTED_ORIGINS = env_list("DJANGO_CSRF_TRUSTED_ORIGINS")

INSTALLED_APPS = [
    "django.contrib.contenttypes",
    "django.contrib.auth",
    "django.contrib.staticfiles",
    "rest_framework",
    "rest_framework.authtoken",
    "corsheaders",
    "core",
    "routing",
    "weather",
    "risk_engine",
    "recommendations",
    "analytics",
    "trips",
    "deep",
    "ai",
    "accounts",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "core.middleware.RequestLoggingMiddleware",
]

ROOT_URLCONF = "config.urls"
TEMPLATES = [{
    "BACKEND": "django.template.backends.django.DjangoTemplates",
    "DIRS": [], "APP_DIRS": True, "OPTIONS": {"context_processors": []},
}]
WSGI_APPLICATION = "config.wsgi.application"

DATABASES = {
    "default": dj_database_url.parse(
        # DATABASE_URL, or the POSTGRES_URL a Vercel Marketplace Postgres (Neon) sets
        os.getenv("DATABASE_URL") or os.getenv("POSTGRES_URL")
        or "postgres://weatherroute:weatherroute@localhost:5432/weatherroute",
        # Serverless functions should not hold connections open between requests
        conn_max_age=int(os.getenv("DB_CONN_MAX_AGE", "0" if ON_VERCEL else "60")),
    )
}

CACHES = {
    "default": {
        "BACKEND": os.getenv("CACHE_BACKEND", "django.core.cache.backends.db.DatabaseCache"),
        "LOCATION": os.getenv("CACHE_LOCATION", "weatherroute_cache"),
        "TIMEOUT": 3600,
    }
}

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = False
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

REST_FRAMEWORK = {
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "DEFAULT_AUTHENTICATION_CLASSES": ["accounts.auth.DeviceTokenAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.AllowAny"],
    "EXCEPTION_HANDLER": "core.exceptions.api_exception_handler",
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.LimitOffsetPagination",
    "PAGE_SIZE": 20,
    "DEFAULT_THROTTLE_CLASSES": ["rest_framework.throttling.AnonRateThrottle",
                                 "rest_framework.throttling.UserRateThrottle"],
    "DEFAULT_THROTTLE_RATES": {"anon": os.getenv("API_RATE_LIMIT", "600/hour"),
                               "user": os.getenv("API_USER_RATE_LIMIT", "2000/hour"),
                               "auth": os.getenv("AUTH_RATE_LIMIT", "20/minute")},
}

CORS_ALLOWED_ORIGINS = env_list("CORS_ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")

# --- Security (production) ---
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SECURE_SSL_REDIRECT = env_bool("DJANGO_SECURE_SSL_REDIRECT", not DEBUG)
SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = not DEBUG
SECURE_HSTS_SECONDS = int(os.getenv("DJANGO_HSTS_SECONDS", "0" if DEBUG else "3600"))
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = "DENY"

# --- External services ---
MAPBOX_ACCESS_TOKEN = os.getenv("MAPBOX_ACCESS_TOKEN", "").strip()
MAPBOX_API_BASE = os.getenv("MAPBOX_API_BASE", "https://api.mapbox.com")
# Claude (Anthropic) — optional. Without a key the AI agent pages show a "connect" state; nothing is simulated.
ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY", "").strip()
ANTHROPIC_AUTH_TOKEN = os.getenv("ANTHROPIC_AUTH_TOKEN", "").strip()
ANTHROPIC_MODEL = os.getenv("ANTHROPIC_MODEL", "claude-opus-5-5").strip()
# Groq (OpenAI-compatible) — optional alternative provider for the same agents.
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
GROQ_MODEL = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b").strip()
# Used when GROQ_MODEL is rate-limited (each Groq model has its own per-minute budget). Empty to disable.
GROQ_FALLBACK_MODEL = os.getenv("GROQ_FALLBACK_MODEL", "openai/gpt-oss-20b").strip()
# Max size of one Groq request in characters (system prompt + tools + conversation). The free plan allows
# 8,000 tokens per minute and this JSON runs ~2 characters per token; raise it on a paid plan. 0 = no limit.
GROQ_REQUEST_CHAR_BUDGET = int(os.getenv("GROQ_REQUEST_CHAR_BUDGET", "11000"))
GROQ_BASE_URL = os.getenv("GROQ_BASE_URL", "https://api.groq.com/openai/v1").strip()
# anthropic | groq. Empty: use whichever key is set (Claude first).
AI_PROVIDER = os.getenv("AI_PROVIDER", "").strip().lower()
OPEN_METEO_BASE_URL = os.getenv("OPEN_METEO_BASE_URL", "https://api.open-meteo.com/v1/forecast")
# Open-Meteo's free daily limit is per IP address. When it refuses this machine (or cannot be reached), forecasts
# are fetched through another WeatherRoute server's relay instead, e.g. https://<site>/api/weather/relay/.
# WEATHER_RELAY_TOKEN is the shared secret: a server with it set serves the relay; a client sends it. Empty: off.
OPEN_METEO_FALLBACK_URL = os.getenv("OPEN_METEO_FALLBACK_URL", "").strip()
WEATHER_RELAY_TOKEN = os.getenv("WEATHER_RELAY_TOKEN", "").strip()
OPEN_METEO_GEOCODING_URL = os.getenv("OPEN_METEO_GEOCODING_URL", "https://geocoding-api.open-meteo.com/v1/search")
# Place search without a Mapbox token: "open-meteo" (worldwide) or "builtin" (offline list of US cities)
GEOCODER = os.getenv("GEOCODER", "open-meteo").strip().lower()
OPEN_METEO_API_KEY = os.getenv("OPEN_METEO_API_KEY", "").strip()  # commercial plan only; optional
HTTP_CONNECT_TIMEOUT = float(os.getenv("HTTP_CONNECT_TIMEOUT", "5"))
HTTP_READ_TIMEOUT = float(os.getenv("HTTP_READ_TIMEOUT", "8"))
HTTP_MAX_RETRIES = int(os.getenv("HTTP_MAX_RETRIES", "3"))
WEATHER_CACHE_SECONDS = int(os.getenv("WEATHER_CACHE_SECONDS", "1800"))   # forecasts update hourly
ROUTE_CACHE_SECONDS = int(os.getenv("ROUTE_CACHE_SECONDS", "21600"))
GEOCODE_CACHE_SECONDS = int(os.getenv("GEOCODE_CACHE_SECONDS", "86400"))
WEATHER_BATCH_SIZE = int(os.getenv("WEATHER_BATCH_SIZE", "50"))
# Demo routing is used only when no Mapbox token is configured (or when explicitly forced).
# Real road routes without a Mapbox token: an OSRM server (the public demo server by default). Empty: demo routes.
OSRM_BASE_URL = os.getenv("OSRM_BASE_URL", "https://router.project-osrm.org").strip()
FORCE_DEMO_ROUTING = env_bool("FORCE_DEMO_ROUTING", False)

DATASET_PROCESSED_DIR = Path(os.getenv("DATASET_PROCESSED_DIR", str(REPO_ROOT / "data" / "processed")))

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"plain": {"format": "%(asctime)s %(levelname)s %(name)s %(message)s"}},
    "handlers": {"console": {"class": "logging.StreamHandler", "formatter": "plain"}},
    "root": {"handlers": ["console"], "level": os.getenv("LOG_LEVEL", "INFO")},
    "loggers": {"django.db.backends": {"level": "WARNING"}},
}

# The API is stateless JSON with no session or cookie authentication (DEFAULT_AUTHENTICATION_CLASSES is empty),
# so CSRF middleware has nothing to protect; this is recorded rather than hidden.
SILENCED_SYSTEM_CHECKS = ["security.W003"]

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 8}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]
