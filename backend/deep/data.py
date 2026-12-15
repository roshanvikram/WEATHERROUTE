"""Live hourly weather for the deep-learning lab: the past 92 days and the next 16 days from Open-Meteo.

The past hours are Open-Meteo's best-estimate model data for those hours (its "past_days" series), not
station observations; the future hours are the live forecast. Nothing here is read from the bundled dataset.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone

import numpy as np
from django.conf import settings
from django.core.cache import cache

from core.exceptions import ExternalServiceError, ServiceUnavailable
from core.http import get_json

PAST_DAYS = 92
FORECAST_DAYS = 16
VARIABLES = ["temperature_2m", "relative_humidity_2m", "dew_point_2m", "pressure_msl", "cloud_cover",
             "wind_speed_10m", "wind_gusts_10m", "wind_direction_10m", "rain", "showers", "snowfall",
             "visibility", "weather_code"]
EXPECTED_UNITS = {"temperature_2m": "°C", "dew_point_2m": "°C", "wind_speed_10m": "km/h",
                  "wind_gusts_10m": "km/h", "rain": "mm", "showers": "mm", "snowfall": "cm", "visibility": "m",
                  "pressure_msl": "hPa"}


@dataclass
class LiveSeries:
    latitude: float
    longitude: float
    times: list[datetime]
    now_index: int                 # last hour at or before "now"
    fetched_at: datetime
    v: dict[str, np.ndarray]       # converted variables (mph, in/hr, °F, miles, %, hPa, degrees)

    @property
    def n(self) -> int:
        return len(self.times)


def fetch_live(lat: float, lon: float, *, now: datetime | None = None) -> LiveSeries:
    now = now or datetime.now(timezone.utc)
    lat, lon = round(lat, 2), round(lon, 2)
    key = f"dl:live:{lat:.2f}:{lon:.2f}:{now:%Y%m%d%H}"
    raw = cache.get(key)
    if raw is None:
        params = {"latitude": f"{lat:.2f}", "longitude": f"{lon:.2f}", "hourly": ",".join(VARIABLES),
                  "past_days": PAST_DAYS, "forecast_days": FORECAST_DAYS, "timezone": "GMT",
                  "wind_speed_unit": "kmh", "precipitation_unit": "mm", "temperature_unit": "celsius"}
        if settings.OPEN_METEO_API_KEY:
            params["apikey"] = settings.OPEN_METEO_API_KEY
        raw = get_json("Open-Meteo", settings.OPEN_METEO_BASE_URL, params)
        units = raw.get("hourly_units") or {}
        for var, unit in EXPECTED_UNITS.items():
            if var in units and units[var] != unit:
                raise ExternalServiceError(f"Open-Meteo returned {var} in '{units[var]}', expected '{unit}'.",
                                           code="open_meteo_unit_mismatch")
        cache.set(key, raw, settings.WEATHER_CACHE_SECONDS)
    return parse(raw, lat, lon, now)


def parse(raw: dict, lat: float, lon: float, now: datetime) -> LiveSeries:
    h = raw.get("hourly") or {}
    times = [datetime.fromisoformat(t).replace(tzinfo=timezone.utc) for t in h.get("time", [])]
    if len(times) < 24 * 30:
        raise ServiceUnavailable("Not enough live weather history was returned for this location.",
                                 code="weather_unavailable")

    def arr(name):
        vals = h.get(name) or [None] * len(times)
        a = np.array([np.nan if x is None else float(x) for x in vals])
        # fill short gaps by carrying the last value forward/back; long gaps stay NaN and are dropped later
        if np.isnan(a).any() and not np.isnan(a).all():
            idx = np.where(~np.isnan(a), np.arange(len(a)), 0)
            np.maximum.accumulate(idx, out=idx)
            a = a[idx]
            first = np.argmax(~np.isnan(a))
            a[:first] = a[first]
        return a

    kmh = 0.621371
    v = {
        "wind_mph": arr("wind_speed_10m") * kmh,
        "gust_mph": arr("wind_gusts_10m") * kmh,
        "wind_dir": arr("wind_direction_10m"),
        "temp_f": arr("temperature_2m") * 9 / 5 + 32,
        "dew_f": arr("dew_point_2m") * 9 / 5 + 32,
        "rh": arr("relative_humidity_2m"),
        "pressure": arr("pressure_msl"),
        "cloud": arr("cloud_cover"),
        "rain_in": (arr("rain") + arr("showers")) / 25.4,
        "snow_in": arr("snowfall") / 2.54,
        "vis_mi": arr("visibility") / 1609.344,
        "code": arr("weather_code"),
    }
    stamps = np.array([t.timestamp() for t in times])
    now_index = int(np.searchsorted(stamps, now.timestamp(), side="right") - 1)
    now_index = max(0, min(now_index, len(times) - 1))
    return LiveSeries(lat, lon, times, now_index, now, v)
