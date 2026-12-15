import { CalendarClock } from 'lucide-react'
import { useMemo, useState } from 'react'
import DepartureWindow, { buildDepartureWindow } from '../../components/charts/DepartureWindow'
import TripScope from '../../components/TripScope'
import { Card, CardHeader, RiskBadge } from '../../components/ui'
import { fmtDateTime } from '../../lib/format'
import { levelToLabel, routeColor, routeLetter } from '../../lib/risk'
import type { RiskLabel, Trip } from '../../lib/types'

function Body({ trip }: { trip: Trip }) {
  const routes = [...trip.routes].sort((a, b) => a.index - b.index)
  const [sel, setSel] = useState(routes.find((r) => r.is_recommended)?.index ?? routes[0]?.index ?? 0)
  const summary = useMemo(() => routes.map((r) => {
    const { rows } = buildDepartureWindow(r)
    const complete = rows.filter((x) => !x.missing && x.worst != null)
    const best = complete.reduce<(typeof rows)[number] | null>((b, x) => (!b || x.worst! < b.worst! ? x : b), null)
    const firstBad = rows.find((x) => (x.worst ?? 0) >= 4)
    return { r, planned: rows[0]?.worst ?? null, best, firstBad, coverage: complete.length, total: rows.length }
  }), [routes])
  const route = routes.find((r) => r.index === sel) ?? routes[0]
  const dep = Date.parse(trip.departure_at)
  const lbl = (n: number | null) => (n == null ? null : (levelToLabel(n) as RiskLabel))

  return (
    <>
      <Card>
        <CardHeader icon={<CalendarClock size={18} />} title="Best departure per route" subtitle="Leaving 0–24 h after the planned time, from each checkpoint's stored hourly forecast" />
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-[13px]">
            <thead><tr className="border-b border-line text-left text-ink-soft">
              {['Route', 'As planned', 'Lowest worst-level', 'Leave at', 'First SEVERE+ window', 'Rows with full data'].map((h) => <th key={h} className="px-5 py-3 font-semibold">{h}</th>)}
            </tr></thead>
            <tbody>
              {summary.map(({ r, planned, best, firstBad, coverage, total }) => (
                <tr key={r.id} onClick={() => setSel(r.index)} className={`cursor-pointer border-b border-line/70 last:border-0 hover:bg-white/60 ${r.index === sel ? 'bg-[#ecfeff]/70' : ''}`}>
                  <td className="px-5 py-3 font-semibold"><span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: routeColor(r.index) }} />Route {routeLetter(r.index)}{r.is_recommended && <span className="text-[11px] font-normal text-ink-soft">· recommended</span>}</span></td>
                  <td className="px-5 py-3"><RiskBadge size="sm" level={lbl(planned)} /></td>
                  <td className="px-5 py-3">{best ? <RiskBadge size="sm" level={lbl(best.worst)} /> : <span className="text-ink-soft">No complete row</span>}</td>
                  <td className="px-5 py-3 tabular">{best ? (best.delay === 0 ? 'As planned' : `+${best.delay} h · ${fmtDateTime(new Date(dep + best.delay * 3_600_000).toISOString())}`) : '—'}</td>
                  <td className="px-5 py-3 tabular">{firstBad ? `+${firstBad.delay} h` : <span className="text-ink-soft">None in window</span>}</td>
                  <td className="px-5 py-3 tabular text-ink-soft">{coverage} / {total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Route">
        {routes.map((r) => (
          <button key={r.id} role="tab" aria-selected={r.index === sel} onClick={() => setSel(r.index)}
            className={`btn !py-2 ${r.index === sel ? 'bg-[#03121a] text-white' : 'glass border border-white text-ink hover:bg-white'}`}>
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: routeColor(r.index) }} /> Route {routeLetter(r.index)}
          </button>
        ))}
      </div>
      {route && <DepartureWindow trip={trip} route={route} />}
    </>
  )
}

export default function DeparturePlanner() {
  return <TripScope base="/app/departure" title="Departure Planner" subtitle="When should the truck leave? See how risk shifts if you depart up to 24 hours later.">{(t) => <Body trip={t} />}</TripScope>
}
