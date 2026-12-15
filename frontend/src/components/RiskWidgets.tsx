import { Clock, CloudRain, Gauge, Snowflake, Thermometer, Wind } from 'lucide-react'
import { fmtDateTime, fmtMiles, fmtNum, wmoText } from '../lib/format'
import { LEVELS, riskStyle, routeColor, routeLetter } from '../lib/risk'
import type { Checkpoint, RiskLabel, Route } from '../lib/types'
import { RiskBadge } from './ui'

/** A horizontal strip of the route: each checkpoint's represented segment coloured by its risk. */
export function RiskStrip({ route, height = 10, onPick, activeId }: { route: Route; height?: number; onPick?: (c: Checkpoint) => void; activeId?: number | null }) {
  const total = route.distance_miles || 1
  return (
    <div className="flex w-full overflow-hidden rounded-full bg-navy-100" style={{ height, gap: 1 }} role="img"
      aria-label={`Risk along ${route.name}: ${LEVELS.map((l) => `${l} ${milesFor(route, l).toFixed(0)} mi`).join(', ')}`}>
      {route.checkpoints.map((c) => {
        const style = { width: `${(c.segment_miles / total) * 100}%`, background: riskStyle(c.risk.overall).color,
          outline: c.id === activeId ? '2px solid #0b1b33' : undefined, outlineOffset: -2 }
        const title = `${fmtMiles(c.segment_start_miles)}–${fmtMiles(c.segment_end_miles)}: ${c.risk.overall ?? 'No data'}`
        return onPick
          ? <button key={c.id} type="button" tabIndex={-1} onClick={() => onPick(c)} title={title} style={style}
              className="h-full min-w-[2px] transition-opacity hover:opacity-80" />
          : <span key={c.id} title={title} style={style} className="block h-full min-w-[2px]" />
      })}
    </div>
  )
}

export function milesFor(route: Route, level: RiskLabel | 'UNKNOWN') {
  return { LOW: route.low_miles, MODERATE: route.moderate_miles, HIGH: route.high_miles, SEVERE: route.severe_miles,
    'NO TRAVEL': route.no_travel_miles, UNKNOWN: route.unknown_miles }[level]
}

function Factor({ icon, label, value, level, note }: { icon: React.ReactNode; label: string; value: string; level: RiskLabel | null; note?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-line px-3.5 py-2.5">
      <div className="flex items-center gap-2.5">
        <span className="text-navy-600">{icon}</span>
        <div>
          <div className="text-[13px] font-semibold">{label}</div>
          <div className="text-[15px] font-bold tabular">{value}</div>
          {note && <div className="text-[11px] text-ink-soft">{note}</div>}
        </div>
      </div>
      <RiskBadge level={level} size="sm" />
    </div>
  )
}

export function CheckpointDetail({ cp, route }: { cp: Checkpoint; route: Route }) {
  const r = cp.risk
  const s = riskStyle(r.overall)
  const Icon = s.icon
  const statusNote: Record<string, string> = {
    beyond_horizon: 'Arrival is beyond the forecast window, so there is no forecast for this point yet.',
    unavailable: 'The weather service did not return data for this point.',
    partial: 'Some weather variables were missing for this point.',
  }
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="label">Route {routeLetter(route.index)} · checkpoint {cp.sequence + 1} of {route.checkpoints.length}</div>
          <div className="mt-1 font-display text-xl font-extrabold">Mile {cp.distance_miles.toFixed(0)}</div>
          <div className="text-[13px] text-ink-soft tabular">{cp.latitude.toFixed(3)}, {cp.longitude.toFixed(3)} · covers {fmtMiles(cp.segment_start_miles)}–{fmtMiles(cp.segment_end_miles)}</div>
        </div>
        <span className="mt-1 h-3 w-3 rounded-full" style={{ background: routeColor(route.index) }} aria-hidden />
      </div>
      <div className={`flex items-start gap-3 rounded-xl p-3.5 ${s.bg} ${s.text}`}>
        <Icon size={22} className="mt-0.5 shrink-0" />
        <div>
          <div className="font-bold">{r.overall ?? 'No data'}</div>
          <div className="text-[13px] opacity-90">{r.advice}</div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 text-[13px]">
        <div className="rounded-xl bg-navy-50 px-3 py-2"><div className="label flex items-center gap-1"><Clock size={11} /> Arrival</div><div className="mt-0.5 font-semibold">{fmtDateTime(cp.eta)}</div></div>
        <div className="rounded-xl bg-navy-50 px-3 py-2"><div className="label">Forecast hour</div><div className="mt-0.5 font-semibold">{cp.forecast_time ? fmtDateTime(cp.forecast_time) : '—'}</div></div>
      </div>
      {statusNote[cp.data_status] && <p className="rounded-xl bg-[#eef1f5] px-3 py-2 text-[13px] text-ink-soft">{statusNote[cp.data_status]}</p>}
      <div className="space-y-2">
        <Factor icon={<Wind size={18} />} label="Wind (sustained)" value={fmtNum(cp.wind_mph, 1, 'mph')} level={r.wind}
          note={cp.gust_mph != null ? `Gusts ${cp.gust_mph.toFixed(1)} mph (shown for awareness; bands use sustained wind)` : undefined} />
        <Factor icon={<CloudRain size={18} />} label="Rain" value={fmtNum(cp.rain_in_hr, 2, 'in/hr')} level={r.rain} />
        <Factor icon={<Snowflake size={18} />} label="Snowfall" value={fmtNum(cp.snow_in_hr, 2, 'in/hr')} level={r.snow} />
        <Factor icon={<Gauge size={18} />} label="Load + wind rule" value={r.load ? 'Applies' : 'Not triggered'} level={r.load ?? (r.wind ? 'LOW' : null)} />
      </div>
      <div className="flex items-center gap-4 text-[13px] text-ink-soft">
        <span className="flex items-center gap-1"><Thermometer size={14} /> {fmtNum(cp.temperature_f, 0, '°F')}</span>
        <span>{wmoText(cp.weather_code)}</span>
      </div>
      <div className="rounded-xl border border-line bg-navy-50/60 p-3.5">
        <div className="label mb-1">Why</div>
        <p className="text-[13px] leading-relaxed text-ink">{r.explanation}</p>
      </div>
      <div className="text-[11px] text-ink-soft">Source: {cp.source === 'open-meteo' ? 'Open-Meteo forecast (live)' : cp.source}</div>
    </div>
  )
}
