import type { Trip } from './types'

const esc = (v: unknown) => {
  const s = v == null ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const CHECKPOINT_COLUMNS = ['route', 'route_name', 'sequence', 'mile', 'latitude', 'longitude', 'eta_utc', 'forecast_time_utc',
  'wind_mph', 'gust_mph', 'rain_in_hr', 'snow_in_hr', 'temperature_f', 'data_status', 'risk', 'wind_level', 'rain_level',
  'snow_level', 'load_level', 'governing_factors', 'explanation'] as const

export function checkpointsCsv(trip: Trip, routeIndexes?: number[]) {
  const rows = [CHECKPOINT_COLUMNS.join(',')]
  for (const r of [...trip.routes].sort((a, b) => a.index - b.index)) {
    if (routeIndexes && !routeIndexes.includes(r.index)) continue
    for (const c of r.checkpoints) {
      rows.push([String.fromCharCode(65 + r.index), r.name, c.sequence, c.distance_miles.toFixed(1), c.latitude, c.longitude, c.eta,
        c.forecast_time, c.wind_mph, c.gust_mph, c.rain_in_hr, c.snow_in_hr, c.temperature_f, c.data_status, c.risk.overall ?? 'NO DATA',
        c.risk.wind, c.risk.rain, c.risk.snow, c.risk.load, c.risk.governing_factors.join(' '), c.risk.explanation].map(esc).join(','))
    }
  }
  return rows.join('\n')
}

export const slug = (trip: Trip) =>
  `weatherroute-${trip.origin_label.split(',')[0]}-${trip.destination_label.split(',')[0]}-${trip.departure_at.slice(0, 10)}`
    .toLowerCase().replace(/[^a-z0-9-]+/g, '-')
