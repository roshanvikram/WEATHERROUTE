import { CloudRain, CloudSun, Gauge, Pause, Play, Plus, Snowflake, Truck, Wind } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import RouteMap, { type HeatMetric } from '../components/map/RouteMap'
import { Card, CardHeader, EmptyState, ErrorBanner, PageHeader, PageSkeleton, RiskBadge } from '../components/ui'
import { useTrip } from '../hooks/useTrip'
import { fmtDateTime, fmtNum } from '../lib/format'
import { levelToLabel, LEVELS, RISK, routeColor, routeLetter } from '../lib/risk'
import type { Route } from '../lib/types'
import { TripHeader } from './RouteAnalysis'

const METRICS: { key: HeatMetric; label: string; icon: typeof Wind; unit: string }[] = [
  { key: 'risk', label: 'Overall risk', icon: Gauge, unit: '' },
  { key: 'wind', label: 'Wind', icon: Wind, unit: 'mph' },
  { key: 'rain', label: 'Rain', icon: CloudRain, unit: 'in/hr' },
  { key: 'snow', label: 'Snow', icon: Snowflake, unit: 'in/hr' },
]
const MAX_HOUR = 48
const tooltipStyle = { borderRadius: 12, border: '1px solid #e3e8f0', fontSize: 12 }

/** Along-route profile at arrival times: one chart per measure (never dual-axis). */
function AlongRouteCharts({ route }: { route: Route }) {
  const data = route.checkpoints.map((c) => ({
    mile: Math.round(c.distance_miles), wind: c.wind_mph, gust: c.gust_mph, rain: c.rain_in_hr, snow: c.snow_in_hr,
  }))
  const axis = { tick: { fontSize: 12, fill: '#666' }, tickLine: false, axisLine: false }
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div>
        <div className="mb-2 flex items-center justify-between text-[13px]"><span className="font-semibold">Wind at arrival (mph)</span>
          <span className="flex gap-3 text-ink-soft"><span className="flex items-center gap-1"><i className="inline-block h-0.5 w-4 bg-[#257de0]" />Sustained</span><span className="flex items-center gap-1"><i className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#9aa4b5]" />Gusts</span></span></div>
        <div className="h-[220px]">
          <ResponsiveContainer>
            <LineChart data={data} margin={{ left: -12, right: 8, top: 8 }}>
              <CartesianGrid vertical={false} stroke="#e7e7e7" />
              <XAxis dataKey="mile" {...axis} unit=" mi" />
              <YAxis {...axis} domain={[0, (max: number) => Math.max(40, Math.ceil(max / 10) * 10)]} />
              <Tooltip contentStyle={tooltipStyle} labelFormatter={(m) => `Mile ${m}`} formatter={(v) => (v == null ? 'no data' : `${Number(v).toFixed(1)} mph`)} />
              <ReferenceLine y={25} stroke={RISK.MODERATE.color} strokeDasharray="4 4" label={{ value: 'Moderate 25', fontSize: 10, fill: '#8a5a00', position: 'insideTopRight' }} />
              <ReferenceLine y={35} stroke={RISK.HIGH.color} strokeDasharray="4 4" label={{ value: 'High 35', fontSize: 10, fill: '#a24614', position: 'insideTopRight' }} />
              <Line dataKey="gust" name="Gusts" stroke="#9aa4b5" strokeWidth={2} strokeDasharray="5 4" dot={false} connectNulls={false} />
              <Line dataKey="wind" name="Sustained" stroke="#257de0" strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} connectNulls={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
      <div className="grid grid-rows-2 gap-4">
        {(['rain', 'snow'] as const).map((k) => (
          <div key={k}>
            <div className="mb-1 text-[13px] font-semibold">{k === 'rain' ? 'Rain' : 'Snowfall'} at arrival (in/hr)</div>
            <div className="h-[92px]">
              <ResponsiveContainer>
                <BarChart data={data} margin={{ left: -12, right: 8 }}>
                  <CartesianGrid vertical={false} stroke="#e7e7e7" />
                  <XAxis dataKey="mile" {...axis} hide={k === 'rain'} unit=" mi" />
                  <YAxis {...axis} domain={[0, (max: number) => Math.max(k === 'rain' ? 0.1 : 0.5, max)]} tickFormatter={(v) => Number(v).toFixed(2)} />
                  <Tooltip contentStyle={tooltipStyle} labelFormatter={(m) => `Mile ${m}`} formatter={(v) => (v == null ? 'no data' : `${Number(v).toFixed(3)} in/hr`)} />
                  <Bar dataKey={k} fill={k === 'rain' ? '#257de0' : '#6a4ce2'} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function WeatherIntel() {
  const { trip, error, loading, reload, id } = useTrip()
  const [selected, setSelected] = useState(0)
  const [hour, setHour] = useState(0)
  const [metric, setMetric] = useState<HeatMetric>('risk')
  const [playing, setPlaying] = useState(false)

  useEffect(() => {
    if (!trip) return
    setSelected((trip.routes.find((r) => r.is_recommended) ?? trip.routes[0]).index)
    setHour(0)
  }, [trip])

  const route = useMemo(() => trip?.routes.find((r) => r.index === selected) ?? trip?.routes[0], [trip, selected])
  // Play animates the drive: departure until an hour after the truck arrives (at most the 48 h timeline).
  const playEnd = useMemo(() => {
    if (!trip || !route) return MAX_HOUR
    const h = (new Date(route.eta).getTime() - new Date(trip.departure_at).getTime()) / 3600_000
    return Math.min(MAX_HOUR, Math.max(2, Math.ceil(h) + 1))
  }, [trip, route])
  const hourIdx = Math.floor(hour)
  const hourText = Number.isInteger(hour) ? String(hour) : hour.toFixed(1)

  useEffect(() => {
    if (!playing) return
    const step = playEnd / 120          // the whole drive plays in about 12 seconds
    const t = window.setInterval(() => setHour((h) => {
      const next = Math.min(playEnd, h + step)
      if (next >= playEnd) setPlaying(false)
      return next
    }), 100)
    return () => window.clearInterval(t)
  }, [playing, playEnd])

  const togglePlay = () => {
    if (!playing && hour >= playEnd) setHour(0)   // play again from departure
    setPlaying((p) => !p)
  }

  const snapshot = useMemo(() => {
    if (!route) return null
    const pts = route.checkpoints.map((c) => ({ c, p: c.hourly_series[hourIdx] }))
    const avail = pts.filter((x) => x.p && x.p.wind_mph != null)
    const counts = Object.fromEntries([...LEVELS, 'UNKNOWN'].map((l) => [l, 0])) as Record<string, number>
    pts.forEach(({ p }) => { counts[levelToLabel(p?.level ?? null)] += 1 })
    const max = (k: 'wind_mph' | 'gust_mph' | 'rain_in_hr' | 'snow_in_hr') =>
      avail.length ? Math.max(...avail.map((x) => x.p[k] ?? 0)) : null
    return { time: route.checkpoints[0]?.hourly_series[hourIdx]?.t, available: avail.length, total: pts.length, counts,
      maxWind: max('wind_mph'), maxGust: max('gust_mph'), maxRain: max('rain_in_hr'), maxSnow: max('snow_in_hr') }
  }, [route, hourIdx])

  if (!id) return (
    <div>
      <PageHeader title="Weather intelligence" />
      <EmptyState title="No route to show" body="Weather intelligence shows the forecast along an analysed route. Plan a trip first."
        action={<Link to="/app/plan" className="btn-primary"><Plus size={16} /> Plan a route</Link>} icon={<CloudSun size={22} />} />
    </div>
  )
  if (loading) return <PageSkeleton />
  if (error || !trip || !route || !snapshot) return <ErrorBanner message={error ?? 'Analysis not found.'} onRetry={reload} />

  const depart = new Date(trip.departure_at)
  const truckDone = depart.getTime() + hour * 3600_000 > new Date(route.eta).getTime()
  const seriesLength = route.checkpoints[0]?.hourly_series.length ?? 0

  return (
    <div className="space-y-6">
      <TripHeader trip={trip} page="weather" />

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Heatmap measure">
            {METRICS.map(({ key, label, icon: Icon }) => (
              <button key={key} role="tab" aria-selected={metric === key} onClick={() => setMetric(key)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-semibold transition ${metric === key ? 'border-navy-900 bg-navy-900 text-white' : 'border-line bg-white hover:border-navy-600'}`}>
                <Icon size={15} /> {label}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            {[...trip.routes].sort((a, b) => a.index - b.index).map((r) => (
              <button key={r.id} onClick={() => setSelected(r.index)} aria-pressed={r.index === route.index}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-semibold ${r.index === route.index ? 'border-navy-900 bg-navy-50' : 'border-line bg-white'}`}>
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: routeColor(r.index) }} /> Route {routeLetter(r.index)}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-5 flex items-center gap-4">
          <button onClick={togglePlay} className="btn-secondary !px-3" aria-label={playing ? 'Pause' : 'Play the drive'} title={playing ? 'Pause' : 'Play the drive'}>
            {playing ? <Pause size={16} /> : <Play size={16} />}
          </button>
          <div className="flex-1">
            <input type="range" className="slider" min={0} max={MAX_HOUR} step={0.25} value={hour}
              onChange={(e) => { setHour(Number(e.target.value)); setPlaying(false) }} aria-label="Forecast hour after departure"
              aria-valuetext={`${hour.toFixed(1)} hours after departure`} />
            <div className="mt-1 flex justify-between text-[11px] text-ink-soft tabular">
              {[0, 6, 12, 18, 24, 30, 36, 42, 48].map((h) => <span key={h}>+{h}h</span>)}
            </div>
          </div>
          <div className="w-[170px] text-right">
            <div className="font-display text-lg font-extrabold tabular">+{hourText} h</div>
            <div className="text-[12px] text-ink-soft">{snapshot.time ? fmtDateTime(snapshot.time, { weekday: 'short' }) : '—'}</div>
          </div>
        </div>
      </Card>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <RouteMap className="h-[540px]" routes={trip.routes} selectedIndex={route.index} onSelectRoute={setSelected}
          origin={{ label: trip.origin_label, lat: trip.origin_lat, lon: trip.origin_lon }}
          destination={{ label: trip.destination_label, lat: trip.destination_lat, lon: trip.destination_lon }}
          heat={{ hour, metric, departure: trip.departure_at }} />
        <div className="space-y-4">
          <Card className="p-5">
            <div className="label">Conditions along Route {routeLetter(route.index)} at +{hourText} h</div>
            <p className="mt-1 text-[13px] text-ink-soft">Forecast at every checkpoint location for this hour — not just where the truck is.</p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              {[['Max wind', snapshot.maxWind, 'mph', 1], ['Max gust', snapshot.maxGust, 'mph', 1], ['Max rain', snapshot.maxRain, 'in/hr', 2], ['Max snow', snapshot.maxSnow, 'in/hr', 2]].map(([l, v, u, d]) => (
                <div key={l as string} className="rounded-xl bg-navy-50 px-3 py-2.5">
                  <div className="label">{l as string}</div>
                  <div className="mt-0.5 font-bold tabular">{fmtNum(v as number | null, d as number, u as string)}</div>
                </div>
              ))}
            </div>
            <div className="mt-4 space-y-1.5">
              {[...LEVELS, 'UNKNOWN'].map((l) => snapshot.counts[l] > 0 && (
                <div key={l} className="flex items-center justify-between text-[13px]">
                  <RiskBadge level={l === 'UNKNOWN' ? null : (l as never)} size="sm" />
                  <span className="tabular text-ink-soft">{snapshot.counts[l]} of {snapshot.total} checkpoints</span>
                </div>
              ))}
            </div>
            {snapshot.available < snapshot.total && (
              <p className="mt-3 rounded-lg bg-[#eef1f5] px-3 py-2 text-[12px] text-ink-soft">
                {snapshot.total - snapshot.available} checkpoint(s) have no forecast for this hour (beyond the forecast window). Nothing is shown for them rather than a guess.
              </p>
            )}
          </Card>
          <Card className="flex items-start gap-3 p-5 text-[13px]">
            <Truck size={18} className="mt-0.5 shrink-0 text-navy-600" />
            <div>{truckDone
              ? <>The truck is expected to have <b>arrived</b> by this hour.</>
              : <>The navy truck marker shows where the truck is expected to be at +{hourText} h.</>}
              <div className="mt-1 text-ink-soft">Series covers {Math.max(0, seriesLength - 1)} hours from departure, limited by the forecast horizon.</div>
            </div>
          </Card>
          <Card className="p-5 text-[12px] text-ink-soft">
            <div className="label mb-2">Heat scale</div>
            <div className="h-2 rounded-full" style={{ background: 'linear-gradient(90deg,#0aac23,#fbb315,#f18a59,#dc3c3d,#7a1426)' }} />
            <div className="mt-1 flex justify-between"><span>Low</span><span>No travel</span></div>
            <p className="mt-2">Intensity scales to each measure's NO TRAVEL threshold (wind 55 mph, rain 1.0 in/hr, snow 3.0 in/hr). Dots show the risk level for your load.</p>
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader title={`Weather along Route ${routeLetter(route.index)} at arrival time`} subtitle="Each point is the forecast for the hour the truck reaches that checkpoint" />
        <div className="p-5"><AlongRouteCharts route={route} /></div>
      </Card>
    </div>
  )
}
