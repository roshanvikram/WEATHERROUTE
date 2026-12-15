import { AlertOctagon, BarChart3, Map, Route as RouteIcon, ShieldAlert, Star } from 'lucide-react'
import { Link } from 'react-router-dom'
import { HatchDefs, hatchId } from '../components/charts/hatch'
import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card, CardHeader, EmptyState, ErrorBanner, PageHeader, PageSkeleton, Stat } from '../components/ui'
import { useAsync } from '../hooks/useAsync'
import { api } from '../lib/api'
import { fmtMiles } from '../lib/format'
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

export default function Analytics() {
  return (
    <div>
      <PageHeader title="Analytics" subtitle="Everything here is computed from analyses you've run — no sample numbers." />
      <UsageSection />
    </div>
  )
}
