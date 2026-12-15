import { auth } from '../hooks/auth'
import type { AgentEvent, AuthSession, AuthUser, AiStatus, AnalyticsSummary, AppConfig, DlLab, LoadSensitivity, Paginated, Place, PointForecast, Trip, TripListItem } from './types'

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

function authHeader(): Record<string, string> {
  const t = auth.token()
  return t ? { Authorization: `Token ${t}` } : {}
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
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...authHeader(), ...(init.headers ?? {}) },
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
  if (res.status === 401 && auth.token() && !path.startsWith('/api/auth/login') && !path.startsWith('/api/auth/register')) {
    auth.set(null) // token revoked or expired: RequireAuth sends the user to the sign-in page
  }
  if (!res.ok) {
    const err = (body as { error?: { code: string; message: string; details?: unknown } } | null)?.error
    throw new ApiError(err?.message ?? `Request failed (${res.status}).`, err?.code ?? 'http_error', res.status, err?.details)
  }
  return body as T
}

export interface AnalyzePayload {
  origin: Place; destination: Place; departure_at: string; load_lbs: number; interval_miles: number
}

/** Run a Claude agent; the server answers with Server-Sent Events (one JSON event per `data:` line). */
async function runAgent(key: string, body: Record<string, unknown>, onEvent: (e: AgentEvent) => void, signal?: AbortSignal) {
  let res: Response
  try {
    res = await fetch(`${BASE}/api/ai/agents/${key}/run/`, {
      method: 'POST', body: JSON.stringify(body), signal,
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', ...authHeader() },
    })
  } catch (e) {
    if (signal?.aborted) return
    throw new ApiError('Cannot reach the WeatherRoute server. Check your connection and try again.', 'network', 0)
  }
  if (!res.ok || !res.body) {
    let err: { code?: string; message?: string } | undefined
    try { err = (await res.json()).error } catch { /* non-JSON */ }
    throw new ApiError(err?.message ?? `Request failed (${res.status}).`, err?.code ?? 'http_error', res.status)
  }
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buf += dec.decode(value, { stream: true })
      let i
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, i).trim()
        buf = buf.slice(i + 2)
        if (chunk.startsWith('data:')) {
          try { onEvent(JSON.parse(chunk.slice(5).trim()) as AgentEvent) } catch { /* ignore a malformed line */ }
        }
      }
    }
  } catch (e) {
    if (signal?.aborted) return
    throw new ApiError('The connection to the agent was interrupted.', 'stream_interrupted', 0)
  }
}

export const api = {
  register: (name: string, email: string, password: string) =>
    request<AuthSession>('/api/auth/register/', { method: 'POST', body: JSON.stringify({ name, email, password }) }),
  login: (email: string, password: string) =>
    request<AuthSession>('/api/auth/login/', { method: 'POST', body: JSON.stringify({ email, password }) }),
  logout: () => request<void>('/api/auth/logout/', { method: 'POST' }),
  me: () => request<{ user: AuthUser }>('/api/auth/me/'),
  updateMe: (name: string) => request<{ user: AuthUser }>('/api/auth/me/', { method: 'PATCH', body: JSON.stringify({ name }) }),
  changePassword: (current_password: string, new_password: string) =>
    request<AuthSession>('/api/auth/password/', { method: 'POST', body: JSON.stringify({ current_password, new_password }) }),
  dlLab: (lat: number, lon: number, load: number, refresh = false, signal?: AbortSignal) =>
    request<DlLab>(`/api/dl/lab/?lat=${lat}&lon=${lon}&load_lbs=${load}${refresh ? '&refresh=true' : ''}`, { signal }, 120_000),
  aiStatus: () => request<AiStatus>('/api/ai/status/'),
  runAgent,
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
  evaluateRisk: (body: { wind_mph: number | null; rain_in_hr: number | null; snow_in_hr: number | null; load_lbs: number }) =>
    request<{ overall: string | null; explanation: string; advice: string; wind: string | null; rain: string | null
      snow: string | null; load: string | null }>('/api/risk/evaluate/', { method: 'POST', body: JSON.stringify(body) }),
}
