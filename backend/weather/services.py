"""Open-Meteo forecast integration.

Accuracy rules:
* All times are UTC (`timezone=GMT`).
* Open-Meteo hourly `rain`, `showers` and `snowfall` are totals over the PRECEDING hour, stamped at the end
  of that hour. For an arrival at time t, the hour that contains t is the one stamped ceil(t). Rain intensity
  (in/hr) = (rain + showers) mm / 25.4; snowfall intensity (in/hr) = snowfall cm / 2.54.
* Wind speed, gusts and temperature are instantaneous at the stamp; values at t are linearly interpolated
  between the two surrounding hours.
* Requests for many checkpoints are batched (Open-Meteo accepts comma-separated coordinate lists), points are
  de-duplicated at 0.01° (~1 km; below the models' grid spacing) and cached per point and date window.
* Arrival times beyond the forecast horizon are reported as unavailable — never extrapolated or invented.
"""
from __future__ import annotations

import logging
import math
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone

from django.conf import settings
from django.core.cache import cache

from core.exceptions import ExternalServiceError
from core.http import get_json

from .units import celsius_to_fahrenheit, cm_to_inches, kmh_to_mph, mm_to_inches

logger = logging.getLogger("weatherroute.weather")

HOURLY_VARIABLES = ["wind_speed_10m", "wind_gusts_10m", "rain", "showers", "snowfall", "temperature_2m",
                    "weather_code"]
FORECAST_DAYS = 16          # Open-Meteo forecast horizon (today + 15 days)
COORD_DECIMALS = 2
SOURCE = "open-meteo"


@dataclass
class PointForecast:
    latitude: float
    longitude: float
    times: list[datetime] = field(default_factory=list)       # UTC, hourly
    values: dict[str, list] = field(default_factory=dict)     # variable -> list aligned with times
    error: str | None = None

    def index_of(self, t: datetime) -> int | None:
        if not self.times:
            return None
        start = self.times[0]
        idx = (t - start).total_seconds() / 3600
        if idx < 0 or idx > len(self.times) - 1 or idx != int(idx):
            return None
        return int(idx)

    def value(self, var: str, i: int | None):
        if i is None:
            return None
        series = self.values.get(var)
        return None if series is None or i >= len(series) else series[i]


@dataclass
class WeatherSample:
    forecast_time: datetime | None
    wind_mph: float | None = None
    gust_mph: float | None = None
    rain_in_hr: float | None = None
    snow_in_hr: float | None = None
    temperature_f: float | None = None
    weather_code: int | None = None
    status: str = "ok"            # ok | partial | beyond_horizon | unavailable
    missing: list[str] = field(default_factory=list)


def horizon_end(now: datetime | None = None) -> datetime:
    """Last hour Open-Meteo can forecast: 23:00 UTC on today + 15 days."""
    now = now or datetime.now(timezone.utc)
    last_day = now.date() + timedelta(days=FORECAST_DAYS - 1)
    return datetime(last_day.year, last_day.month, last_day.day, 23, tzinfo=timezone.utc)


def floor_hour(t: datetime) -> datetime:
    return t.replace(minute=0, second=0, microsecond=0)


def ceil_hour(t: datetime) -> datetime:
    f = floor_hour(t)
    return f if f == t else f + timedelta(hours=1)


def _round_point(lat: float, lon: float) -> tuple[float, float]:
    return round(lat, COORD_DECIMALS), round(lon, COORD_DECIMALS)


# When the main forecast host refuses this connection, skip it for a while instead of paying for a refusal (which
# can itself take ~20 s) on every request. Kept in the shared cache so restarts and other workers know too.
_BLOCK_KEY = "om:primary-blocked"
# by error code suffix; anything else: 10 minutes. A daily limit resets at most 24 h later; asking again every few
# hours costs one slow refusal and finds out sooner when it has reset.
PRIMARY_BLOCK_SECONDS = {"_daily_limit": 6 * 60 * 60}
_FALLBACK_CODES = ("_unreachable", "_timeout", "_rate_limited", "_daily_limit")
# The relay may be a serverless site that was asleep: its first answer can take 30-40 s. Wait for it once rather
# than time out and start over.
RELAY_READ_TIMEOUT = 90.0
RELAY_PARAMS = ("latitude", "longitude", "hourly", "timezone", "start_date", "end_date", "past_days",
                "forecast_days", "wind_speed_unit", "precipitation_unit", "temperature_unit")


def forecast_json(params: dict, base_url: str | None = None):
    """GET an Open-Meteo forecast; if Open-Meteo refuses this connection or cannot be reached, through the relay."""
    base_url = base_url or settings.OPEN_METEO_BASE_URL
    fallback = settings.OPEN_METEO_FALLBACK_URL
    if not (fallback and cache.get(_BLOCK_KEY)):
        try:
            return get_json("Open-Meteo", base_url, params)
        except ExternalServiceError as exc:
            if not fallback or not exc.error_code.endswith(_FALLBACK_CODES):
                raise
            logger.warning("Open-Meteo refused or unreachable (%s); using the relay", exc.error_code)
            seconds = next((v for k, v in PRIMARY_BLOCK_SECONDS.items() if exc.error_code.endswith(k)), 600)
            cache.set(_BLOCK_KEY, exc.error_code, seconds)
    return get_json("Open-Meteo", fallback, {k: v for k, v in params.items() if k in RELAY_PARAMS},
                    read_timeout=RELAY_READ_TIMEOUT, headers={"X-Relay-Token": settings.WEATHER_RELAY_TOKEN})


def _cache_key(lat: float, lon: float, start: date, end: date) -> str:
    return f"om:{lat:.2f}:{lon:.2f}:{start.isoformat()}:{end.isoformat()}"


class OpenMeteoClient:
    def __init__(self, base_url: str | None = None, batch_size: int | None = None):
        self.base_url = base_url or settings.OPEN_METEO_BASE_URL
        self.batch_size = batch_size or settings.WEATHER_BATCH_SIZE
        self.requests_made = 0
        self.cache_hits = 0

    def fetch(self, points: list[tuple[float, float]], start: date, end: date) -> list[PointForecast]:
        """Fetch hourly forecasts for (lat, lon) points over [start, end] (UTC dates). One result per input point."""
        rounded = [_round_point(lat, lon) for lat, lon in points]
        unique = list(dict.fromkeys(rounded))
        results: dict[tuple[float, float], PointForecast] = {}
        to_fetch = []
        for p in unique:
            hit = cache.get(_cache_key(*p, start, end))
            if hit is not None:
                self.cache_hits += 1
                results[p] = self._deserialize(hit)
            else:
                to_fetch.append(p)

        for i in range(0, len(to_fetch), self.batch_size):
            batch = to_fetch[i:i + self.batch_size]
            try:
                fetched = self._request(batch, start, end)
            except ExternalServiceError as exc:
                logger.warning("weather batch failed size=%s err=%s", len(batch), exc.message)
                # Unreachable, timed out or rate-limited: every remaining batch would fail the same way after more
                # waiting. Mark them all and stop.
                network_down = exc.error_code.endswith(("_unreachable", "_timeout", "_rate_limited", "_daily_limit"))
                for p in (to_fetch[i:] if network_down else batch):
                    results[p] = PointForecast(p[0], p[1], error=exc.message)
                if network_down:
                    break
                continue
            for p, pf in zip(batch, fetched):
                results[p] = pf
                cache.set(_cache_key(*p, start, end), self._serialize(pf), settings.WEATHER_CACHE_SECONDS)
        return [results[p] for p in rounded]

    def _request(self, batch, start: date, end: date) -> list[PointForecast]:
        params = {
            "latitude": ",".join(f"{lat:.2f}" for lat, _ in batch),
            "longitude": ",".join(f"{lon:.2f}" for _, lon in batch),
            "hourly": ",".join(HOURLY_VARIABLES), "timezone": "GMT",
            "start_date": start.isoformat(), "end_date": end.isoformat(),
            "wind_speed_unit": "kmh", "precipitation_unit": "mm", "temperature_unit": "celsius",
        }
        if settings.OPEN_METEO_API_KEY:
            params["apikey"] = settings.OPEN_METEO_API_KEY
        self.requests_made += 1
        data = forecast_json(params, self.base_url)
        items = data if isinstance(data, list) else [data]
        if len(items) != len(batch):
            raise ExternalServiceError("Open-Meteo returned a different number of locations than requested.",
                                       code="open_meteo_bad_response")
        out = []
        for (lat, lon), item in zip(batch, items):
            hourly = item.get("hourly") or {}
            units = item.get("hourly_units") or {}
            self._check_units(units)
            times = [datetime.fromisoformat(t).replace(tzinfo=timezone.utc) for t in hourly.get("time", [])]
            out.append(PointForecast(lat, lon, times, {v: hourly.get(v) for v in HOURLY_VARIABLES}))
        return out

    @staticmethod
    def _check_units(units: dict):
        expected = {"wind_speed_10m": "km/h", "wind_gusts_10m": "km/h", "rain": "mm", "showers": "mm",
                    "snowfall": "cm", "temperature_2m": "°C"}
        for var, unit in expected.items():
            if var in units and units[var] != unit:
                raise ExternalServiceError(f"Open-Meteo returned {var} in '{units[var]}', expected '{unit}'.",
                                           code="open_meteo_unit_mismatch")

    @staticmethod
    def _serialize(pf: PointForecast) -> dict:
        return {"latitude": pf.latitude, "longitude": pf.longitude, "times": [t.isoformat() for t in pf.times],
                "values": pf.values, "error": pf.error}

    @staticmethod
    def _deserialize(d: dict) -> PointForecast:
        return PointForecast(d["latitude"], d["longitude"], [datetime.fromisoformat(t) for t in d["times"]],
                             d["values"], d.get("error"))


def _interp(pf: PointForecast, var: str, t: datetime):
    lo = floor_hour(t)
    i0 = pf.index_of(lo)
    v0 = pf.value(var, i0)
    if lo == t:
        return v0
    v1 = pf.value(var, pf.index_of(lo + timedelta(hours=1)))
    if v0 is None or v1 is None:
        return None
    frac = (t - lo).total_seconds() / 3600
    return v0 + (v1 - v0) * frac


def sample_at(pf: PointForecast, t: datetime, now: datetime | None = None) -> WeatherSample:
    """Weather valid at time t at this point, in US units."""
    if pf.error:
        return WeatherSample(None, status="unavailable", missing=["wind", "rain", "snow"])
    hour = ceil_hour(t)
    if t > horizon_end(now) or pf.index_of(hour) is None:
        return WeatherSample(None, status="beyond_horizon", missing=["wind", "rain", "snow"])
    i = pf.index_of(hour)
    wind_kmh = _interp(pf, "wind_speed_10m", t)
    gust_kmh = _interp(pf, "wind_gusts_10m", t)
    temp_c = _interp(pf, "temperature_2m", t)
    rain, showers, snow = pf.value("rain", i), pf.value("showers", i), pf.value("snowfall", i)
    rain_mm = None if rain is None else rain + (showers or 0.0)
    code = pf.value("weather_code", i)
    s = WeatherSample(
        forecast_time=hour,
        wind_mph=kmh_to_mph(wind_kmh), gust_mph=kmh_to_mph(gust_kmh), rain_in_hr=mm_to_inches(rain_mm),
        snow_in_hr=cm_to_inches(snow), temperature_f=celsius_to_fahrenheit(temp_c),
        weather_code=int(code) if code is not None else None,
    )
    s.missing = [name for name, v in (("wind", s.wind_mph), ("rain", s.rain_in_hr), ("snow", s.snow_in_hr))
                 if v is None]
    if len(s.missing) == 3:
        s.status = "unavailable"
    elif s.missing:
        s.status = "partial"
    return s


def hourly_series(pf: PointForecast, start: datetime, hours: int) -> list[dict]:
    """Hourly values at this point from `start` (floored) for `hours` hours; None where unavailable."""
    out = []
    t0 = floor_hour(start)
    for h in range(hours + 1):
        t = t0 + timedelta(hours=h)
        i = None if pf.error else pf.index_of(t)
        rain, showers = pf.value("rain", i), pf.value("showers", i)
        out.append({
            "t": t.isoformat(), "h": h,
            "wind_mph": _r(kmh_to_mph(pf.value("wind_speed_10m", i))),
            "gust_mph": _r(kmh_to_mph(pf.value("wind_gusts_10m", i))),
            "rain_in_hr": _r(mm_to_inches(None if rain is None else rain + (showers or 0.0)), 3),
            "snow_in_hr": _r(cm_to_inches(pf.value("snowfall", i)), 3),
            "temperature_f": _r(celsius_to_fahrenheit(pf.value("temperature_2m", i)), 1),
        })
    return out


def request_window(departure: datetime, trip_seconds: float, min_hours: int = 48,
                   now: datetime | None = None) -> tuple[date, date, int] | None:
    """UTC date window to request and the number of series hours, clipped to the forecast horizon."""
    hours = max(min_hours, math.ceil(trip_seconds / 3600) + 1)
    start = floor_hour(departure)
    end = min(start + timedelta(hours=hours), horizon_end(now))
    if start > end:
        return None
    return start.date(), end.date(), hours


def _r(v, digits=2):
    return None if v is None else round(v, digits)
