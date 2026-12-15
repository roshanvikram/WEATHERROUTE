import type { AnalyticsSummary, AppConfig, DatasetInsights, LoadSensitivity, Paginated, Place, PointForecast, Trip, TripListItem } from './types'

const BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')
const TIMEOUT_MS = 90_000

export class ApiError extends Error {
  code: string
  status: number
  details?: unknown
  constructor(message: string, code: string, status: number, details?: unknown) {
    super(message)
    this.code = code
    this.status = status
    this.details = details
  }
}

async function request<T>(path: string, init: RequestInit = {}, timeoutMs = TIMEOUT_MS): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  if (init.signal) init.signal.addEventListener('abort', () => controller.abort())
  let res: Response
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(init.headers ?? {}) },
    })
  } catch (e) {
    if (init.signal?.aborted) throw e
    if ((e as Error).name === 'AbortError')
      throw new ApiError('The server took too long to respond. Please try again.', 'timeout', 0)
    throw new ApiError('Cannot reach the WeatherRoute server. Check your connection and try again.', 'network', 0)
  } finally {
    clearTimeout(timer)
  }
  if (res.status === 204) return undefined as T
  let body: unknown = null
  try { body = await res.json() } catch { /* non-JSON */ }
  if (!res.ok) {
    const err = (body as { error?: { code: string; message: string; details?: unknown } } | null)?.error
    throw new ApiError(err?.message ?? `Request failed (${res.status}).`, err?.code ?? 'http_error', res.status, err?.details)
  }
  return body as T
}

export interface AnalyzePayload {
  origin: Place; destination: Place; departure_at: string; load_lbs: number; interval_miles: number
}

export const api = {
  config: () => request<AppConfig>('/api/config/'),
  geocode: (q: string, signal?: AbortSignal) =>
    request<{ source: string; is_demo: boolean; results: Place[] }>(`/api/geocode/?q=${encodeURIComponent(q)}`, { signal }),
  analyze: (payload: AnalyzePayload) =>
    request<Trip>('/api/trips/analyze/', { method: 'POST', body: JSON.stringify(payload) }),
  trip: (id: string) => request<Trip>(`/api/trips/${id}/`),
  trips: (limit = 50, offset = 0, outcome?: string) =>
    request<Paginated<TripListItem>>(`/api/trips/?limit=${limit}&offset=${offset}${outcome ? `&outcome=${outcome}` : ''}`),
  deleteTrip: (id: string) => request<void>(`/api/trips/${id}/`, { method: 'DELETE' }),
  pointForecast: (lat: number, lon: number, loadLbs: number, hours = 48) =>
    request<PointForecast>(`/api/weather/point/?lat=${lat}&lon=${lon}&load_lbs=${loadLbs}&hours=${hours}`),
  loadSensitivity: (id: string, loads?: number[]) =>
    request<LoadSensitivity>(`/api/trips/${id}/load-sensitivity/${loads ? `?loads=${loads.join(',')}` : ''}`),
  analytics: () => request<AnalyticsSummary>('/api/analytics/summary/'),
  dataset: () => request<DatasetInsights>('/api/analytics/dataset/'),
  evaluateRisk: (body: { wind_mph: number | null; rain_in_hr: number | null; snow_in_hr: number | null; load_lbs: number }) =>
    request<{ overall: string | null; explanation: string; advice: string; wind: string | null; rain: string | null
      snow: string | null; load: string | null }>('/api/risk/evaluate/', { method: 'POST', body: JSON.stringify(body) }),
}
