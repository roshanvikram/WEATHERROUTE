import { ArrowRight, History as HistoryIcon, Loader2, Plus, Search, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Card, EmptyState, ErrorBanner, PageHeader, RiskBadge, Skeleton, SourceBadge, StatusPill } from '../components/ui'
import { useApp } from '../hooks/AppContext'
import { useAsync } from '../hooks/useAsync'
import { api } from '../lib/api'
import { fmtDate, fmtDateTime, fmtDuration, fmtLbs, fmtMiles, shortPlace } from '../lib/format'
import type { Outcome } from '../lib/types'
import { routingLabel } from '../lib/routing'

const OUTCOME_LABEL: Record<Outcome, { text: string; tone: string }> = {
  SAFE_ROUTE_FOUND: { text: 'Safe route', tone: 'bg-[#e8f7eb] text-[#067a18]' },
  RECOMMENDED_WITH_CAVEATS: { text: 'With caveats', tone: 'bg-[#fff6dd] text-[#8a5a00]' },
  NO_SAFE_ROUTE: { text: 'No safe route', tone: 'bg-[#7a1426] text-white' },
}
const PAGE = 20

export default function History() {
  const [outcome, setOutcome] = useState('')
  const [offset, setOffset] = useState(0)
  const [query, setQuery] = useState('')
  const [deleting, setDeleting] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const { setLastTripId, lastTripId } = useApp()
  const navigate = useNavigate()
  const { data, error, loading, reload } = useAsync(() => api.trips(PAGE, offset, outcome || undefined), [offset, outcome])

  const rows = useMemo(() => (data?.results ?? []).filter((t) =>
    !query || `${t.origin_label} ${t.destination_label}`.toLowerCase().includes(query.toLowerCase())), [data, query])

  const remove = async (id: string) => {
    if (!window.confirm('Delete this saved analysis? This cannot be undone.')) return
    setDeleting(id)
    setDeleteError(null)
    try {
      await api.deleteTrip(id)
      if (lastTripId === id) setLastTripId(null)
      reload()
    } catch (e) { setDeleteError((e as Error).message) } finally { setDeleting(null) }
  }

  return (
    <div>
      <PageHeader title="Trip history" subtitle="Every analysis is saved. Reopen one to see its routes, map and weather exactly as analysed."
        actions={<Link to="/app/plan" className="btn-primary"><Plus size={16} /> New analysis</Link>} />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-xs">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" />
          <input className="input !py-2 pl-9" placeholder="Filter this page by city" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Filter by city" />
        </div>
        <select className="input !w-auto !py-2" value={outcome} onChange={(e) => { setOutcome(e.target.value); setOffset(0) }} aria-label="Filter by outcome">
          <option value="">All outcomes</option>
          <option value="SAFE_ROUTE_FOUND">Safe route found</option>
          <option value="RECOMMENDED_WITH_CAVEATS">Recommended with caveats</option>
          <option value="NO_SAFE_ROUTE">No safe route</option>
        </select>
        {data && <span className="text-sm text-ink-soft">{data.count} saved {data.count === 1 ? 'analysis' : 'analyses'}</span>}
      </div>

      {deleteError && <div className="mb-4"><ErrorBanner message={deleteError} /></div>}
      {error ? <ErrorBanner message={error} onRetry={reload} /> : loading ? (
        <div className="space-y-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-20" />)}</div>
      ) : rows.length === 0 ? (
        <EmptyState icon={<HistoryIcon size={22} />} title={data?.count ? 'No trips match' : 'No saved trips yet'}
          body={data?.count ? 'Try a different filter.' : 'Analyses you run are saved here automatically.'}
          action={!data?.count && <Link to="/app/plan" className="btn-primary">Plan a route</Link>} />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="bg-navy-50/60 text-left text-ink-soft"><tr>
                {['Trip', 'Departure', 'Load', 'Recommended route', 'Weather risk', 'Outcome', 'Created', ''].map((h) => <th key={h} className="px-4 py-3 font-semibold">{h}</th>)}
              </tr></thead>
              <tbody>
                {rows.map((t) => {
                  const o = OUTCOME_LABEL[t.outcome]
                  const rs = t.risk_summary
                  return (
                    <tr key={t.id} className="cursor-pointer border-t border-line hover:bg-navy-50/50"
                      onClick={() => { setLastTripId(t.id); navigate(`/app/analysis/${t.id}`) }}>
                      <td className="px-4 py-3">
                        <div className="font-bold">{shortPlace(t.origin_label)} → {shortPlace(t.destination_label)}</div>
                        <div className="mt-1"><SourceBadge demo={t.routing_source === 'demo'} label={routingLabel(t.routing_source)} /></div>
                      </td>
                      <td className="px-4 py-3 tabular">{fmtDateTime(t.departure_at)}</td>
                      <td className="px-4 py-3 tabular">{fmtLbs(t.load_lbs)}</td>
                      <td className="px-4 py-3">
                        {t.recommended_route ? <>
                          <div className="font-semibold">{t.recommended_route.name}</div>
                          <div className="text-ink-soft tabular">{fmtMiles(t.recommended_route.distance_miles)} · {fmtDuration(t.recommended_route.duration_seconds)}</div>
                        </> : <span className="text-ink-soft">None — all routes unsafe</span>}
                      </td>
                      <td className="px-4 py-3">
                        {rs && <div className="space-y-1">
                          <div className="flex items-center gap-1.5"><RiskBadge level={rs.max_risk} size="sm" /><StatusPill status={rs.status} /></div>
                          <div className="text-ink-soft tabular">{rs.severe_miles.toFixed(1)} severe · {rs.high_miles.toFixed(1)} high mi</div>
                        </div>}
                      </td>
                      <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${o.tone}`}>{o.text}</span></td>
                      <td className="px-4 py-3 text-ink-soft">{fmtDate(t.created_at)}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button className="btn-ghost !p-2" aria-label="Delete analysis" disabled={deleting === t.id}
                            onClick={(e) => { e.stopPropagation(); remove(t.id) }}>
                            {deleting === t.id ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
                          </button>
                          <ArrowRight size={16} className="text-ink-soft" />
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {data && data.count > PAGE && (
            <div className="flex items-center justify-between border-t border-line px-4 py-3 text-sm">
              <span className="text-ink-soft">{offset + 1}–{Math.min(offset + PAGE, data.count)} of {data.count}</span>
              <div className="flex gap-2">
                <button className="btn-secondary !py-1.5" disabled={!data.previous} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous</button>
                <button className="btn-secondary !py-1.5" disabled={!data.next} onClick={() => setOffset(offset + PAGE)}>Next</button>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  )
}
