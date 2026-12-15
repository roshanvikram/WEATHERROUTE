"""Worldwide place search with Open-Meteo's free geocoding API (GeoNames data, no key needed).

Used when no Mapbox token is configured. Open-Meteo matches on the place name only, so for input
like "Dallas, TX" or "Coimbatore, India" we search the name and rank results by the rest.
"""
from __future__ import annotations

import hashlib

from django.conf import settings
from django.core.cache import cache

from core.http import get_json

US_STATES = {
    "AL": "Alabama", "AK": "Alaska", "AZ": "Arizona", "AR": "Arkansas", "CA": "California", "CO": "Colorado",
    "CT": "Connecticut", "DE": "Delaware", "FL": "Florida", "GA": "Georgia", "HI": "Hawaii", "ID": "Idaho",
    "IL": "Illinois", "IN": "Indiana", "IA": "Iowa", "KS": "Kansas", "KY": "Kentucky", "LA": "Louisiana",
    "ME": "Maine", "MD": "Maryland", "MA": "Massachusetts", "MI": "Michigan", "MN": "Minnesota",
    "MS": "Mississippi", "MO": "Missouri", "MT": "Montana", "NE": "Nebraska", "NV": "Nevada",
    "NH": "New Hampshire", "NJ": "New Jersey", "NM": "New Mexico", "NY": "New York", "NC": "North Carolina",
    "ND": "North Dakota", "OH": "Ohio", "OK": "Oklahoma", "OR": "Oregon", "PA": "Pennsylvania",
    "RI": "Rhode Island", "SC": "South Carolina", "SD": "South Dakota", "TN": "Tennessee", "TX": "Texas",
    "UT": "Utah", "VT": "Vermont", "VA": "Virginia", "WA": "Washington", "WV": "West Virginia",
    "WI": "Wisconsin", "WY": "Wyoming", "DC": "District of Columbia",
}


def _label(r: dict) -> str:
    parts = [r.get("name")]
    if r.get("admin1") and r.get("admin1") != r.get("name"):
        parts.append(r["admin1"])
    if r.get("country"):
        parts.append(r["country"])
    return ", ".join(p for p in parts if p)


def search(query: str, limit: int = 6):
    from .providers import Place  # avoid an import cycle

    head, _, rest = query.partition(",")
    name = head.strip()
    if len(name) < 2:
        return []
    key = "om-geo:" + hashlib.sha1(f"{query.lower()}|{limit}".encode()).hexdigest()
    cached = cache.get(key)
    if cached is not None:
        return [Place(**p) for p in cached]
    data = get_json("Open-Meteo Geocoding", settings.OPEN_METEO_GEOCODING_URL,
                    {"name": name, "count": 20 if rest.strip() else limit, "language": "en", "format": "json"})
    results = data.get("results") or []

    # Exact name matches first, larger places first ("Kochi" -> Kochi, India before Kochi, Japan).
    exact = name.casefold()
    results = sorted(results, key=lambda r: (str(r.get("name", "")).casefold() != exact, -(r.get("population") or 0)))

    hints = [h.strip().lower() for h in rest.split(",") if h.strip()]
    if hints:
        def score(r):
            hay = " ".join(str(r.get(k) or "") for k in ("admin1", "admin2", "country", "country_code")).lower()
            s = 0
            for h in hints:
                full = US_STATES.get(h.upper(), "").lower() if r.get("country_code") == "US" else ""
                if h == str(r.get("country_code", "")).lower() or (full and full == str(r.get("admin1", "")).lower()):
                    s += 2
                elif h in hay:
                    s += 1
            return s
        ranked = sorted(results, key=lambda r: (-score(r), -(r.get("population") or 0)))
        best = [r for r in ranked if score(r) > 0]
        results = best or ranked  # nothing matched the hint: still show name matches

    places, seen = [], set()
    for r in results:
        if r.get("latitude") is None or r.get("longitude") is None:
            continue
        label = _label(r)
        if label in seen:  # GeoNames has near-duplicate entries; show each name once
            continue
        seen.add(label)
        places.append(Place(label, float(r["latitude"]), float(r["longitude"]), "open-meteo"))
        if len(places) == limit:
            break
    cache.set(key, [p.__dict__ for p in places], settings.GEOCODE_CACHE_SECONDS)
    return places
