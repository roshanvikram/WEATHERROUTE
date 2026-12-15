import { ArrowDown, ArrowUp, Download, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import TripScope from '../../components/TripScope'
import { Card, RiskBadge } from '../../components/ui'
import { checkpointsCsv, download, slug } from '../../lib/export'
import { fmtDateTime, fmtNum } from '../../lib/format'
import { LEVELS, routeColor, routeLetter } from '../../lib/risk'
import type { Checkpoint, Route, Trip } from '../../lib/types'

type Row = { route: Route; cp: Checkpoint }
type Key = 'route' | 'mile' | 'eta' | 'wind' | 'gust' | 'rain' | 'snow' | 'temp' | 'risk'
const COLS: { key: Key; label: string; get: (r: Row) => number | string | null }[] = [
  { key: 'route', label: 'Route', get: (r) => r.route.index },
  { key: 'mile', label: 'Mile', get: (r) => r.cp.distance_miles },
  { key: 'eta', label: 'Arrival', get: (r) => r.cp.eta },
  { key: 'wind', label: 'Wind mph', get: (r) => r.cp.wind_mph },
  { key: 'gust', label: 'Gust mph', get: (r) => r.cp.gust_mph },
  { key: 'rain', label: 'Rain in/hr', get: (r) => r.cp.rain_in_hr },
  { key: 'snow', label: 'Snow in/hr', get: (r) => r.cp.snow_in_hr },
  { key: 'temp', label: 'Temp °F', get: (r) => r.cp.temperature_f },
  { key: 'risk', label: 'Risk', get: (r) => r.cp.risk.overall_level },
]

function Body({ trip }: { trip: Trip }) {
  const [route, setRoute] = useState<number | 'all'>('all')
  const [min, setMin] = useState(0)
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<{ key: Key; dir: 1 | -1 }>({ key: 'route', dir: 1 })
  const rows = useMemo(() => {
    const all: Row[] = trip.routes.flatMap((r) => r.checkpoints.map((cp) => ({ route: r, cp })))
    const needle = q.trim().toLowerCase()
    const col = COLS.find((c) => c.key === sort.key)!
    return all
      .filter((r) => route === 'all' || r.route.index === route)
      .filter((r) => min === 0 || (min === -1 ? r.cp.risk.overall_level == null : (r.cp.risk.overall_level ?? 0) >= min))
      .filter((r) => !needle || `${r.cp.risk.explanation} ${r.cp.risk.governing_factors.join(' ')} mile ${Math.round(r.cp.distance_miles)}`.toLowerCase().includes(needle))
      .sort((a, b) => {
        const x = col.get(a), y = col.get(b)
        if (x == null) return 1
        if (y == null) return -1
        return (x < y ? -1 : x > y ? 1 : a.cp.sequence - b.cp.sequence) * sort.dir
      })
  }, [trip, route, min, q, sort])
  const toggle = (key: Key) => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : 1 }))

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
        <label className="relative min-w-[220px] flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" />
          <input className="input !py-2 pl-9 text-sm" placeholder="Search explanations, factors or “mile 250”" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search checkpoints" />
        </label>
        <select className="input !w-auto !py-2 text-sm" value={String(route)} onChange={(e) => setRoute(e.target.value === 'all' ? 'all' : Number(e.target.value))} aria-label="Route">
          <option value="all">All routes</option>
          {[...trip.routes].sort((a, b) => a.index - b.index).map((r) => <option key={r.id} value={r.index}>Route {routeLetter(r.index)}</option>)}
        </select>
        <select className="input !w-auto !py-2 text-sm" value={min} onChange={(e) => setMin(Number(e.target.value))} aria-label="Minimum risk">
          <option value={0}>Any risk</option>
          {LEVELS.slice(1).map((l, i) => <option key={l} value={i + 2}>{l} or worse</option>)}
          <option value={-1}>No data only</option>
        </select>
        <button className="btn-secondary !py-2" onClick={() => download(`${slug(trip)}-checkpoints.csv`, checkpointsCsv(trip, route === 'all' ? undefined : [route]), 'text/csv')}>
          <Download size={15} /> CSV
        </button>
        <span className="text-[12px] text-ink-soft tabular">{rows.length} checkpoint{rows.length === 1 ? '' : 's'}</span>
      </div>
      <div className="max-h-[640px] overflow-auto">
        <table className="w-full whitespace-nowrap text-[13px]">
          <thead className="sticky top-0 z-10 bg-white/90 backdrop-blur"><tr className="border-b border-line text-left text-ink-soft">
            {COLS.map((c) => (
              <th key={c.key} className="px-4 py-2.5 font-semibold">
                <button onClick={() => toggle(c.key)} className="inline-flex items-center gap-1 hover:text-ink" aria-label={`Sort by ${c.label}`}>
                  {c.label}{sort.key === c.key && (sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                </button>
              </th>
            ))}
            <th className="px-4 py-2.5 font-semibold">Why</th>
          </tr></thead>
          <tbody>
            {rows.map(({ route: r, cp }) => (
              <tr key={cp.id} className="border-b border-line/60 hover:bg-white/60">
                <td className="px-4 py-2"><span className="inline-flex items-center gap-1.5 font-semibold"><span className="h-2 w-2 rounded-full" style={{ background: routeColor(r.index) }} />{routeLetter(r.index)}</span></td>
                <td className="px-4 py-2 tabular">{Math.round(cp.distance_miles)}</td>
                <td className="px-4 py-2 tabular">{fmtDateTime(cp.eta)}</td>
                <td className="px-4 py-2 tabular">{fmtNum(cp.wind_mph, 1)}</td>
                <td className="px-4 py-2 tabular text-ink-soft">{fmtNum(cp.gust_mph, 1)}</td>
                <td className="px-4 py-2 tabular">{fmtNum(cp.rain_in_hr, 3)}</td>
                <td className="px-4 py-2 tabular">{fmtNum(cp.snow_in_hr, 3)}</td>
                <td className="px-4 py-2 tabular">{fmtNum(cp.temperature_f, 0)}</td>
                <td className="px-4 py-2"><RiskBadge size="sm" level={cp.risk.overall} /></td>
                <td className="max-w-[360px] truncate px-4 py-2 text-ink-soft" title={cp.risk.explanation}>{cp.risk.explanation}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

export default function CheckpointExplorer() {
  return <TripScope base="/app/checkpoints" title="Checkpoint Explorer" subtitle="Search, filter, sort and export every checkpoint of an analysis.">{(t) => <Body trip={t} />}</TripScope>
}
