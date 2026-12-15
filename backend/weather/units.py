"""Unit conversions used throughout WeatherRoute.

Open-Meteo returns wind in km/h, rain in mm (accumulated over the preceding
hour, i.e. mm/hour for hourly data) and snowfall in cm (snow depth, not water
equivalent, accumulated over the preceding hour, i.e. cm/hour).

All conversions use exact definitional factors:
  1 mile = 1.609344 km   (international mile)
  1 inch = 25.4 mm = 2.54 cm
"""
from __future__ import annotations

KM_PER_MILE = 1.609344
MM_PER_INCH = 25.4
CM_PER_INCH = 2.54
METERS_PER_MILE = 1609.344


def _none_safe(func):
    def wrapper(value):
        if value is None:
            return None
        return func(float(value))

    wrapper.__name__ = func.__name__
    wrapper.__doc__ = func.__doc__
    return wrapper


@_none_safe
def kmh_to_mph(kmh: float) -> float:
    """Convert km/h to mph."""
    return kmh / KM_PER_MILE


@_none_safe
def mm_to_inches(mm: float) -> float:
    """Convert millimetres to inches (mm/hour -> in/hour for hourly totals)."""
    return mm / MM_PER_INCH


@_none_safe
def cm_to_inches(cm: float) -> float:
    """Convert centimetres to inches (cm/hour snowfall -> in/hour)."""
    return cm / CM_PER_INCH


@_none_safe
def celsius_to_fahrenheit(c: float) -> float:
    return c * 9.0 / 5.0 + 32.0


@_none_safe
def meters_to_miles(m: float) -> float:
    return m / METERS_PER_MILE


@_none_safe
def miles_to_meters(mi: float) -> float:
    return mi * METERS_PER_MILE
