# WeatherRoute

Weather-aware truck routing. WeatherRoute compares up to three route alternatives against the
**forecast at the hour the truck reaches each checkpoint**, rates every stretch of road with fixed
wind / rain / snow / load thresholds, and recommends the safest route — or says plainly that no
safe route exists.

*Safety first, accuracy second, efficiency third.*

| | |
|---|---|
| Frontend | React 19 · TypeScript · Vite · Tailwind CSS 4 · Framer Motion · Recharts · Mapbox GL JS (MapLibre fallback) |
| Backend | Django 5 · Django REST Framework · PostgreSQL · Pandas / NumPy |
| Data | Mapbox Directions + Geocoding · Open-Meteo forecast API · bundled Open-Meteo historical export |

## Features (sidebar)

| Group | Feature | What it does |
|---|---|---|
| Plan | Overview | Recent analyses and totals |
| | Plan a Route | Origin, destination, departure, load, checkpoint interval |
| | Route Analysis | Recommendation, route cards, map with checkpoints, ranking, checkpoint table, departure window |
| | Route Compare | Every metric side by side, risk and wind profiles along each route |
| | Departure Planner | Worst risk if the truck leaves 0–24 h later, per route, from stored hourly forecasts |
| Weather | Weather Intelligence | 0–48 h heatmap slider on the map with the truck's position |
| | Point Forecast | Live 48 h forecast and hourly risk for any place and load |
| | Hazard Alerts | Every MODERATE+ checkpoint with explanation and advice |
| | Checkpoint Explorer | Search, filter, sort and CSV-export all checkpoints |
| Safety | Load Advisor | Max load per route before NO TRAVEL / SEVERE, re-rated by the server's risk engine |
| | Risk Calculator | Live rating of any conditions |
| | Safety Thresholds | The exact rules, served by the API |
| Insights | Analytics | Usage across saved analyses |
| | Historical Insights | Backtest, model agreement and model evaluation from the bundled dataset |
| | Data Quality | Audit of the bundled file: sections, missing data by model, correlations |
| | Trip History | Saved analyses: filter, reopen, delete |
| | Reports & Export | Printable brief, checkpoints CSV, full JSON |

## Quick start (local development)

Requirements: Python 3.12, Node 20+ (22 recommended), PostgreSQL 14+.

```bash
createuser -s weatherroute 2>/dev/null; psql -c "ALTER USER weatherroute PASSWORD 'weatherroute'" postgres; createdb -O weatherroute weatherroute
```

```bash
cd backend && python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
```

```bash
cd backend && cp .env.example .env && sed -i 's/DJANGO_DEBUG=false/DJANGO_DEBUG=true/' .env
```

```bash
cd backend && .venv/bin/python manage.py migrate && .venv/bin/python manage.py createcachetable && .venv/bin/python manage.py build_dataset_reports
```

```bash
cd backend && .venv/bin/python manage.py runserver 8000
```

```bash
cd frontend && npm install && npm run dev
```

Open http://localhost:5173. The Vite dev server proxies `/api` to Django on port 8000.

### Tests

```bash
cd backend && .venv/bin/pytest -q
```

```bash
cd frontend && npx tsc -b && npm run build
```

The backend suite (132 tests) covers unit conversion, every risk threshold boundary, checkpoint
geometry, Open-Meteo batching / caching / horizon handling, recommendation ordering, the Mapbox
provider (mocked HTTP), the dataset pipeline and the full API against PostgreSQL.

## Demo mode vs live data

| | With credentials | Without credentials |
|---|---|---|
| Routes | Mapbox Directions, up to 3 real alternatives (never padded) | **Demo**: 3 synthetic corridors between the *real* origin and destination, labelled “Demo routes” everywhere |
| Place search | Mapbox Geocoding (US, CA, MX) | **Demo**: built-in gazetteer of ~70 US cities |
| Map | Mapbox GL JS (`MAPBOX_PUBLIC_TOKEN`) | MapLibre GL + OpenStreetMap tiles, labelled “Demo basemap” |
| Weather | **Always live** Open-Meteo forecast | **Always live** Open-Meteo forecast — weather is never simulated |

Set `MAPBOX_ACCESS_TOKEN` (server, for Directions/Geocoding) and `MAPBOX_PUBLIC_TOKEN`
(a public `pk.` token for the browser map) in `backend/.env` to switch to live routing.
`FORCE_DEMO_ROUTING=true` keeps demo routing even when a token is set.
`GET /api/config/` reports which mode is active; the UI shows it in the sidebar and on every analysis.

## Risk policy (exact thresholds)

| Factor | LOW | MODERATE | HIGH | SEVERE | NO TRAVEL |
|---|---|---|---|---|---|
| Sustained wind (mph) | < 25 | 25–34 | 35–44 | 45–54 | ≥ 55 |
| Rain (in/hr) | < 0.10 | 0.10–0.25 | 0.25–0.50 | 0.50–1.00 | > 1.00 |
| Snow (in/hr) | < 0.5 | 0.5–1.0 | 1.0–2.0 | 2.0–3.0 | > 3.0 |

Load rules: wind ≥ 55 mph → NO TRAVEL at any load; wind 45–54 mph with load > 30,000 lb → NO TRAVEL;
wind 35–44 mph with load > 40,000 lb → SEVERE. The most dangerous factor wins and every rating carries
a written explanation.

Boundary decisions (the spec's ranges share endpoints): values are rounded to 0.01 mph / 0.001 in/hr,
then a shared endpoint goes to the **more dangerous** band (e.g. rain exactly 0.25 → HIGH); exactly
1.00 in/hr rain and 3.0 in/hr snow are SEVERE because NO TRAVEL is “greater than”. Bands use sustained
10 m wind; gusts are shown next to every checkpoint but do not change the band.

**Recommendation order:** routes with any NO TRAVEL checkpoint are UNSAFE and never recommended.
Remaining routes are ranked by fewest severe miles → fewest high-risk miles → lowest distance-weighted
average risk → shortest drive time. If every route is UNSAFE the outcome is `NO_SAFE_ROUTE`.

## How weather is attached to a route

1. Checkpoints are placed at 0, every 10/25/50 miles and at the destination.
2. Each checkpoint's ETA comes from Mapbox per-segment durations (uniform speed in demo mode).
3. All checkpoint coordinates (deduplicated to 0.01°) are fetched from Open-Meteo in batches of 50 and cached.
4. Wind, gusts and temperature are interpolated between hours; rain, showers and snowfall are
   preceding-hour totals, so the hour stamped `ceil(ETA)` is used. km/h → mph, mm → in, cm → in.
5. Checkpoints beyond the 16-day forecast horizon are marked “beyond horizon”, never extrapolated.

## The bundled dataset

`data/raw/open-meteo-52.51N13.42E38m.csv` is the original upload, kept **read-only and unmodified**
(SHA-256 recorded in `docs/dataset_audit.md`). It is a multi-model Open-Meteo export for **one point
in Berlin**, so it cannot provide route weather. It is used only for:

- the data-quality audit (`docs/dataset_audit.md`, `data/processed/quality_report.json`),
- a risk-engine backtest and historical insights shown on the Analytics page,
- an honest model evaluation: a ridge regression does **not** meaningfully beat persistence and
  cannot be validated geographically, so no learned model is used for routing.

Historical observations are never presented as forecasts. Rebuild the artefacts with
`python manage.py build_dataset_reports`.

## Deployment

### Docker Compose (PostgreSQL + Django/gunicorn + nginx)

```bash
cp backend/.env.docker.example backend/.env.docker
```

```bash
docker compose up --build
```

Then open http://localhost:8080. nginx serves the built SPA and proxies `/api` to gunicorn, so no CORS
setup is needed. Migrations and the cache table are applied when the backend container starts.
Base images can be swapped (for a registry mirror) with build args `PYTHON_IMAGE`, `NODE_IMAGE` and `NGINX_IMAGE`.

### Platform (Render, Railway, Heroku-style)

- Backend: `backend/` with `Procfile` (release runs migrations and `createcachetable`; web runs gunicorn).
  Run `collectstatic` at build time. Set `DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS`, `DATABASE_URL`,
  `CORS_ALLOWED_ORIGINS` (the frontend origin), `DJANGO_CSRF_TRUSTED_ORIGINS` and optionally the Mapbox tokens.
  The dataset artefacts are read from `data/processed` (override with `DATASET_PROCESSED_DIR`).
- Frontend: static build of `frontend/` (`npm run build`, output `dist/`) with SPA fallback to
  `index.html`. Set `VITE_API_BASE_URL` to the API origin (e.g. `https://api.example.com`) when the
  API is on a different origin.
- Behind HTTPS set `DJANGO_SECURE_SSL_REDIRECT=true` and a non-zero `DJANGO_HSTS_SECONDS`. HSTS
  `includeSubDomains` / `preload` are left off by default because they depend on your domain.

All variables are listed with comments in `backend/.env.example`.

## Documentation

- [docs/api.md](docs/api.md) — REST API reference
- [docs/architecture.md](docs/architecture.md) — components, data flow and design decisions
- [docs/dataset_audit.md](docs/dataset_audit.md) — generated dataset audit

Weather information supports, and does not replace, the driver's judgement and official warnings.
