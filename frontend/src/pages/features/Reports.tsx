import { Download, FileJson, FileSpreadsheet, Printer } from 'lucide-react'
import TripScope from '../../components/TripScope'
import { Card, CardHeader, RiskBadge, StatusPill } from '../../components/ui'
import { checkpointsCsv, download, slug } from '../../lib/export'
import { fmtDateTime, fmtDuration, fmtLbs, fmtMiles, fmtNum } from '../../lib/format'
import { LEVELS, routeColor, routeLetter } from '../../lib/risk'
import type { Trip } from '../../lib/types'
import { routingLabel } from '../../lib/routing'

const OUTCOME = { SAFE_ROUTE_FOUND: 'Safe route found', RECOMMENDED_WITH_CAVEATS: 'Recommended with caveats', NO_SAFE_ROUTE: 'No safe route' } as const

function Body({ trip }: { trip: Trip }) {
  const routes = [...trip.routes].sort((a, b) => a.rank - b.rank)
  const hazards = trip.routes.flatMap((r) => r.checkpoints.filter((c) => (c.risk.overall_level ?? 0) >= 3).map((c) => ({ r, c })))
    .sort((a, b) => (b.c.risk.overall_level ?? 0) - (a.c.risk.overall_level ?? 0)).slice(0, 12)
  return (
    <>
      <div className="no-print grid gap-4 md:grid-cols-3">
        {[
          { icon: Printer, title: 'Print or save as PDF', body: 'A clean one-page brief for the driver or dispatcher.', act: () => window.print(), label: 'Print' },
          { icon: FileSpreadsheet, title: 'Checkpoints CSV', body: 'Every checkpoint on every route with weather and ratings.', act: () => download(`${slug(trip)}-checkpoints.csv`, checkpointsCsv(trip), 'text/csv'), label: 'Download CSV' },
          { icon: FileJson, title: 'Full analysis JSON', body: 'The complete saved analysis, exactly as the API returns it.', act: () => download(`${slug(trip)}.json`, JSON.stringify(trip, null, 2), 'application/json'), label: 'Download JSON' },
        ].map(({ icon: Icon, title, body, act, label }) => (
          <Card key={title} className="card-hover glass-border p-5">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-[#22d3ee] to-[#0284c7] text-white"><Icon size={19} /></div>
            <div className="mt-3 font-bold">{title}</div>
            <p className="mt-1 text-[13px] text-ink-soft">{body}</p>
            <button onClick={act} className="btn-secondary mt-4 !py-2"><Download size={15} /> {label}</button>
          </Card>
        ))}
      </div>

      <Card className="print-sheet">
        <div className="border-b border-line p-6">
          <div className="label">Trip weather brief · generated {fmtDateTime(new Date().toISOString())}</div>
          <h2 className="mt-2 text-2xl font-extrabold">{trip.origin_label} → {trip.destination_label}</h2>
          <div className="mt-1 text-[13px] text-ink-soft">Departs {fmtDateTime(trip.departure_at)} · {fmtLbs(trip.load_lbs)} · checkpoints every {trip.interval_miles} mi · routing: {routingLabel(trip.routing_source, true)} · weather: live Open-Meteo forecast</div>
        </div>
        <div className="space-y-6 p-6">
          <section>
            <div className="label">Decision · {OUTCOME[trip.outcome]}</div>
            <p className="mt-1 text-lg font-bold">{trip.recommendation.headline}</p>
            <p className="mt-1 text-[13px] text-ink-soft">{trip.recommendation.explanation}</p>
          </section>
          <section>
            <CardHeader title="Routes" subtitle="In ranked order" />
            <table className="mt-2 w-full text-[13px]">
              <thead><tr className="border-b border-line text-left text-ink-soft">{['Rank', 'Route', 'Status', 'Worst', 'Severe mi', 'High mi', 'Avg risk', 'Distance', 'Time'].map((h) => <th key={h} className="py-2 pr-3 font-semibold">{h}</th>)}</tr></thead>
              <tbody>{routes.map((r) => (
                <tr key={r.id} className="border-b border-line/60">
                  <td className="py-2 pr-3 font-bold">{r.rank}</td>
                  <td className="py-2 pr-3"><span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: routeColor(r.index) }} />{routeLetter(r.index)} · {r.name}{r.is_recommended ? ' ★' : ''}</span></td>
                  <td className="py-2 pr-3"><StatusPill status={r.status} /></td>
                  <td className="py-2 pr-3"><RiskBadge size="sm" level={r.max_risk_label} /></td>
                  <td className="py-2 pr-3 tabular">{r.severe_miles.toFixed(1)}</td>
                  <td className="py-2 pr-3 tabular">{r.high_miles.toFixed(1)}</td>
                  <td className="py-2 pr-3 tabular">{fmtNum(r.average_risk, 2)}</td>
                  <td className="py-2 pr-3 tabular">{fmtMiles(r.distance_miles)}</td>
                  <td className="py-2 pr-3 tabular">{fmtDuration(r.duration_seconds)}</td>
                </tr>))}</tbody>
            </table>
          </section>
          <section>
            <div className="label">Hazards at HIGH or worse</div>
            {hazards.length === 0 ? <p className="mt-1 text-[13px] text-ink-soft">None on any route at arrival time.</p> : (
              <ul className="mt-2 space-y-1.5 text-[13px]">{hazards.map(({ r, c }) => (
                <li key={c.id} className="flex flex-wrap items-center gap-2"><RiskBadge size="sm" level={LEVELS[(c.risk.overall_level ?? 1) - 1]} />
                  <b>Route {routeLetter(r.index)}, mile {Math.round(c.distance_miles)}</b><span className="text-ink-soft">({fmtDateTime(c.eta)}) — {c.risk.explanation}</span></li>
              ))}</ul>)}
          </section>
          {trip.warnings.length > 0 && <section><div className="label">Notices</div><ul className="mt-1 space-y-1 text-[13px] text-ink-soft">{trip.warnings.map((w, i) => <li key={i}>• {w}</li>)}</ul></section>}
          <p className="border-t border-line pt-4 text-[12px] text-ink-soft">Weather information supports, and does not replace, the driver's judgement and official warnings.</p>
        </div>
      </Card>
    </>
  )
}

export default function Reports() {
  return <TripScope base="/app/reports" title="Reports & Export" subtitle="Share an analysis: printable brief, CSV of checkpoints, or the full JSON.">{(t) => <Body trip={t} />}</TripScope>
}
