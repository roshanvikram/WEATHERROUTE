import { Trophy } from 'lucide-react'
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import TripScope from '../../components/TripScope'
import { Card, CardHeader, RiskBadge, StatusPill } from '../../components/ui'
import { fmtDateTime, fmtDuration, fmtMiles, fmtNum } from '../../lib/format'
import { LEVELS, RISK, levelToLabel, routeColor, routeLetter } from '../../lib/risk'
import type { Route, Trip } from '../../lib/types'

const axis = { tick: { fontSize: 12, fill: '#55627a' }, tickLine: false, axisLine: false }
const tip = { contentStyle: { borderRadius: 12, border: '1px solid #e3e8f0', fontSize: 12 } }

type Metric = { label: string; get: (r: Route) => number | null; fmt: (r: Route) => React.ReactNode; better?: 'low' }
const METRICS: Metric[] = [
  { label: 'Status', get: () => null, fmt: (r) => <StatusPill status={r.status} /> },
  { label: 'Worst level', get: (r) => r.max_risk, fmt: (r) => <RiskBadge size="sm" level={r.max_risk_label} />, better: 'low' },
  { label: 'NO TRAVEL miles', get: (r) => r.no_travel_miles, fmt: (r) => fmtMiles(r.no_travel_miles, 1), better: 'low' },
  { label: 'Severe miles', get: (r) => r.severe_miles, fmt: (r) => fmtMiles(r.severe_miles, 1), better: 'low' },
  { label: 'High-risk miles', get: (r) => r.high_miles, fmt: (r) => fmtMiles(r.high_miles, 1), better: 'low' },
  { label: 'Moderate miles', get: (r) => r.moderate_miles, fmt: (r) => fmtMiles(r.moderate_miles, 1), better: 'low' },
  { label: 'No-data miles', get: (r) => r.unknown_miles, fmt: (r) => fmtMiles(r.unknown_miles, 1), better: 'low' },
  { label: 'Average risk (1–5)', get: (r) => r.average_risk, fmt: (r) => fmtNum(r.average_risk, 2), better: 'low' },
  { label: 'Distance', get: (r) => r.distance_miles, fmt: (r) => fmtMiles(r.distance_miles), better: 'low' },
  { label: 'Drive time', get: (r) => r.duration_seconds, fmt: (r) => fmtDuration(r.duration_seconds), better: 'low' },
  { label: 'Arrival', get: (r) => Date.parse(r.eta), fmt: (r) => fmtDateTime(r.eta), better: 'low' },
  { label: 'Checkpoints', get: () => null, fmt: (r) => r.checkpoints.length },
]

function Body({ trip }: { trip: Trip }) {
  const routes = [...trip.routes].sort((a, b) => a.index - b.index)
  const maxMile = Math.max(...routes.map((r) => r.distance_miles))
  // One row per rounded mile so lines of different routes share an x-axis.
  const byMile = new Map<number, Record<string, number | null>>()
  routes.forEach((r) => r.checkpoints.forEach((c) => {
    const m = Math.round(c.distance_miles)
    const row = byMile.get(m) ?? { mile: m }
    row[`lvl${r.index}`] = c.risk.overall_level
    row[`wind${r.index}`] = c.wind_mph
    byMile.set(m, row)
  }))
  const data = [...byMile.values()].sort((a, b) => (a.mile as number) - (b.mile as number))

  return (
    <>
      <div className="grid gap-4 md:grid-cols-3">
        {routes.map((r) => (
          <Card key={r.id} className={`glass-border p-5 ${r.is_recommended ? 'ring-2 ring-[#0891b2]/40' : ''}`}>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 font-bold"><span className="grid h-7 w-7 place-items-center rounded-lg text-xs text-white" style={{ background: routeColor(r.index) }}>{routeLetter(r.index)}</span>{r.name}</span>
              {r.is_recommended && <span className="flex items-center gap-1 rounded-full bg-[#0891b2] px-2 py-0.5 text-[11px] font-semibold text-white"><Trophy size={12} /> Pick</span>}
            </div>
            <div className="mt-3 text-[13px] text-ink-soft">Rank #{r.rank} · {fmtMiles(r.distance_miles)} · {fmtDuration(r.duration_seconds)}</div>
            <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-navy-100" aria-label="Miles by risk band">
              {(['LOW', 'MODERATE', 'HIGH', 'SEVERE', 'NO TRAVEL'] as const).map((l) => {
                const key = ({ LOW: 'low_miles', MODERATE: 'moderate_miles', HIGH: 'high_miles', SEVERE: 'severe_miles', 'NO TRAVEL': 'no_travel_miles' } as const)[l]
                const w = (r[key] / r.distance_miles) * 100
                return w > 0 ? <span key={l} style={{ width: `${w}%`, background: RISK[l].color }} title={`${l}: ${r[key].toFixed(1)} mi`} /> : null
              })}
            </div>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader title="Side-by-side" subtitle="The best value in each row is highlighted (ties included)" />
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-[13px]">
            <thead><tr className="border-b border-line text-left text-ink-soft">
              <th className="px-5 py-3 font-semibold">Metric</th>
              {routes.map((r) => <th key={r.id} className="px-5 py-3 font-semibold"><span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: routeColor(r.index) }} />Route {routeLetter(r.index)}</span></th>)}
            </tr></thead>
            <tbody>
              {METRICS.map((m) => {
                const vals = routes.map(m.get)
                const known = vals.filter((v): v is number => v != null)
                const best = m.better && known.length > 1 && new Set(known).size > 1 ? Math.min(...known) : null
                return (
                  <tr key={m.label} className="border-b border-line/70 last:border-0">
                    <td className="px-5 py-2.5 font-medium text-ink-soft">{m.label}</td>
                    {routes.map((r, i) => (
                      <td key={r.id} className={`px-5 py-2.5 tabular ${best != null && vals[i] === best ? 'font-bold text-[#0e7490]' : ''}`}>
                        {best != null && vals[i] === best && <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[#06b6d4] align-middle" />}{m.fmt(r)}
                      </td>
                    ))}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Risk profile along each route" subtitle="Overall level at each checkpoint, at arrival time" />
          <div className="h-[300px] p-4">
            <ResponsiveContainer>
              <LineChart data={data} margin={{ left: 18, right: 12, top: 18 }}>
                <CartesianGrid vertical={false} stroke="#e7edf3" />
                <XAxis dataKey="mile" type="number" domain={[0, Math.ceil(maxMile)]} {...axis} unit=" mi" />
                <YAxis domain={[1, 5]} ticks={[1, 2, 3, 4, 5]} {...axis} width={78} tickFormatter={(v) => LEVELS[v - 1]} />
                <Tooltip {...tip} labelFormatter={(m) => `Mile ${m}`} formatter={(v, n) => [levelToLabel(v as number), n]} />
                <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
                {routes.map((r) => <Line key={r.id} type="stepAfter" dataKey={`lvl${r.index}`} name={`Route ${routeLetter(r.index)}`} stroke={routeColor(r.index)} strokeWidth={2} dot={false} connectNulls />)}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="Sustained wind along each route" subtitle="mph at arrival time · dashed lines are the 25 and 35 mph bands" />
          <div className="h-[300px] p-4">
            <ResponsiveContainer>
              <LineChart data={data} margin={{ left: -8, right: 12, top: 8 }}>
                <CartesianGrid vertical={false} stroke="#e7edf3" />
                <XAxis dataKey="mile" type="number" domain={[0, Math.ceil(maxMile)]} {...axis} unit=" mi" />
                <YAxis {...axis} domain={[0, (max: number) => Math.max(40, Math.ceil(max / 10) * 10)]} />
                <Tooltip {...tip} labelFormatter={(m) => `Mile ${m}`} formatter={(v, n) => [v == null ? 'no data' : `${Number(v).toFixed(1)} mph`, n]} />
                <ReferenceLine y={25} stroke={RISK.MODERATE.color} strokeDasharray="4 4" />
                <ReferenceLine y={35} stroke={RISK.HIGH.color} strokeDasharray="4 4" />
                <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
                {routes.map((r) => <Line key={r.id} dataKey={`wind${r.index}`} name={`Route ${routeLetter(r.index)}`} stroke={routeColor(r.index)} strokeWidth={2} dot={false} connectNulls />)}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
    </>
  )
}

export default function RouteCompare() {
  return <TripScope base="/app/compare" title="Route Compare" subtitle="Every alternative, metric by metric, with risk and wind profiles along the road.">{(t) => <Body trip={t} />}</TripScope>
}
