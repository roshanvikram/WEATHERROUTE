import { motion } from 'framer-motion'
import { AlertTriangle, ArrowRight, CheckCircle2, CloudSun, Map as MapIcon, OctagonX, Plus, ShieldQuestion, Star } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import DepartureWindow from '../components/charts/DepartureWindow'
import RiskMilesChart from '../components/charts/RiskMilesChart'
import RouteMap from '../components/map/RouteMap'
import { CheckpointDetail, RiskStrip } from '../components/RiskWidgets'
import { Card, CardHeader, EmptyState, ErrorBanner, PageHeader, PageSkeleton, RiskBadge, SourceBadge, StatusPill } from '../components/ui'
import { useTrip } from '../hooks/useTrip'
import { fmtDateTime, fmtDuration, fmtLbs, fmtMiles, fmtNum, shortPlace } from '../lib/format'
import { routeColor, routeLetter } from '../lib/risk'
import type { Checkpoint, Outcome, Trip } from '../lib/types'
import { routingLabel } from '../lib/routing'

const OUTCOME: Record<Outcome, { icon: typeof CheckCircle2; tone: string; label: string }> = {
  SAFE_ROUTE_FOUND: { icon: CheckCircle2, tone: 'border-[#0aac23]/30 bg-[#f1faf2]', label: 'Safe route found' },
  RECOMMENDED_WITH_CAVEATS: { icon: ShieldQuestion, tone: 'border-[#fbb315]/40 bg-[#fffaeb]', label: 'Recommended with caveats' },
  NO_SAFE_ROUTE: { icon: OctagonX, tone: 'border-[#7a1426]/30 bg-[#fbeef0]', label: 'No safe route available' },
}

export function TripHeader({ trip, page }: { trip: Trip; page: 'analysis' | 'weather' }) {
  return (
    <PageHeader
      eyebrow={<div className="flex flex-wrap items-center gap-2">
        <SourceBadge demo={trip.routing_source === 'demo'} label={routingLabel(trip.routing_source)} />
        <SourceBadge demo={false} label={trip.weather_source === 'open-meteo' ? 'Live forecast' : `Weather: ${trip.weather_source}`} />
      </div>}
      title={`${shortPlace(trip.origin_label)} → ${shortPlace(trip.destination_label)}`}
      subtitle={`Departs ${fmtDateTime(trip.departure_at, { weekday: 'short' })} · ${fmtLbs(trip.load_lbs)} load · checkpoints every ${trip.interval_miles} mi`}
      actions={<>
        {page === 'analysis'
          ? <Link to={`/app/weather/${trip.id}`} className="btn-secondary"><CloudSun size={16} /> Weather timeline</Link>
          : <Link to={`/app/analysis/${trip.id}`} className="btn-secondary"><MapIcon size={16} /> Route analysis</Link>}
        <Link to="/app/plan" className="btn-primary"><Plus size={16} /> New analysis</Link>
      </>} />
  )
}

export default function RouteAnalysis() {
  const { trip, error, loading, reload, id } = useTrip()
  const [selected, setSelected] = useState(0)
  const [cp, setCp] = useState<Checkpoint | null>(null)

  useEffect(() => {
    if (!trip) return
    const rec = trip.routes.find((r) => r.is_recommended) ?? [...trip.routes].sort((a, b) => a.rank - b.rank)[0]
    setSelected(rec?.index ?? 0)
    setCp(null)
  }, [trip])

  const route = useMemo(() => trip?.routes.find((r) => r.index === selected) ?? trip?.routes[0], [trip, selected])
  const worst = useMemo(() => route ? [...route.checkpoints].sort((a, b) => (b.risk.overall_level ?? 0) - (a.risk.overall_level ?? 0))[0] : null, [route])

  if (!id) return (
    <div>
      <PageHeader title="Route analysis" />
      <EmptyState title="No analysis yet" body="Plan a trip to compare route alternatives against the forecast."
        action={<Link to="/app/plan" className="btn-primary"><Plus size={16} /> Plan a route</Link>} icon={<MapIcon size={22} />} />
    </div>
  )
  if (loading) return <PageSkeleton />
  if (error || !trip || !route) return <ErrorBanner message={error ?? 'Analysis not found.'} onRetry={reload} />

  const outcome = OUTCOME[trip.outcome]
  const OIcon = outcome.icon
  const routesByIndex = [...trip.routes].sort((a, b) => a.index - b.index)

  return (
    <div className="space-y-6">
      <TripHeader trip={trip} page="analysis" />

      {trip.warnings.length > 0 && (
        <div className="space-y-2">
          {trip.warnings.map((w) => (
            <div key={w} className="flex items-start gap-2.5 rounded-xl border border-[#fbb315]/40 bg-[#fffaeb] px-4 py-2.5 text-[13px] text-[#6b4700]">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" /> {w}
            </div>
          ))}
        </div>
      )}

      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={`rounded-2xl border p-5 md:p-6 ${outcome.tone}`}>
        <div className="flex items-start gap-4">
          <OIcon size={28} className="mt-0.5 shrink-0" style={{ color: trip.outcome === 'SAFE_ROUTE_FOUND' ? '#067a18' : trip.outcome === 'NO_SAFE_ROUTE' ? '#7a1426' : '#8a5a00' }} />
          <div>
            <div className="label">{outcome.label}</div>
            <h2 className="mt-1 text-xl font-extrabold md:text-2xl">{trip.recommendation.headline}</h2>
            <p className="mt-2 max-w-4xl text-[14px] leading-relaxed text-ink">{trip.recommendation.explanation}</p>
          </div>
        </div>
      </motion.div>

      <div className="grid gap-4 md:grid-cols-3">
        {routesByIndex.map((r) => {
          const active = r.index === route.index
          return (
            <button key={r.id} onClick={() => { setSelected(r.index); setCp(null) }} aria-pressed={active}
              className={`card relative p-5 text-left transition hover:-translate-y-0.5 ${active ? 'ring-2 ring-navy-900' : ''}`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-7 w-7 place-items-center rounded-lg text-xs font-bold text-white" style={{ background: routeColor(r.index) }}>{routeLetter(r.index)}</span>
                  <span className="text-[13px] font-semibold text-ink-soft">Rank #{r.rank}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {r.is_recommended && <span className="inline-flex items-center gap-1 rounded-full bg-navy-900 px-2.5 py-1 text-xs font-semibold text-white"><Star size={12} fill="currentColor" /> Recommended</span>}
                  <StatusPill status={r.status} />
                </div>
              </div>
              <div className="mt-3 line-clamp-1 font-bold" title={r.name}>{r.name}</div>
              <div className="mt-3 grid grid-cols-3 gap-2 text-[13px]">
                <div><div className="label">Distance</div><div className="font-bold tabular">{fmtMiles(r.distance_miles)}</div></div>
                <div><div className="label">Drive time</div><div className="font-bold tabular">{fmtDuration(r.duration_seconds)}</div></div>
                <div><div className="label">ETA</div><div className="font-bold tabular">{fmtDateTime(r.eta, { month: undefined, day: undefined, weekday: 'short' })}</div></div>
              </div>
              <div className="mt-4"><RiskStrip route={r} /></div>
              <div className="mt-3 grid grid-cols-3 gap-2 text-[13px]">
                <div><div className="label">Severe</div><div className="font-bold tabular">{fmtMiles(r.severe_miles, 1)}</div></div>
                <div><div className="label">High</div><div className="font-bold tabular">{fmtMiles(r.high_miles, 1)}</div></div>
                <div><div className="label">Avg risk</div><div className="font-bold tabular">{fmtNum(r.average_risk, 2)}<span className="text-ink-soft font-normal"> /5</span></div></div>
              </div>
              {r.no_travel_miles > 0 && <div className="mt-3 rounded-lg bg-[#7a1426] px-2.5 py-1.5 text-xs font-semibold text-white">{fmtMiles(r.no_travel_miles, 1)} under NO TRAVEL conditions</div>}
              {r.unknown_miles > 0 && <div className="mt-3 rounded-lg bg-[#eef1f5] px-2.5 py-1.5 text-xs text-ink-soft">{fmtMiles(r.unknown_miles, 1)} without forecast data</div>}
            </button>
          )
        })}
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <RouteMap className="h-[560px]" routes={trip.routes} selectedIndex={route.index} onSelectRoute={(i) => { setSelected(i); setCp(null) }}
          onSelectCheckpoint={setCp} selectedCheckpointId={cp?.id}
          origin={{ label: trip.origin_label, lat: trip.origin_lat, lon: trip.origin_lon }}
          destination={{ label: trip.destination_label, lat: trip.destination_lat, lon: trip.destination_lon }} />
        <Card className="max-h-[560px] overflow-auto p-5">
          {cp ? (
            <>
              <button onClick={() => setCp(null)} className="btn-ghost -ml-2 mb-2 !py-1 text-xs">← Route summary</button>
              <CheckpointDetail cp={cp} route={route} />
            </>
          ) : (
            <div className="space-y-4">
              <div>
                <div className="label">Route {routeLetter(route.index)} checkpoints</div>
                <p className="mt-1 text-[13px] text-ink-soft">Click a dot on the map or a row below for the full weather and risk breakdown.</p>
              </div>
              {worst && worst.risk.overall_level && worst.risk.overall_level > 1 && (
                <button onClick={() => setCp(worst)} className="w-full rounded-xl border border-line p-3 text-left hover:bg-navy-50">
                  <div className="label">Worst point on this route</div>
                  <div className="mt-1 flex items-center justify-between"><span className="font-semibold">Mile {worst.distance_miles.toFixed(0)} · {fmtDateTime(worst.eta)}</span><RiskBadge level={worst.risk.overall} size="sm" /></div>
                </button>
              )}
              <ul className="divide-y divide-line">
                {route.checkpoints.map((c) => (
                  <li key={c.id}>
                    <button onClick={() => setCp(c)} className="flex w-full items-center justify-between gap-2 py-2 text-left text-[13px] hover:bg-navy-50">
                      <span className="tabular"><b>Mi {c.distance_miles.toFixed(0)}</b> <span className="text-ink-soft">· {fmtDateTime(c.eta, { month: undefined, day: undefined })}</span></span>
                      <span className="flex items-center gap-2 text-ink-soft tabular">{fmtNum(c.wind_mph, 0, 'mph')}<RiskBadge level={c.risk.overall} size="sm" /></span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Risk comparison" subtitle="Miles driven in each risk band, by route" />
          <div className="p-4"><RiskMilesChart routes={trip.routes} /></div>
        </Card>
        <Card>
          <CardHeader title="Ranking" subtitle="Severe miles → high miles → average risk → time. NO TRAVEL routes are never recommended." />
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-[13px]">
              <thead className="text-left text-ink-soft"><tr className="border-b border-line">
                {['#', 'Route', 'Status', 'Severe', 'High', 'Avg', 'Time', 'Decided by'].map((h) => <th key={h} className="px-4 py-2.5 font-semibold">{h}</th>)}
              </tr></thead>
              <tbody>
                {trip.recommendation.ranking.map((r) => (
                  <tr key={r.key} className="border-b border-line last:border-0">
                    <td className="px-4 py-2.5 font-bold">{r.rank}</td>
                    <td className="px-4 py-2.5"><span className="inline-flex items-center gap-1.5 font-semibold"><span className="h-2.5 w-2.5 rounded-full" style={{ background: routeColor(Number(r.key)) }} />Route {routeLetter(Number(r.key))}</span></td>
                    <td className="px-4 py-2.5"><StatusPill status={r.status} /></td>
                    <td className="px-4 py-2.5 tabular">{r.severe_miles.toFixed(1)}</td>
                    <td className="px-4 py-2.5 tabular">{r.high_miles.toFixed(1)}</td>
                    <td className="px-4 py-2.5 tabular">{fmtNum(r.average_risk, 2)}</td>
                    <td className="px-4 py-2.5 tabular">{fmtDuration(r.duration_seconds)}</td>
                    <td className="px-4 py-2.5 text-ink-soft">{r.decided_by ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <DepartureWindow trip={trip} route={route} />

      <Card>
        <CardHeader title={`Checkpoint table — Route ${routeLetter(route.index)}`} subtitle="Forecast valid at the truck's expected arrival time at each checkpoint"
          action={<Link to={`/app/weather/${trip.id}`} className="btn-ghost text-xs">Weather timeline <ArrowRight size={14} /></Link>} />
        <div className="max-h-[420px] overflow-auto">
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 bg-white text-left text-ink-soft"><tr className="border-b border-line">
              {['Mile', 'Arrival', 'Wind mph', 'Gust mph', 'Rain in/hr', 'Snow in/hr', 'Temp °F', 'Segment', 'Risk'].map((h) => <th key={h} className="px-4 py-2.5 font-semibold">{h}</th>)}
            </tr></thead>
            <tbody>
              {route.checkpoints.map((c) => (
                <tr key={c.id} onClick={() => setCp(c)} className={`cursor-pointer border-b border-line last:border-0 hover:bg-navy-50 ${cp?.id === c.id ? 'bg-navy-50' : ''}`}>
                  <td className="px-4 py-2 font-semibold tabular">{c.distance_miles.toFixed(0)}</td>
                  <td className="px-4 py-2 tabular">{fmtDateTime(c.eta)}</td>
                  <td className="px-4 py-2 tabular">{fmtNum(c.wind_mph, 1)}</td>
                  <td className="px-4 py-2 tabular text-ink-soft">{fmtNum(c.gust_mph, 1)}</td>
                  <td className="px-4 py-2 tabular">{fmtNum(c.rain_in_hr, 2)}</td>
                  <td className="px-4 py-2 tabular">{fmtNum(c.snow_in_hr, 2)}</td>
                  <td className="px-4 py-2 tabular text-ink-soft">{fmtNum(c.temperature_f, 0)}</td>
                  <td className="px-4 py-2 tabular text-ink-soft">{c.segment_miles.toFixed(1)} mi</td>
                  <td className="px-4 py-2"><RiskBadge level={c.risk.overall} size="sm" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
