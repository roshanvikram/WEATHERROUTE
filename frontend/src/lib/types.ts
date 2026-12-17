export type RiskLabel = 'LOW' | 'MODERATE' | 'HIGH' | 'SEVERE' | 'NO TRAVEL'
export type RouteStatus = 'SAFE' | 'UNVERIFIED' | 'UNSAFE'
export type Outcome = 'SAFE_ROUTE_FOUND' | 'RECOMMENDED_WITH_CAVEATS' | 'NO_SAFE_ROUTE'
export type DataStatus = 'ok' | 'partial' | 'beyond_horizon' | 'unavailable'

export interface Place { label: string; latitude: number; longitude: number; source?: string }

export interface RiskAssessment {
  overall: RiskLabel | null
  overall_level: number | null
  wind: RiskLabel | null
  rain: RiskLabel | null
  snow: RiskLabel | null
  load: RiskLabel | null
  governing_factors: string[]
  explanation: string
  advice: string
  data_complete: boolean
}

export interface SeriesPoint {
  t: string; h: number
  wind_mph: number | null; gust_mph: number | null; rain_in_hr: number | null; snow_in_hr: number | null
  temperature_f: number | null; level: number | null
}

export interface Checkpoint {
  id: number; sequence: number; latitude: number; longitude: number
  distance_miles: number; segment_start_miles: number; segment_end_miles: number; segment_miles: number
  eta: string; forecast_time: string | null
  wind_mph: number | null; gust_mph: number | null; rain_in_hr: number | null; snow_in_hr: number | null
  temperature_f: number | null; weather_code: number | null
  data_status: DataStatus; source: string
  risk: RiskAssessment
  hourly_series: SeriesPoint[]
}

export interface Route {
  id: number; index: number; name: string; summary: string
  distance_miles: number; duration_seconds: number; eta: string
  geometry: [number, number][]; source: string
  status: RouteStatus; rank: number; is_recommended: boolean
  low_miles: number; moderate_miles: number; high_miles: number; severe_miles: number
  no_travel_miles: number; unknown_miles: number
  average_risk: number | null; max_risk: number | null; max_risk_label: RiskLabel | null
  checkpoints: Checkpoint[]
}

export interface RankingEntry {
  key: string; rank: number; name: string; status: RouteStatus; route_id: number
  severe_miles: number; high_miles: number; no_travel_miles: number; unknown_miles: number
  average_risk: number | null; duration_seconds: number; distance_miles: number; decided_by: string | null
}

export interface Trip {
  id: string
  origin_label: string; origin_lat: number; origin_lon: number
  destination_label: string; destination_lat: number; destination_lon: number
  departure_at: string; load_lbs: number; interval_miles: number
  routing_source: 'mapbox' | 'osrm' | 'demo'; weather_source: string
  outcome: Outcome; warnings: string[]; created_at: string
  recommendation: { outcome: Outcome; recommended_route: number | null; headline: string; explanation: string;
    ranking: RankingEntry[]; created_at: string }
  routes: Route[]
}

export interface TripListItem {
  id: string; origin_label: string; destination_label: string; departure_at: string; load_lbs: number
  interval_miles: number; routing_source: string; weather_source: string; outcome: Outcome; created_at: string
  route_count: number
  recommended_route: { id: number; name: string; distance_miles: number; duration_seconds: number; eta: string; status: RouteStatus } | null
  risk_summary: { route_name: string; severe_miles: number; high_miles: number; no_travel_miles: number;
    average_risk: number | null; max_risk: RiskLabel | null; status: RouteStatus } | null
}

export interface Paginated<T> { count: number; next: string | null; previous: string | null; results: T[] }

export interface AppConfig {
  routing: { source: string; provider: string; is_demo: boolean }
  geocoding: { source: string; is_demo: boolean }
  weather: { source: string; provider: string; is_demo: boolean; forecast_days: number; horizon_end: string }
  map: { mapbox_public_token: string }
  risk_thresholds: Record<string, { level: string; rule: string }[] | string>
  checkpoint_intervals: number[]
}

export interface AnalyticsSummary {
  totals: { trips: number; routes_analyzed: number; recommended_routes: number; no_safe_route_trips: number
    demo_trips: number; miles_analyzed: number; severe_miles_all_routes: number; high_miles_all_routes: number
    severe_miles_recommended: number; high_miles_recommended: number; average_risk_recommended: number | null }
  outcomes: Record<string, number>
  risk_miles: Record<string, number>
  checkpoint_levels: Record<string, number>
  recent_trips: { id: string; label: string; created_at: string; outcome: Outcome; routing_source: string
    routes: { name: string; rank: number; distance_miles: number; duration_hours: number; severe_miles: number
      high_miles: number; is_recommended: boolean; status: RouteStatus }[] }[]
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DatasetInsights = any

export interface PointSeriesPoint extends SeriesPoint { governing_factors: string[] }
export interface PointForecast {
  latitude: number; longitude: number; load_lbs: number; source: string; issued_at: string; start: string; hours: number
  series: PointSeriesPoint[]
  worst: { t: string; h: number; level: number; governing_factors: string[] } | null
}
export interface LoadRow { load_lbs: number; status: RouteStatus; max_risk: number | null; no_travel_miles: number; severe_miles: number; high_miles: number; average_risk: number | null }
export interface LoadSensitivity { trip_id: string; trip_load_lbs: number; loads: number[]; routes: { route_id: number; index: number; name: string; rows: LoadRow[] }[] }

// ---------------- deep-learning lab (trained live per location)
export interface DlModel {
  key: string; title: string; architecture: string; head: string; params: number; task: string
  train_samples: number; val_samples: number; epochs: number; best_epoch: number; seconds: number
  train_loss: number[]; val_loss: number[]; metrics: Record<string, number | null>
}
export interface DlNowcastRow {
  h: number; t: string | null; neural_mph: number; low_mph: number; high_mph: number; spread_mph: number
  forecast_mph: number | null; level: number | null; label: RiskLabel | null; val_mae: number; persistence_mae: number; skill_pct: number | null
}
export type DlStatus = 'ok' | 'single_class' | 'unavailable'
export interface DlLab {
  latitude: number; longitude: number; load_lbs: number; fetched_at: string; now: string
  history_hours: number; forecast_hours: number; validation_days: number; source: string; data_note: string
  runtime_seconds: number; cached: boolean
  wind_nowcast: { now_wind_mph: number; now: string; horizons: DlNowcastRow[]; recent: { t: string; wind_mph: number }[] }
  gust: { val_mae: number; baseline_mae: number; gust_ratio: number; skill_pct: number | null; max_disagreement_mph: number | null
    series: { t: string; neural_gust_mph: number; forecast_gust_mph: number; wind_mph: number }[] }
  risk_outlook: { status: DlStatus; horizon_h: number; classes: RiskLabel[]; note?: string; accuracy?: number; persistence_accuracy?: number
    probabilities: { label: RiskLabel; p: number }[]; most_likely?: RiskLabel; rule_level_at_target?: RiskLabel | null; target_time?: string | null }
  hazard: { status: DlStatus; threshold: RiskLabel; window_h: number; base_rate: number; note?: string; p_now?: number
    brier?: number; climatology_brier?: number; auc?: number | null; series?: { t: string; p: number; rule_level: number }[] }
  saliency: { status: DlStatus; note?: string; method?: string; ranking?: { feature: string; importance: number; now_contribution: number }[] }
  anomaly: { threshold: number; history_p50: number; flagged_count: number; series: { t: string; score: number; anomalous: boolean }[]
    flagged: { t: string; score: number; drivers: string[]; wind_mph: number; temp_f: number; rain_in: number; snow_in: number }[] }
  regimes: { k: number; regimes: { id: number; name: string; share: number; wind_mph: number; gust_mph: number; temp_f: number
    rain_hours_pct: number; snow_hours_pct: number; cloud_pct: number }[]
    points: { x: number; y: number; c: number; kind: 'past' | 'forecast'; t?: string }[]; timeline: { t: string; regime: number; name: string }[] }
  analogs: { days: { date: string; forecast: DlDayStats; matches: { date: string; similarity: number; observed: DlDayStats }[] }[] }
  precip_type: { status: DlStatus; note?: string; history_counts: Record<string, number>; accuracy?: number; majority_accuracy?: number
    agreement_with_forecast?: number; series: { t: string; forecast: string; neural?: string; probs?: Record<string, number> }[] }
  models: DlModel[]
}
export interface DlDayStats { max_wind_mph: number; max_gust_mph: number; rain_in: number; snow_in: number; max_level: RiskLabel }

// ---------------- Claude agents
export type AgentScope = 'chat' | 'trip' | 'point' | 'text'
export interface AgentInfo { key: string; title: string; summary: string; scope: AgentScope; starter: string; tools: string[] }
export interface AiStatus { configured: boolean; model: string; provider?: 'anthropic' | 'groq' | null; agents: AgentInfo[] }
export type AgentEvent =
  | { type: 'text'; text: string }
  | { type: 'thinking' }
  | { type: 'tool_call'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; id: string; name: string; ok: boolean; summary: string; trip_id?: string | null }
  | { type: 'error'; code?: string; message: string }
  | { type: 'done'; model: string; usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens: number } }

export interface AuthUser { id: number; name: string; email: string; date_joined: string }
export interface AuthSession { token: string; user: AuthUser }
