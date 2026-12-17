import { ChevronDown, Map, Route as RouteIcon } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTrip } from '../hooks/useTrip'
import { api } from '../lib/api'
import { fmtDateTime, shortPlace } from '../lib/format'
import type { Trip, TripListItem } from '../lib/types'
import { EmptyState, ErrorBanner, PageHeader, PageSkeleton, SourceBadge } from './ui'
import { routingLabel } from '../lib/routing'

/** Picker over saved analyses; navigates to `${base}/${id}`. */
export function TripPicker({ base, current }: { base: string; current?: string | null }) {
  const [items, setItems] = useState<TripListItem[] | null>(null)
  const nav = useNavigate()
  useEffect(() => { api.trips(30).then((p) => setItems(p.results)).catch(() => setItems([])) }, [])
  return (
    <label className="relative inline-flex items-center">
      <span className="sr-only">Analysis</span>
      <RouteIcon size={15} className="pointer-events-none absolute left-3 text-ink-soft" />
      <select className="input !w-auto min-w-[260px] appearance-none !py-2 pl-9 pr-9 text-sm" value={current ?? ''}
        onChange={(e) => e.target.value && nav(`${base}/${e.target.value}`)} disabled={!items}>
        {!items && <option>Loading analyses…</option>}
        {items && !current && <option value="">Choose an analysis</option>}
        {items?.map((t) => (
          <option key={t.id} value={t.id}>{shortPlace(t.origin_label)} → {shortPlace(t.destination_label)} · {fmtDateTime(t.departure_at)}</option>
        ))}
      </select>
      <ChevronDown size={15} className="pointer-events-none absolute right-3 text-ink-soft" />
    </label>
  )
}

/** Shared frame for pages that work on one saved analysis. */
export default function TripScope({ base, title, subtitle, children, actions }: {
  base: string; title: string; subtitle: string; children: (trip: Trip) => ReactNode; actions?: (trip: Trip) => ReactNode
}) {
  const { id, trip, error, loading, reload } = useTrip()
  const header = (
    <PageHeader title={title} subtitle={subtitle}
      eyebrow={trip ? <div className="flex flex-wrap gap-1.5">
        <SourceBadge demo={trip.routing_source === 'demo'} label={routingLabel(trip.routing_source)} />
        <SourceBadge demo={false} label="Live forecast" /></div> : undefined}
      actions={<>{trip && actions?.(trip)}<TripPicker base={base} current={id} /></>} />
  )
  if (!id) return (
    <div>{header}
      <EmptyState title="No analysis selected" body="Run a route analysis first, or pick a saved one above."
        action={<Link to="/app/plan" className="btn-primary"><Map size={16} /> Plan a route</Link>} /></div>
  )
  if (loading) return <div>{header}<PageSkeleton /></div>
  if (error || !trip) return <div>{header}<ErrorBanner message={error ?? 'Could not load this analysis.'} onRetry={reload} /></div>
  return (
    <div className="space-y-6">
      {header}
      <div className="-mt-3 text-[13px] text-ink-soft">
        <b className="text-ink">{shortPlace(trip.origin_label)} → {shortPlace(trip.destination_label)}</b> · departs {fmtDateTime(trip.departure_at)} · {trip.load_lbs.toLocaleString()} lb · {trip.routes.length} route{trip.routes.length === 1 ? '' : 's'}
      </div>
      {children(trip)}
    </div>
  )
}
