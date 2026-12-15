# WeatherRoute REST API

Base path `/api/`. JSON in and out. No authentication (add one before exposing publicly).
Errors always use one envelope:

```json
{ "error": { "code": "validation_error", "message": "Departure time is in the past…", "details": { "departure_at": ["…"] } } }
```

| Status | `code` | When |
|---|---|---|
| 400 | `validation_error` | Invalid input (first readable message in `message`) |
| 404 | `not_found` / `dataset_artefacts_missing` | Unknown trip / dataset reports not built |
| 422 | `route_not_found` | No drivable route between the points |
| 429 | `throttled` | Rate limit (`API_RATE_LIMIT`, default 600/hour per IP) |
| 502 | `upstream_error` | Mapbox / Open-Meteo returned an error |
| 503 | `weather_unavailable` / `service_unavailable` | Forecast unavailable for every checkpoint, timeouts |

## System

| Method | Path | Description |
|---|---|---|
| GET | `/api/health/` | `{"status":"ok","database":"ok"}` (503 if the DB is down) |
| GET | `/api/config/` | Data sources and whether each is demo, forecast horizon, Mapbox public token, thresholds, intervals |

## Accounts

Token authentication: send `Authorization: Token <key>`. Signed-in users only see and change their own
trips (list, detail, load sensitivity, analytics, and the AI agents' trip tools); anonymous API callers only
see trips created without a token.

| Method | Path | Description |
|---|---|---|
| POST | `/api/auth/register/` | `{name, email, password}` → 201 `{token, user}`. Password rules: 8+ characters, not common, not only numbers, not like your name or email |
| POST | `/api/auth/login/` | `{email, password}` → `{token, user}`; 401 `invalid_credentials` |
| POST | `/api/auth/logout/` | Revokes this device's token (204); other devices stay signed in. Each sign-in gets its own token |
| GET / PATCH | `/api/auth/me/` | The signed-in user; PATCH `{name}` renames |
| POST | `/api/auth/password/` | `{current_password, new_password}` → new `{token, user}`; other sessions are signed out |

Sign-up, sign-in and password changes are limited per IP (`AUTH_RATE_LIMIT`, default 20/minute).

## Places and weather

| Method | Path | Description |
|---|---|---|
| GET | `/api/geocode/?q=Chicago` | Autocomplete, ≥ 2 characters. `{"results":[{label,latitude,longitude,source}], "source":"mapbox"\|"open-meteo"\|"demo"}`. Worldwide: Mapbox with a token, otherwise Open-Meteo Geocoding; "City, Region" input is ranked by the region (e.g. `Paris, TX`) |
| GET | `/api/weather/point/?lat=41.88&lon=-87.63&load_lbs=40000&hours=48` | Live Open-Meteo forecast for one point: hourly wind, gusts, rain, snow, temperature and the risk level per hour for the given load |

## Risk

| Method | Path | Description |
|---|---|---|
| GET | `/api/risk/thresholds/` | The exact threshold table and boundary policy |
| POST | `/api/risk/evaluate/` | Rate one set of conditions |

```json
POST /api/risk/evaluate/
{ "wind_mph": 47, "rain_in_hr": 0.05, "snow_in_hr": 0, "load_lbs": 35000 }
→ { "overall": "NO TRAVEL", "wind": "SEVERE", "rain": "LOW", "snow": "LOW", "load": "NO TRAVEL",
    "governing_factors": ["load"], "explanation": "…", "advice": "…", "data_complete": true, … }
```

## Trips

| Method | Path | Description |
|---|---|---|
| POST | `/api/trips/analyze/` | Run a full analysis and save it (201) |
| GET | `/api/trips/?limit=20&offset=0&outcome=NO_SAFE_ROUTE` | Paginated list with recommended route and risk summary |
| GET | `/api/trips/{id}/` | Full trip: routes, checkpoints (with hourly series), risk, recommendation |
| DELETE | `/api/trips/{id}/` | Delete a trip and everything under it (204) |
| GET | `/api/trips/{id}/load-sensitivity/?loads=20000,30001` | Re-rate the stored weather of every route at other loads (default: 0–80,000 lb in 5,000 lb steps plus 30,001 / 40,001 and the trip load). Per route and load: status, worst level, NO TRAVEL / severe / high miles, average risk |

```json
POST /api/trips/analyze/
{
  "origin": { "label": "Chicago, IL", "latitude": 41.8781, "longitude": -87.6298 },
  "destination": { "label": "Denver, CO", "latitude": 39.7392, "longitude": -104.9903 },
  "departure_at": "2026-12-16T08:00:00-06:00",
  "load_lbs": 42000,
  "interval_miles": 25
}
```

Validation: departure from one hour ago up to the end of the 16-day forecast horizon; load
0–100,000 lb; interval 10, 25 or 50; origin ≠ destination.

Response highlights: `outcome` (`SAFE_ROUTE_FOUND` | `RECOMMENDED_WITH_CAVEATS` | `NO_SAFE_ROUTE`),
`routing_source` (`mapbox` | `demo`), `warnings[]`, `recommendation {headline, explanation, ranking[]}`, and
`routes[]` each with `status` (`SAFE` | `UNVERIFIED` | `UNSAFE`), miles per risk band, `average_risk`, `geometry`
and `checkpoints[]` (`distance_miles`, `eta`, `forecast_time`, wind/gust mph, rain/snow in/hr, °F,
`data_status`, `risk {overall, wind, rain, snow, load, explanation, advice}`, `hourly_series[]`).

## Analytics

| Method | Path | Description |
|---|---|---|
| GET | `/api/analytics/summary/` | Totals, outcomes, miles per risk band, checkpoint levels, recent trips |
| GET | `/api/analytics/dataset/` | Historical dataset insights, model evaluation, quality summary (404 until `build_dataset_reports` has run) |

## Deep learning

| Method | Path | Description |
|---|---|---|
| GET | `/api/dl/lab/?lat=&lon=&load_lbs=&refresh=` | Train the ten DL features on live Open-Meteo data (past 92 days + 16-day forecast) for one point. Cached per point, load and hour; `refresh=true` retrains. 503 if Open-Meteo is unavailable. |

Response: `wind_nowcast`, `gust`, `risk_outlook`, `hazard`, `saliency`, `anomaly`, `regimes`, `analogs`,
`precip_type`, and `models[]` (architecture, parameters, train/validation sizes, loss curves, metrics).
Features with nothing to learn return `status: "single_class"` and a note.

## AI agents

| Method | Path | Description |
|---|---|---|
| GET | `/api/ai/status/` | `configured` (whether a Claude or Groq key is set), `provider` (`anthropic` / `groq` / null), `model`, and the ten agents (`key`, `title`, `scope`, `tools`) |
| POST | `/api/ai/agents/<key>/run/` | Run an agent. Body: `messages[]` (`role`, `content`) or `message`; `trip_id` for trip agents; `latitude`, `longitude`, `load_lbs` for the DL analyst. Returns `text/event-stream`. |

Stream events (one JSON object per `data:` line): `text {text}`, `thinking`, `tool_call {id, name, input}`,
`tool_result {id, name, ok, summary, trip_id}`, `error {code, message}`, `done {model, usage}`.
Error codes include `ai_auth`, `ai_model`, `ai_billing`, `ai_rate_limited`, `ai_daily_limit`, `ai_too_large`,
`ai_overloaded`, `ai_unreachable` and `ai_api`.
Without a key the endpoint answers `503 ai_not_configured`.
