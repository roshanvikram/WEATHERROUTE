# WeatherRoute

Weather-aware truck routing. WeatherRoute compares up to three route alternatives against the
**forecast at the hour the truck reaches each checkpoint**, rates every stretch of road with fixed
wind / rain / snow / load thresholds, and recommends the safest route — or says plainly that no
safe route exists. On top of the rule engine it adds **10 deep-learning features** (neural
networks trained on demand on live Open-Meteo data for any place) and **10 Claude AI agents** that
plan, explain and re-check trips by calling the real analysis tools.

*Safety first, accuracy second, efficiency third.*

| | |
|---|---|
| Frontend | React 19 · TypeScript · Vite · Tailwind CSS 4 · Framer Motion · Recharts · Mapbox GL JS (MapLibre fallback) |
| Backend | Django 5 · Django REST Framework · PostgreSQL · NumPy |
| AI | Claude via the official Anthropic Python SDK (streaming tool use, server-side refusal fallback) |
| Deep learning | NumPy neural networks (MLP, deep ensemble, autoencoders, k-means), trained per request on live data |
| Data | Mapbox Directions + Geocoding · Open-Meteo forecast API (live, incl. the past 92 days) |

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
| | Trip History | Saved analyses: filter, reopen, delete |
| | Reports & Export | Printable brief, checkpoints CSV, full JSON |
| Deep Learning | Neural Wind Nowcast | 5-network deep ensemble, wind +1/3/6/12 h with a 95% band, skill vs persistence |
| | Gust Estimator | Network predicts gusts from the other variables; compared with forecast gusts |
| | Neural Risk Outlook | Softmax probability of each risk level 6 h ahead (accuracy vs persistence) |
| | Hazard Probability | P(MODERATE+ within 12 h) for the next 48 h; AUC and Brier vs climatology |
| | Anomaly Detector | Autoencoder flags forecast hours unlike the last 92 days |
| | Weather Regimes | 2-D autoencoder latent space + k-means regimes and a 7-day regime timeline |
| | Precip-Type Classifier | none / rain / snow from temperature, dew point, humidity, pressure |
| | Explainable AI | Gradient × input saliency of the hazard network, global and right now |
| | Analog Days | Past days most like each forecast day, and what happened then |
| | Model Lab | Every network: architecture, parameters, training curves, validation metrics |
| AI Agents | Dispatch Copilot | Chat agent with every tool: plan trips, forecasts, risk, DL lab |
| | NL Trip Planner | "Haul 38k lb Dallas → OKC tomorrow 6am" → geocode → full analysis |
| | Driver Briefing | Mile-by-mile pre-departure briefing for a trip |
| | Hazard Explainer | Why each stretch got its level, vs the threshold bands |
| | What-If Agent | Tests later departures and other loads, recommends the safest plan |
| | Driver Alert Drafter | Ready-to-send SMS and email |
| | Safety Policy Q&A | Answers from the official thresholds and the risk calculator |
| | Decision Memo | Formal dispatch decision record comparing routes |
| | Live Re-check | Re-fetches the live forecast for every checkpoint and reports changes |
| | Deep-Learning Analyst | Runs the DL lab for a place and explains it, with each model's skill |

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
cd backend && .venv/bin/python manage.py migrate && .venv/bin/python manage.py createcachetable
```

To turn on the AI agents, put an Anthropic API key (console.anthropic.com) or a Groq API key
(console.groq.com) in `backend/.env`:

```bash
echo "ANTHROPIC_API_KEY=sk-ant-your-key" >> backend/.env
```

```bash
echo "GROQ_API_KEY=gsk_your-key" >> backend/.env
```

With both keys set, Claude is used unless `AI_PROVIDER=groq`.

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

The backend suite (171 tests) covers the neural-network library (including a finite-difference
gradient check), every DL feature on synthetic series, the agent loop and SSE endpoint with a scripted
Claude client, every agent tool against real analyses, unit conversion, every risk threshold boundary, checkpoint
geometry, Open-Meteo batching / caching / horizon handling, recommendation ordering, the Mapbox
provider (mocked HTTP), worldwide place search, accounts and per-user trip privacy, the dataset pipeline and the
full API against PostgreSQL.

## Deploying to Vercel

The repo deploys to Vercel as one project: the React app is built from `frontend/` and served as static
files, and the Django API runs as one Python function (`api/index.py`, packages from the root
`requirements.txt`). `vercel.json` sends `/api/*` to the function and every other path to the app.

1. Add a Postgres database to the project (Vercel Marketplace → Neon); it sets `DATABASE_URL`.
2. Set `DJANGO_SECRET_KEY` (a long random string), `DJANGO_DEBUG=false` and an AI key
   (`GROQ_API_KEY` with `AI_PROVIDER=groq`, or `ANTHROPIC_API_KEY`) in the project's environment variables.
3. Create the tables once (and after every new migration), pointing at the database's unpooled URL:

```bash
cd backend && DATABASE_URL="<DATABASE_URL_UNPOOLED>" .venv/bin/python manage.py migrate && DATABASE_URL="<DATABASE_URL_UNPOOLED>" .venv/bin/python manage.py createcachetable
```

```bash
npx vercel deploy --prod
```

## Demo mode vs live data

| | With credentials | Without credentials |
|---|---|---|
| Routes | Mapbox Directions, up to 3 real alternatives (never padded) | **OSRM** (free, OpenStreetMap roads, no key): real road routes; missing alternatives are real-road routes through a point off to each side. Only if OSRM is unreachable: 3 synthetic corridors, labelled “Demo routes” everywhere |
| Place search | Mapbox Geocoding, worldwide | **Live, worldwide**: Open-Meteo Geocoding (GeoNames, no key). Only if that is unreachable: built-in list of ~70 US cities, labelled Demo |
| Trip length | Whatever Mapbox can route | Demo corridors refuse trips over 3,500 straight-line miles (no intercontinental “routes” across oceans) |
| Map | Mapbox GL JS (`MAPBOX_PUBLIC_TOKEN`) | MapLibre GL + OpenStreetMap tiles, labelled “Demo basemap” |
| Weather | **Always live** Open-Meteo forecast | **Always live** Open-Meteo forecast — weather is never simulated |
| Deep learning | Always live — trained on Open-Meteo's past 92 days for the chosen place | Same (needs no key) |
| AI agents | Claude (`ANTHROPIC_API_KEY`, model `ANTHROPIC_MODEL`, default `claude-opus-5-5`) or Groq (`GROQ_API_KEY`, model `GROQ_MODEL`, default `openai/gpt-oss-120b`) | **Off**: the agent pages explain how to connect a key; nothing is simulated |

Set `MAPBOX_ACCESS_TOKEN` (server, for Directions/Geocoding) and `MAPBOX_PUBLIC_TOKEN`
(a public `pk.` token for the browser map) in `backend/.env` to switch to live routing.
`FORCE_DEMO_ROUTING=true` keeps demo routing even when a token is set. `OSRM_BASE_URL` picks the OSRM server
(default: the public `https://router.project-osrm.org`, meant for light use; empty turns OSRM off).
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

## Deep learning: how and how honestly

`GET /api/dl/lab/?lat=&lon=&load_lbs=` fetches the past 92 days and next 16 days of hourly weather for the
point from Open-Meteo, trains every network from scratch (NumPy, mini-batch Adam, L2, early stopping with the
best weights restored; the last 14 days are held out), and scores the live forecast. A run takes 3–5 s and is
cached for the hour; the UI retrains every 15 minutes in Live mode.

- Past hours are Open-Meteo's best-estimate model data for those hours, **not station observations** — the
  pages say so.
- Each feature reports validation skill against a simple baseline (persistence, a fixed gust ratio,
  climatology, the majority class). Where a model does not beat it, the numbers show it.
- When a location has no variety to learn from (e.g. no hazardous hours in 92 days), the feature says
  "single class" instead of inventing probabilities.
- Risk levels always come from the rule engine. Neural outputs are context and never change a level or a
  recommendation.

## Accounts

The app pages (`/app/...`) need an account: **Create account** or **Sign in** at `/login` / `/signup`.
Accounts are email + password (Django's password hashing and validators), with an API token per user
stored in the browser. Each user sees only their own trips, history and analytics, and the AI agents can
only open the signed-in user's trips. Settings → Account renames you, changes the password (signing out
other devices) and signs out. If `npm run dev` ever fails with “Failed to resolve import” after a
`git pull`, the new `predev` check installs the missing packages automatically.

## AI agents (Claude or Groq)

Ten agents share one streaming tool-use loop (`backend/ai/agents.py`). The tools (`backend/ai/tools.py`)
run real code: geocoding, full trip analysis, live point forecasts, the risk engine, load sensitivity,
departure options, a live re-check of every checkpoint, and the DL lab. The system prompt makes the rules
binding: every figure must come from a tool result, rule-engine levels are quoted unchanged, and an UNSAFE
route is never recommended. Responses stream to the browser over Server-Sent Events
(`POST /api/ai/agents/<key>/run/`). Requests use `claude-opus-5-5` with the server-side refusal fallback
(`fallbacks: "default"`), prompt caching on the system prompt, and at most 10 tool rounds.

**Groq.** With `GROQ_API_KEY` (and `AI_PROVIDER=groq`, or no Claude key) the same agents, prompts and tools
run on Groq's OpenAI-compatible API (`openai/gpt-oss-120b` by default). Groq's free plan allows about
8,000 tokens per minute and 100 requests per day **per model**, and one agent run takes 2–5 requests. To fit,
the agents trim older tool results so each request stays under `GROQ_REQUEST_CHAR_BUDGET` (raise it on a paid plan), switch to `GROQ_FALLBACK_MODEL` when the
main model is rate-limited, and wait up to 60 s for a per-minute limit to reset before reporting it. When the
daily limit is used up, the agent says so plainly.

## The bundled dataset (no longer used by the app)

The app no longer reads the uploaded dataset: every page works from live data. The file is still kept
**read-only and unmodified**, and the offline audit below can still be rebuilt.

`data/raw/open-meteo-52.51N13.42E38m.csv` is the original upload, kept **read-only and unmodified**
(SHA-256 recorded in `docs/dataset_audit.md`). It is a multi-model Open-Meteo export for **one point
in Berlin**, so it cannot provide route weather. It is used only for:

- the data-quality audit (`docs/dataset_audit.md`, `data/processed/quality_report.json`),
- a risk-engine backtest and historical insights (`GET /api/analytics/dataset/`),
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
