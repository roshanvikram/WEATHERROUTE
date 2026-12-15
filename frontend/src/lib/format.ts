export const fmtMiles = (mi: number | null | undefined, digits = 0) =>
  mi == null ? '—' : `${mi.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits })} mi`

export const fmtDuration = (seconds: number) => {
  const m = Math.round(seconds / 60)
  const h = Math.floor(m / 60)
  return h ? `${h} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`
}

export const fmtDateTime = (iso: string, opts: Intl.DateTimeFormatOptions = {}) =>
  new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', ...opts })

export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
export const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
export const fmtLbs = (lb: number) => `${lb.toLocaleString('en-US')} lb`
export const fmtNum = (v: number | null | undefined, digits = 1, unit = '') =>
  v == null ? '—' : `${v.toFixed(digits)}${unit ? ` ${unit}` : ''}`
export const shortPlace = (label: string) => label.split(',')[0]
export const tzName = () => Intl.DateTimeFormat().resolvedOptions().timeZone

const WMO: Record<number, string> = {
  0: 'Clear', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Rime fog', 51: 'Light drizzle',
  53: 'Drizzle', 55: 'Dense drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle', 61: 'Light rain', 63: 'Rain',
  65: 'Heavy rain', 66: 'Freezing rain', 67: 'Heavy freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow',
  77: 'Snow grains', 80: 'Rain showers', 81: 'Rain showers', 82: 'Violent showers', 85: 'Snow showers',
  86: 'Heavy snow showers', 95: 'Thunderstorm', 96: 'Thunderstorm, hail', 99: 'Thunderstorm, heavy hail',
}
export const wmoText = (code: number | null) => (code == null ? '—' : WMO[code] ?? `Code ${code}`)
