import { AlertOctagon, BarChart3, FlaskConical, Map, Route as RouteIcon, ShieldAlert, Star } from 'lucide-react'
import { Link } from 'react-router-dom'
import { HatchDefs, hatchId } from '../components/charts/hatch'
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card, CardHeader, DatasetBadge, EmptyState, ErrorBanner, PageHeader, PageSkeleton, Stat } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { api } from '../lib/api'
import { fmtMiles, fmtNum } from '../lib/format'
import { RISK, ROUTE_COLORS } from '../lib/risk'

const axis = { tick: { fontSize: 12, fill: '#666' }, tickLine: false, axisLine: false }
const tip = { contentStyle: { borderRadius: 12, border: '1px solid #e3e8f0', fontSize: 12 } }
const BANDS = ['LOW', 'MODERATE', 'HIGH', 'SEVERE', 'NO TRAVEL', 'UNKNOWN'] as const

function UsageSection() {
  const { data, error, loading, reload } = useAsync(() => api.analytics(), [])
  if (loading) return <PageSkeleton />
  if (error || !data) return <ErrorBanner message={error ?? 'No data'} onRetry={reload} />
  const t = data.totals
  if (t.trips === 0) return (
    <EmptyState title="No analyses yet" body="Analytics fill in as you analyse trips. Every number here comes from your saved analyses."
      action={<Link to="/app/plan" className="btn-primary">Plan a route</Link>} icon={<BarChart3 size={22} />} />
  )
  const riskData = BANDS.map((b) => ({ band: b === 'UNKNOWN' ? 'No data' : b, miles: data.risk_miles[b] ?? 0, color: RISK[b].color })).filter((d) => d.miles > 0 || d.band !== 'No data')
  const cpData = BANDS.map((b) => ({ band: b === 'UNKNOWN' ? 'No data' : b, count: data.checkpoint_levels[b] ?? 0, color: RISK[b].color }))
  const recent = [...data.recent_trips].reverse().slice(-8)
  const compare = recent.map((tr, idx) => {
    const row: Record<string, number | string> = { trip: `#${idx + 1}`, label: tr.label }
    tr.routes.forEach((r, i) => { row[`dist${i}`] = r.distance_miles; row[`dur${i}`] = r.duration_hours })
    return row
  })
  const maxRoutes = Math.max(...recent.map((r) => r.routes.length))

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Trips analysed" value={t.trips} hint={`${t.demo_trips} with demo routing`} icon={<Map size={18} />} />
        <Stat label="Routes analysed" value={t.routes_analyzed} hint={`${fmtMiles(t.miles_analyzed)} of road scored`} icon={<RouteIcon size={18} />} />
        <Stat label="Routes recommended" value={t.recommended_routes} hint={`${t.no_safe_route_trips} trip(s) had no safe route`} icon={<Star size={18} />} />
        <Stat label="Severe miles · recommended" value={fmtMiles(t.severe_miles_recommended, 1)}
          hint={`High-risk: ${fmtMiles(t.high_miles_recommended, 1)} · all alternatives: ${fmtMiles(t.severe_miles_all_routes, 1)} severe`}
          icon={<AlertOctagon size={18} />} tone="text-[#dc3c3d]" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Weather risk distribution" subtitle="Miles in each band across every analysed route" icon={<ShieldAlert size={18} />} />
          <div className="h-[260px] p-4">
            <ResponsiveContainer>
              <BarChart data={riskData} margin={{ left: -4, right: 8, top: 8 }}>
                <CartesianGrid vertical={false} stroke="#e7e7e7" />
                <XAxis dataKey="band" {...axis} />
                <YAxis {...axis} />
                <Tooltip {...tip} formatter={(v) => `${Number(v).toLocaleString()} mi`} cursor={{ fill: 'rgba(11,27,51,0.04)' }} />
                <HatchDefs prefix="rd" colors={riskData.map((d) => d.color)} />
                <Bar dataKey="miles" radius={[6, 6, 0, 0]} maxBarSize={56}>{riskData.map((d) => <Cell key={d.band} fill={`url(#${hatchId('rd', d.color)})`} stroke={d.color} strokeWidth={1.5} />)}</Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="Checkpoint risk levels" subtitle="Count of checkpoints by classification at arrival time" />
          <div className="h-[260px] p-4">
            <ResponsiveContainer>
              <BarChart data={cpData} margin={{ left: -4, right: 8, top: 8 }}>
                <CartesianGrid vertical={false} stroke="#e7e7e7" />
                <XAxis dataKey="band" {...axis} />
                <YAxis {...axis} allowDecimals={false} />
                <Tooltip {...tip} cursor={{ fill: 'rgba(11,27,51,0.04)' }} />
                <HatchDefs prefix="cp" colors={cpData.map((d) => d.color)} />
                <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={56}>{cpData.map((d) => <Cell key={d.band} fill={`url(#${hatchId('cp', d.color)})`} stroke={d.color} strokeWidth={1.5} />)}</Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {([['dist', 'Route distance comparison', 'Miles per route, recent trips (#1 = oldest; hover for origin → destination)', ' mi'], ['dur', 'ETA comparison', 'Drive time in hours per route, recent trips (#1 = oldest)', ' h']] as const).map(([k, title, sub, unit]) => (
          <Card key={k}>
            <CardHeader title={title} subtitle={sub} />
            <div className="h-[280px] p-4">
              <ResponsiveContainer>
                <BarChart data={compare} margin={{ left: -4, right: 8, top: 8 }} barGap={2}>
                  <CartesianGrid vertical={false} stroke="#e7e7e7" />
                  <XAxis dataKey="trip" {...axis} interval={0} tick={{ fontSize: 11, fill: '#666' }} />
                  <YAxis {...axis} unit={unit} />
                  <Tooltip {...tip} labelFormatter={(l, p) => `${l} · ${p?.[0]?.payload?.label ?? ''}`} formatter={(v) => `${Number(v).toFixed(1)}${unit}`} cursor={{ fill: 'rgba(11,27,51,0.04)' }} />
                  <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
                  <HatchDefs prefix={k} colors={ROUTE_COLORS} />
                  {Array.from({ length: maxRoutes }, (_, i) => (
                    <Bar key={i} dataKey={`${k}${i}`} name={`Route ${String.fromCharCode(65 + i)}`} fill={`url(#${hatchId(k, ROUTE_COLORS[i])})`}
                      stroke={ROUTE_COLORS[i]} strokeWidth={1.2} radius={[5, 5, 0, 0]} activeBar={{ fill: ROUTE_COLORS[i] }} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
        ))}
      </div>
    </div>
  )
}

function DatasetSection() {
  const { data, error, loading, reload } = useAsync(() => api.dataset(), [])
  if (loading) return <div className="skeleton h-64" />
  if (error || !data) return <ErrorBanner title="Historical insights unavailable" message={error ?? ''} onRetry={reload} />
  const ins = data.insights, ev = data.model_evaluation, q = data.quality
  const back = ins.risk_backtest
  const hourly = ins.temporal_patterns.hour_of_day_utc
  const weekly = ins.temporal_patterns.weekly
  const lead = ins.model_agreement.by_lead_day
  const hourlySec = q.sections.find((s: { section: string }) => s.section === 'hourly')

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-navy-100 bg-white p-5 text-[13px] text-ink-soft">
        <div className="flex flex-wrap items-center gap-2"><DatasetBadge /><span className="font-semibold text-ink">{ins.location.name}</span>
          <span>· {ins.location.latitude.toFixed(3)}°N, {ins.location.longitude.toFixed(3)}°E · {q.models.length} weather models · {hourlySec?.rows.toLocaleString()} hourly rows × {hourlySec?.variables} variables</span></div>
        <p className="mt-2">{ins.usage_note} Archived period {ins.periods.archived[0].slice(0, 10)} → {ins.periods.archived[1].slice(0, 10)}; the rest of the file is a forecast snapshot issued {ins.periods.issue_time.slice(0, 16).replace('T', ' ')} UTC and is shown only for model-agreement analysis.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Risk-engine backtest" subtitle={`WeatherRoute's thresholds applied to ${back.hours_evaluated.toLocaleString()} archived hours`} />
          <div className="overflow-x-auto p-2">
            <table className="w-full text-[13px]">
              <thead className="text-left text-ink-soft"><tr className="border-b border-line"><th className="px-3 py-2">Load</th>
                {['LOW', 'MODERATE', 'HIGH', 'SEVERE', 'NO TRAVEL'].map((l) => <th key={l} className="px-3 py-2">{l}</th>)}</tr></thead>
              <tbody>
                {Object.entries(back.by_load).map(([load, c]) => (
                  <tr key={load} className="border-b border-line last:border-0"><td className="px-3 py-2 font-semibold">{Number(load).toLocaleString()} lb</td>
                    {['LOW', 'MODERATE', 'HIGH', 'SEVERE', 'NO TRAVEL'].map((l) => <td key={l} className="px-3 py-2 tabular">{(c as Record<string, number>)[l]}</td>)}</tr>
                ))}
              </tbody>
            </table>
            <p className="px-3 pb-3 pt-2 text-[12px] text-ink-soft">
              Peak sustained wind {fmtNum(back.notable_hours.max_wind.wind_mph, 1, 'mph')}, peak gust {fmtNum(back.notable_hours.max_gust.gust_mph, 1, 'mph')},
              heaviest rain {fmtNum(back.notable_hours.max_rain.rain_in_hr, 2, 'in/hr')}, heaviest snow {fmtNum(back.notable_hours.max_snow.snow_in_hr, 2, 'in/hr')}.
              Gusts ran a median {ins.gust_factor.median}× the sustained wind — another reason gusts are shown next to every checkpoint.
            </p>
          </div>
        </Card>
        <Card>
          <CardHeader title="Model agreement by forecast lead time" subtitle="Spread of sustained wind across models in the forecast snapshot" />
          <div className="h-[260px] p-4">
            <ResponsiveContainer>
              <LineChart data={lead} margin={{ left: -4, right: 8, top: 8 }}>
                <CartesianGrid vertical={false} stroke="#e7e7e7" />
                <XAxis dataKey="lead_day" {...axis} tickFormatter={(d) => `d${d}`} />
                <YAxis {...axis} unit=" mph" />
                <Tooltip {...tip} labelFormatter={(d) => `Lead day ${d}`} formatter={(v, n) => [`${Number(v).toFixed(2)} mph`, n]} />
                <Line dataKey="mean_range_mph" name="Mean max–min range" stroke="#257de0" strokeWidth={2} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="px-5 pb-4 text-[12px] text-ink-soft">Models providing data fall from {lead[0]?.models_available} on day 0 to {lead[lead.length - 1]?.models_available} by day {lead[lead.length - 1]?.lead_day}: far-out forecasts are less certain, so WeatherRoute never extends beyond the forecast horizon.</p>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Wind by hour of day (UTC)" subtitle="Archived period mean" />
          <div className="h-[240px] p-4">
            <ResponsiveContainer>
              <LineChart data={hourly} margin={{ left: -4, right: 8, top: 8 }}>
                <CartesianGrid vertical={false} stroke="#e7e7e7" />
                <XAxis dataKey="hour" {...axis} />
                <YAxis {...axis} unit=" mph" />
                <Tooltip {...tip} labelFormatter={(h) => `${h}:00 UTC`} formatter={(v, n) => [`${Number(v).toFixed(1)} mph`, n]} />
                <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
                <Line dataKey="wind_mph" name="Sustained" stroke="#257de0" strokeWidth={2} dot={false} />
                <Line dataKey="gust_mph" name="Gusts" stroke="#f47230" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="Weekly precipitation totals" subtitle="Archived period, inches (rain + showers)" />
          <div className="h-[240px] p-4">
            <ResponsiveContainer>
              <BarChart data={weekly} margin={{ left: -4, right: 8, top: 8 }}>
                <CartesianGrid vertical={false} stroke="#e7e7e7" />
                <XAxis dataKey="week_start" {...axis} tickFormatter={(d) => d.slice(5)} />
                <YAxis {...axis} unit=" in" />
                <Tooltip {...tip} labelFormatter={(d) => `Week of ${d}`} formatter={(v) => `${Number(v).toFixed(2)} in`} />
                <Bar dataKey="rain_in" name="Rain" fill="#257de0" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title="Does a learned forecasting model add value?" subtitle={ev.task} icon={<FlaskConical size={18} />} />
        <div className="grid gap-6 p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <table className="w-full text-[13px]">
            <thead className="text-left text-ink-soft"><tr className="border-b border-line">
              {['Horizon', 'Ridge MAE', 'Persistence MAE', 'Climatology MAE', 'Change'].map((h) => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead>
            <tbody>
              {ev.results.map((r: { horizon_hours: number; ridge: { mae: number }; persistence_baseline: { mae: number }; hour_of_day_climatology_baseline: { mae: number }; ridge_mae_improvement_vs_persistence_pct: number }) => (
                <tr key={r.horizon_hours} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 font-semibold">{r.horizon_hours} h</td>
                  <td className="px-3 py-2 tabular">{r.ridge.mae.toFixed(2)} mph</td>
                  <td className="px-3 py-2 tabular">{r.persistence_baseline.mae.toFixed(2)} mph</td>
                  <td className="px-3 py-2 tabular">{r.hour_of_day_climatology_baseline.mae.toFixed(2)} mph</td>
                  <td className="px-3 py-2 tabular">{r.ridge_mae_improvement_vs_persistence_pct > 0 ? '−' : '+'}{Math.abs(r.ridge_mae_improvement_vs_persistence_pct).toFixed(1)}% error</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="space-y-2 text-[13px] text-ink-soft">
            <p><b className="text-ink">Method.</b> {ev.model}. Split: {ev.split}. {ev.geographic_validation}</p>
            <p><b className="text-ink">Conclusion.</b> {ev.conclusion}</p>
          </div>
        </div>
      </Card>
    </div>
  )
}

export default function Analytics() {
  return (
    <div className="space-y-10">
      <div>
        <PageHeader title="Analytics" subtitle="Everything here is computed from analyses you've run — no sample numbers." />
        <UsageSection />
      </div>
      <div>
        <PageHeader title="Historical weather insights" subtitle="From the bundled Open-Meteo dataset. Used for analysis and risk-engine testing only — never as a route forecast." />
        <DatasetSection />
      </div>
    </div>
  )
}
