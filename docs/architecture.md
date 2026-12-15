# Architecture

```
React SPA (Vite)  ──/api──►  Django + DRF  ──►  PostgreSQL
  pages, map, charts           │
                               ├─ routing      Mapbox Directions/Geocoding  (DemoProvider without a token)
                               ├─ weather      Open-Meteo forecast client (batched, cached, horizon-aware)
                               ├─ risk_engine  pure threshold classifier
                               ├─ recommendations  lexicographic route ranking
                               ├─ trips        orchestration + persistence (analyze_trip)
                               ├─ analytics    aggregates + dataset artefacts
                               └─ data_pipeline  offline: CSV → audit, cleaning, insights, model evaluation
```

## Analysis flow (`trips.services.analyze_trip`)

1. Provider returns ≤ 3 `RouteOption`s (fewer are kept as fewer; a warning says so).
2. `routing.geometry.generate_checkpoints` samples each route at the chosen interval plus the
   destination, with cumulative distance, ETA (per-segment durations) and the road segment each
   checkpoint represents (midpoint rule, so segments sum to the route length).
3. One `OpenMeteoClient.fetch` call for all checkpoints of all routes: coordinates deduplicated at 0.01°,
   50 per request, cached per point and date window; failures mark only the affected points.
4. `sample_at` picks values at ETA (interpolated wind/temperature; `ceil(ETA)` for precipitation totals).
5. `risk_engine.assess` rates each checkpoint; `RouteRiskProfile` sums miles per band;
   `recommend` ranks routes and writes the explanation.
6. Everything is saved in one transaction (`Trip → Route → WeatherCheckpoint → RiskAssessment`,
   `RouteRecommendation`) with bulk inserts and indexes on the fields used for filtering.

## Models

| Model | Key fields |
|---|---|
| Trip | UUID, origin/destination, departure, load, interval, outcome, routing/weather source, warnings |
| Route | trip, index, geometry, distance, duration, miles per band, average/max risk, status, rank, is_recommended |
| WeatherCheckpoint | route, sequence, position, distance, ETA, forecast time, weather values, data status, hourly series |
| RiskAssessment | checkpoint (1:1), per-factor levels, overall level, governing factors, explanation, advice |
| RouteRecommendation | trip (1:1), outcome, recommended route, headline, explanation, ranking |

## Frontend

- `src/lib` — typed API client (timeouts, error envelope), risk styles, formatting.
- `src/components/map` — `RouteMap` on Mapbox GL or MapLibre (`engine.ts` picks by token), route,
  checkpoint and heat layers, truck position.
- `src/components/backdrop` — decorative canvas wind field (aria-hidden, honours reduced motion).
- `src/components/charts` — risk miles, departure window, hatch textures.
- Pages are lazy-loaded behind an error boundary each.

## Design decisions

- **No invented data.** Missing forecasts stay “no data”; demo routing is labelled everywhere; weather is always live.
- **Thresholds are code, not configuration**, with boundary rules documented and tested at every edge.
- **Gusts are informational**: the spec defines bands on wind speed, so bands use sustained 10 m wind.
- **The bundled dataset is single-point history** and is used only for audit, backtest and model evaluation.
