import { ArrowRight, CloudSun, History, Map, Plus, Route as RouteIcon, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Card, CardHeader, EmptyState, ErrorBanner, PageHeader, RiskBadge, Skeleton, SourceBadge, Stat, StatusPill } from '../components/ui'
import { useApp } from '../hooks/AppContext'
import { useAsync } from '../hooks/useAsync'
import { api } from '../lib/api'
import { fmtDateTime, fmtDuration, fmtMiles, shortPlace } from '../lib/format'

export default function Overview() {
  const { config } = useApp()
  const summary = useAsync(() => api.analytics(), [])
  const trips = useAsync(() => api.trips(5), [])
  const t = summary.data?.totals

  return (
    <div className="space-y-6">
      <PageHeader title="Overview" subtitle="Safety first, accuracy second, efficiency third."
        actions={<Link to="/app/plan" className="btn-primary"><Plus size={16} /> Plan a route</Link>} />

      {config?.routing.is_demo && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#fbb315]/40 bg-[#fffaeb] px-5 py-3.5 text-[13px] text-[#6b4700]">
          <SourceBadge demo />
          Routing runs in demo mode (no Mapbox token): route lines are synthetic corridors. Weather forecasts are live from Open-Meteo.
        </div>
      )}

      {summary.error ? <ErrorBanner message={summary.error} onRetry={summary.reload} /> : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {summary.loading || !t ? [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[118px]" />) : <>
            <Stat label="Trips analysed" value={t.trips} icon={<Map size={18} />} />
            <Stat label="Routes compared" value={t.routes_analyzed} icon={<RouteIcon size={18} />} />
            <Stat label="Miles scored" value={fmtMiles(t.miles_analyzed)} icon={<CloudSun size={18} />} />
            <Stat label="No-safe-route trips" value={t.no_safe_route_trips} hint="Trips where every route hit NO TRAVEL" icon={<ShieldCheck size={18} />} />
          </>}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Card>
          <CardHeader title="Recent analyses" action={<Link to="/app/history" className="btn-ghost text-xs">All trips <ArrowRight size={14} /></Link>} icon={<History size={18} />} />
          {trips.loading ? <div className="space-y-3 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14" />)}</div>
            : trips.error ? <div className="p-5"><ErrorBanner message={trips.error} onRetry={trips.reload} /></div>
              : !trips.data?.results.length ? <div className="p-5"><EmptyState title="Nothing analysed yet" body="Your first analysis will appear here."
                action={<Link to="/app/plan" className="btn-primary">Plan a route</Link>} /></div>
                : <ul className="divide-y divide-line">
                  {trips.data.results.map((tr) => (
                    <li key={tr.id}>
                      <Link to={`/app/analysis/${tr.id}`} className="flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-navy-50/60">
                        <div>
                          <div className="font-semibold">{shortPlace(tr.origin_label)} → {shortPlace(tr.destination_label)}</div>
                          <div className="text-[13px] text-ink-soft">Departs {fmtDateTime(tr.departure_at)} · {tr.recommended_route ? `${fmtMiles(tr.recommended_route.distance_miles)} · ${fmtDuration(tr.recommended_route.duration_seconds)}` : 'no safe route'}</div>
                        </div>
                        <div className="flex items-center gap-2">
                          {tr.risk_summary && <RiskBadge level={tr.risk_summary.max_risk} size="sm" />}
                          {tr.risk_summary && <StatusPill status={tr.risk_summary.status} />}
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>}
        </Card>
        <Card className="p-5">
          <h3 className="font-bold">Quick guide</h3>
          <ol className="mt-3 space-y-3 text-[14px] text-ink-soft">
            <li><b className="text-ink">1. Plan.</b> Enter origin, destination, departure and load.</li>
            <li><b className="text-ink">2. Compare.</b> See each route's severe and high-risk miles at your arrival times.</li>
            <li><b className="text-ink">3. Inspect.</b> Tap any checkpoint for wind, rain, snow and the reason for its rating.</li>
            <li><b className="text-ink">4. Watch the timeline.</b> Slide through the next 48 hours of forecast along the route.</li>
          </ol>
          <Link to="/app/plan" className="btn-secondary mt-5 w-full">Start planning <ArrowRight size={15} /></Link>
        </Card>
      </div>
    </div>
  )
}
