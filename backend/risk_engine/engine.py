"""WeatherRoute risk engine — pure, framework-free business logic.

Implements the assessment thresholds exactly. Boundary interpretation
(documented in docs/risk_engine.md and enforced by tests):

WIND (sustained 10 m wind, mph) — bands are written as whole-mph ranges, so
each band runs up to (but not including) the next band's lower bound:
    w < 25            LOW
    25 <= w < 35      MODERATE   ("25–34")
    35 <= w < 45      HIGH       ("35–44")
    45 <= w < 55      SEVERE     ("45–54")
    w >= 55           NO TRAVEL  ("55 or above")

RAIN (in/hr) — the written ranges share endpoints (0.25, 0.50). Following
SAFETY FIRST, a shared endpoint belongs to the more dangerous band. The top
band is explicitly "Above 1.00", so exactly 1.00 is SEVERE:
    r < 0.10            LOW
    0.10 <= r < 0.25    MODERATE
    0.25 <= r < 0.50    HIGH
    0.50 <= r <= 1.00   SEVERE
    r > 1.00            NO TRAVEL

SNOW (in/hr) — same convention:
    s < 0.5             LOW
    0.5 <= s < 1.0      MODERATE
    1.0 <= s < 2.0      HIGH
    2.0 <= s <= 3.0     SEVERE
    s > 3.0             NO TRAVEL

TRUCK LOAD RULES (load in lb, strictly greater-than as written):
    wind >= 55                     -> NO TRAVEL for any load
    45 <= wind < 55 and load > 30,000 -> NO TRAVEL
    35 <= wind < 45 and load > 40,000 -> SEVERE

The checkpoint classification is the most dangerous applicable level.
Values are rounded (wind to 0.01 mph, precipitation to 0.001 in/hr) before
classification so that the number shown to the driver is the number that was
classified, and floating-point artefacts (e.g. 34.9999999) cannot flip a band.
"""
from __future__ import annotations

from dataclasses import dataclass, field, asdict
from enum import IntEnum
from typing import Optional


class RiskLevel(IntEnum):
    LOW = 1
    MODERATE = 2
    HIGH = 3
    SEVERE = 4
    NO_TRAVEL = 5

    @property
    def label(self) -> str:
        return "NO TRAVEL" if self is RiskLevel.NO_TRAVEL else self.name

    @classmethod
    def from_value(cls, value):
        if value is None:
            return None
        if isinstance(value, RiskLevel):
            return value
        if isinstance(value, int):
            return cls(value)
        return cls[str(value).upper().replace(" ", "_")]


WIND_PRECISION = 2
PRECIP_PRECISION = 3

# (lower_bound_inclusive, level) evaluated from most to least severe.
WIND_BANDS = [(55.0, RiskLevel.NO_TRAVEL), (45.0, RiskLevel.SEVERE), (35.0, RiskLevel.HIGH), (25.0, RiskLevel.MODERATE)]

LOAD_NO_TRAVEL_THRESHOLD_LB = 30_000
LOAD_SEVERE_THRESHOLD_LB = 40_000

DRIVER_ADVICE = {
    RiskLevel.LOW: "Normal driving conditions.",
    RiskLevel.MODERATE: "Drive with caution: reduce speed and increase following distance.",
    RiskLevel.HIGH: "Hazardous: slow down significantly, avoid lane changes, consider delaying.",
    RiskLevel.SEVERE: "Dangerous: travel only if essential; plan a safe stop or delay departure.",
    RiskLevel.NO_TRAVEL: "Do not travel through this area at this time.",
}

THRESHOLD_TABLE = {
    "wind_mph": [
        {"level": "LOW", "rule": "below 25 mph"},
        {"level": "MODERATE", "rule": "25 to under 35 mph (25–34)"},
        {"level": "HIGH", "rule": "35 to under 45 mph (35–44)"},
        {"level": "SEVERE", "rule": "45 to under 55 mph (45–54)"},
        {"level": "NO TRAVEL", "rule": "55 mph or above"},
    ],
    "rain_in_hr": [
        {"level": "LOW", "rule": "below 0.10 in/hr"},
        {"level": "MODERATE", "rule": "0.10 to under 0.25 in/hr"},
        {"level": "HIGH", "rule": "0.25 to under 0.50 in/hr"},
        {"level": "SEVERE", "rule": "0.50 to 1.00 in/hr"},
        {"level": "NO TRAVEL", "rule": "above 1.00 in/hr"},
    ],
    "snow_in_hr": [
        {"level": "LOW", "rule": "below 0.5 in/hr"},
        {"level": "MODERATE", "rule": "0.5 to under 1.0 in/hr"},
        {"level": "HIGH", "rule": "1.0 to under 2.0 in/hr"},
        {"level": "SEVERE", "rule": "2.0 to 3.0 in/hr"},
        {"level": "NO TRAVEL", "rule": "above 3.0 in/hr"},
    ],
    "load_rules": [
        {"level": "NO TRAVEL", "rule": "wind 55 mph or above, any load"},
        {"level": "NO TRAVEL", "rule": "wind 45–54 mph and load above 30,000 lb"},
        {"level": "SEVERE", "rule": "wind 35–44 mph and load above 40,000 lb"},
    ],
    "boundary_policy": (
        "Where written ranges share an endpoint (rain 0.25/0.50, snow 1.0/2.0), the endpoint is "
        "assigned to the more dangerous band (safety first). 'Above 1.00' rain and 'above 3.0' "
        "snow are strict, so exactly 1.00 in/hr rain and 3.0 in/hr snow are SEVERE."
    ),
}


def _round(value: Optional[float], digits: int) -> Optional[float]:
    return None if value is None else round(float(value), digits)


def classify_wind(wind_mph: Optional[float]) -> Optional[RiskLevel]:
    w = _round(wind_mph, WIND_PRECISION)
    if w is None:
        return None
    if w < 0:
        raise ValueError("wind speed cannot be negative")
    for lower, level in WIND_BANDS:
        if w >= lower:
            return level
    return RiskLevel.LOW


def classify_rain(rain_in_hr: Optional[float]) -> Optional[RiskLevel]:
    r = _round(rain_in_hr, PRECIP_PRECISION)
    if r is None:
        return None
    if r < 0:
        raise ValueError("rain intensity cannot be negative")
    if r > 1.00:
        return RiskLevel.NO_TRAVEL
    if r >= 0.50:
        return RiskLevel.SEVERE
    if r >= 0.25:
        return RiskLevel.HIGH
    if r >= 0.10:
        return RiskLevel.MODERATE
    return RiskLevel.LOW


def classify_snow(snow_in_hr: Optional[float]) -> Optional[RiskLevel]:
    s = _round(snow_in_hr, PRECIP_PRECISION)
    if s is None:
        return None
    if s < 0:
        raise ValueError("snowfall intensity cannot be negative")
    if s > 3.0:
        return RiskLevel.NO_TRAVEL
    if s >= 2.0:
        return RiskLevel.SEVERE
    if s >= 1.0:
        return RiskLevel.HIGH
    if s >= 0.5:
        return RiskLevel.MODERATE
    return RiskLevel.LOW


def classify_load(wind_mph: Optional[float], load_lbs: float) -> tuple[Optional[RiskLevel], Optional[str]]:
    """Apply the truck load rules. Returns (level, reason) or (None, None) if no rule applies."""
    w = _round(wind_mph, WIND_PRECISION)
    if w is None:
        return None, None
    if load_lbs < 0:
        raise ValueError("load weight cannot be negative")
    if w >= 55:
        return RiskLevel.NO_TRAVEL, f"Wind of {w:.1f} mph is 55 mph or above: no travel for any load."
    if 45 <= w < 55 and load_lbs > LOAD_NO_TRAVEL_THRESHOLD_LB:
        return RiskLevel.NO_TRAVEL, (
            f"Wind of {w:.1f} mph (45–54 mph) with a {load_lbs:,.0f} lb load (over 30,000 lb): no travel."
        )
    if 35 <= w < 45 and load_lbs > LOAD_SEVERE_THRESHOLD_LB:
        return RiskLevel.SEVERE, (
            f"Wind of {w:.1f} mph (35–44 mph) with a {load_lbs:,.0f} lb load (over 40,000 lb): raised to SEVERE."
        )
    return None, None


@dataclass
class RiskResult:
    overall: Optional[RiskLevel]
    wind: Optional[RiskLevel]
    rain: Optional[RiskLevel]
    snow: Optional[RiskLevel]
    load: Optional[RiskLevel]
    governing_factors: list[str] = field(default_factory=list)
    explanation: str = ""
    advice: str = ""
    data_complete: bool = True
    missing_factors: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        d = asdict(self)
        for key in ("overall", "wind", "rain", "snow", "load"):
            lvl = getattr(self, key)
            d[key] = lvl.label if lvl is not None else None
        d["overall_score"] = int(self.overall) if self.overall is not None else None
        return d


def assess(wind_mph: Optional[float], rain_in_hr: Optional[float], snow_in_hr: Optional[float],
           load_lbs: float) -> RiskResult:
    """Classify a single point-in-time weather observation for a truck of the given load."""
    wind_l = classify_wind(wind_mph)
    rain_l = classify_rain(rain_in_hr)
    snow_l = classify_snow(snow_in_hr)
    load_l, load_reason = classify_load(wind_mph, load_lbs)

    factors = {"wind": wind_l, "rain": rain_l, "snow": snow_l, "load": load_l}
    missing = [name for name, val in (("wind", wind_mph), ("rain", rain_in_hr), ("snow", snow_in_hr)) if val is None]
    known = {k: v for k, v in factors.items() if v is not None}

    if not known:
        return RiskResult(None, None, None, None, None, [], "No forecast data is available for this point and time, "
                          "so its risk cannot be assessed.", "Check conditions locally before driving this section.",
                          False, missing)

    overall = max(known.values())
    governing = [k for k, v in known.items() if v == overall]

    parts = []
    if wind_l is not None:
        parts.append(f"Wind {_round(wind_mph, 1):.1f} mph → {wind_l.label}")
    if rain_l is not None:
        parts.append(f"rain {_round(rain_in_hr, 2):.2f} in/hr → {rain_l.label}")
    if snow_l is not None:
        parts.append(f"snow {_round(snow_in_hr, 2):.2f} in/hr → {snow_l.label}")
    explanation = "; ".join(parts) + "."
    if explanation:
        explanation = explanation[0].upper() + explanation[1:]
    if load_reason:
        explanation += f" Load rule: {load_reason}"
    pretty = {"wind": "wind", "rain": "rain", "snow": "snowfall", "load": "truck load + wind"}
    if overall == RiskLevel.LOW:
        explanation += " Overall LOW: no factor reaches a hazardous band."
    else:
        explanation += f" Overall {overall.label}, driven by {', '.join(pretty[g] for g in governing)}."
    if missing:
        explanation += f" Missing forecast data for: {', '.join(missing)} — assessment is incomplete."

    return RiskResult(overall, wind_l, rain_l, snow_l, load_l, governing, explanation, DRIVER_ADVICE[overall],
                      not missing, missing)
