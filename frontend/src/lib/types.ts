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
  routing_source: 'mapbox' | 'demo'; weather_source: string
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
