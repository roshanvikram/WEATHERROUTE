import { Scale } from 'lucide-react'
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import TripScope from '../../components/TripScope'
import { Card, CardHeader, ErrorBanner, RiskBadge, Skeleton, StatusPill } from '../../components/ui'
import { useAsync } from '../../hooks/useAsync'
import { api } from '../../lib/api'
import { fmtLbs } from '../../lib/format'
import { LEVELS, levelToLabel, routeColor, routeLetter } from '../../lib/risk'
import type { LoadRow, RiskLabel, Trip } from '../../lib/types'

const axis = { tick: { fontSize: 12, fill: '#55627a' }, tickLine: false, axisLine: false }

/** Largest tested load such that every tested load up to it satisfies ok(). */
function maxLoad(rows: LoadRow[], ok: (r: LoadRow) => boolean): number | null {
  let best: number | null = null
  for (const r of [...rows].sort((a, b) => a.load_lbs - b.load_lbs)) { if (!ok(r)) break; best = r.load_lbs }
  return best
}

function Body({ trip }: { trip: Trip }) {
  const { data, error, loading, reload } = useAsync(() => api.loadSensitivity(trip.id), [trip.id])
  if (loading) return <Skeleton className="h-[420px]" />
  if (error || !data) return <ErrorBanner message={error ?? 'Could not compute load sensitivity.'} onRetry={reload} />
  const routes = [...data.routes].sort((a, b) => a.index - b.index)
  const chart = data.loads.map((load) => Object.fromEntries([['load', load], ...routes.map((r) => [`r${r.index}`, r.rows.find((x) => x.load_lbs === load)?.max_risk ?? null])]))
  const top = data.loads[data.loads.length - 1]

  return (
    <>
      <div className="grid gap-4 md:grid-cols-3">
        {routes.map((r) => {
          const noNoTravel = maxLoad(r.rows, (x) => (x.max_risk ?? 0) < 5)
          const noSevere = maxLoad(r.rows, (x) => (x.max_risk ?? 0) < 4)
          const cur = r.rows.find((x) => x.load_lbs === data.trip_load_lbs)
          const fmt = (v: number | null) => (v == null ? 'None' : v === top ? `${fmtLbs(v)}+` : fmtLbs(v))
          return (
            <Card key={r.route_id} className="glass-border p-5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 font-bold"><span className="h-3 w-3 rounded-full" style={{ background: routeColor(r.index) }} />Route {routeLetter(r.index)}</span>
                {cur && <StatusPill status={cur.status} />}
              </div>
              <dl className="mt-4 space-y-3 text-[13px]">
                <div><dt className="label">Max load without NO TRAVEL</dt><dd className="mt-0.5 font-display text-2xl font-extrabold tabular">{fmt(noNoTravel)}</dd></div>
                <div><dt className="label">Max load staying below SEVERE</dt><dd className="mt-0.5 font-display text-xl font-bold tabular">{fmt(noSevere)}</dd></div>
                <div className="flex items-center justify-between text-ink-soft"><dt>At your {fmtLbs(data.trip_load_lbs)}</dt><dd><RiskBadge size="sm" level={cur?.max_risk ? (levelToLabel(cur.max_risk) as RiskLabel) : null} /></dd></div>
              </dl>
            </Card>
          )
        })}
      </div>
      <Card>
        <CardHeader icon={<Scale size={18} />} title="Worst level on each route by load" subtitle="Same forecast, re-rated by the risk engine at each tested load. The dashed line is this trip's load." />
        <div className="h-[320px] p-4">
          <ResponsiveContainer>
            <LineChart data={chart} margin={{ left: 18, right: 16, top: 22 }}>
              <CartesianGrid vertical={false} stroke="#e7edf3" />
              <XAxis dataKey="load" type="number" domain={[0, top]} {...axis} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
              <YAxis domain={[1, 5]} ticks={[1, 2, 3, 4, 5]} width={78} {...axis} tickFormatter={(v) => LEVELS[v - 1]} />
              <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e3e8f0', fontSize: 12 }} labelFormatter={(v) => fmtLbs(Number(v))} formatter={(v, n) => [v == null ? 'no data' : levelToLabel(v as number), n]} />
              <ReferenceLine x={data.trip_load_lbs} stroke="#03121a" strokeDasharray="4 4" label={{ value: 'This trip', fontSize: 11, position: 'top', fill: '#03121a' }} />
              <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
              {routes.map((r) => <Line key={r.route_id} type="stepAfter" dataKey={`r${r.index}`} name={`Route ${routeLetter(r.index)}`} stroke={routeColor(r.index)} strokeWidth={2.5} dot={{ r: 2.5 }} />)}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>
      <Card>
        <CardHeader title="Tested loads" subtitle="Includes 30,001 lb and 40,001 lb, just above the load-rule limits" />
        <div className="max-h-[420px] overflow-auto">
          <table className="w-full whitespace-nowrap text-[13px]">
            <thead className="sticky top-0 bg-white/90 backdrop-blur"><tr className="border-b border-line text-left text-ink-soft">
              <th className="px-4 py-2.5 font-semibold">Load</th>
              {routes.map((r) => <th key={r.route_id} className="px-4 py-2.5 font-semibold">Route {routeLetter(r.index)} · worst / severe mi / status</th>)}
            </tr></thead>
            <tbody>
              {data.loads.map((load) => (
                <tr key={load} className={`border-b border-line/60 ${load === data.trip_load_lbs ? 'bg-[#ecfeff]/80 font-semibold' : ''}`}>
                  <td className="px-4 py-2 tabular">{fmtLbs(load)}</td>
                  {routes.map((r) => { const x = r.rows.find((y) => y.load_lbs === load)!; return (
                    <td key={r.route_id} className="px-4 py-2"><span className="inline-flex items-center gap-2"><RiskBadge size="sm" level={x.max_risk ? (levelToLabel(x.max_risk) as RiskLabel) : null} /><span className="tabular text-ink-soft">{x.severe_miles.toFixed(1)} mi</span><StatusPill status={x.status} /></span></td>
                  ) })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}

export default function LoadAdvisor() {
  return <TripScope base="/app/load" title="Load Advisor" subtitle="How heavy can the truck be on each route? The forecast stays the same; only the load rules change.">{(t) => <Body trip={t} />}</TripScope>
}
