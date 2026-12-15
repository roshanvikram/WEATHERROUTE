import { AlertTriangle, BellRing, CheckCircle2, CloudOff, Info } from 'lucide-react'
import { useMemo, useState } from 'react'
import TripScope from '../../components/TripScope'
import { Card, EmptyState, RiskBadge } from '../../components/ui'
import { fmtDateTime, fmtNum } from '../../lib/format'
import { LEVELS, RISK, routeColor, routeLetter } from '../../lib/risk'
import type { Checkpoint, Route, Trip } from '../../lib/types'

type Alert = { route: Route; cp: Checkpoint; level: number }

function Body({ trip }: { trip: Trip }) {
  const [min, setMin] = useState(2)
  const [only, setOnly] = useState<number | 'all'>('all')
  const all = useMemo<Alert[]>(() => trip.routes.flatMap((route) => route.checkpoints
    .filter((cp) => (cp.risk.overall_level ?? 0) >= 2)
    .map((cp) => ({ route, cp, level: cp.risk.overall_level! }))), [trip])
  const gaps = trip.routes.flatMap((route) => route.checkpoints.filter((c) => c.data_status !== 'ok').map((cp) => ({ route, cp })))
  const shown = all.filter((a) => a.level >= min && (only === 'all' || a.route.index === only))
    .sort((a, b) => b.level - a.level || a.route.index - b.route.index || a.cp.distance_miles - b.cp.distance_miles)
  const counts = LEVELS.slice(1).map((l, i) => ({ l, n: all.filter((a) => a.level === i + 2).length }))

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {counts.map(({ l, n }) => (
          <button key={l} onClick={() => setMin(LEVELS.indexOf(l) + 1)}
            className={`card card-hover p-4 text-left ${min === LEVELS.indexOf(l) + 1 ? 'ring-2 ring-[#0891b2]/40' : ''}`}>
            <RiskBadge size="sm" level={l} />
            <div className="mt-2 font-display text-3xl font-extrabold tabular">{n}</div>
            <div className="text-[12px] text-ink-soft">checkpoint{n === 1 ? '' : 's'} at {l}{l !== 'NO TRAVEL' ? '' : ''}</div>
          </button>
        ))}
        <div className="card p-4">
          <span className="inline-flex items-center gap-1 rounded-full bg-[#eef1f5] px-2 py-0.5 text-[11px] font-semibold text-[#55627a]"><CloudOff size={12} /> No data</span>
          <div className="mt-2 font-display text-3xl font-extrabold tabular">{gaps.length}</div>
          <div className="text-[12px] text-ink-soft">checkpoints without a full forecast</div>
        </div>
      </div>

      {trip.warnings.length > 0 && (
        <Card className="p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-bold"><Info size={16} className="text-[#0891b2]" /> Analysis notices</div>
          <ul className="space-y-1 text-[13px] text-ink-soft">{trip.warnings.map((w, i) => <li key={i}>• {w}</li>)}</ul>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <span className="label mr-1">Show</span>
        {LEVELS.slice(1).map((l, i) => (
          <button key={l} onClick={() => setMin(i + 2)} className={`btn !px-3 !py-1.5 text-xs ${min === i + 2 ? 'bg-[#03121a] text-white' : 'glass border border-white'}`}>{l}+</button>
        ))}
        <span className="mx-2 h-5 w-px bg-line" />
        <button onClick={() => setOnly('all')} className={`btn !px-3 !py-1.5 text-xs ${only === 'all' ? 'bg-[#03121a] text-white' : 'glass border border-white'}`}>All routes</button>
        {[...trip.routes].sort((a, b) => a.index - b.index).map((r) => (
          <button key={r.id} onClick={() => setOnly(r.index)} className={`btn !px-3 !py-1.5 text-xs ${only === r.index ? 'bg-[#03121a] text-white' : 'glass border border-white'}`}>
            <span className="h-2 w-2 rounded-full" style={{ background: routeColor(r.index) }} />Route {routeLetter(r.index)}</button>
        ))}
      </div>

      {shown.length === 0 ? (
        <EmptyState icon={<CheckCircle2 size={22} />} title="No alerts at this level"
          body={all.length === 0 ? 'Every rated checkpoint on every route is LOW at arrival time.' : 'Lower the threshold to see milder conditions.'} />
      ) : (
        <div className="space-y-3">
          {shown.map(({ route, cp, level }) => {
            const l = LEVELS[level - 1]
            return (
              <Card key={cp.id} className="overflow-hidden">
                <div className="flex">
                  <div className="w-1.5 shrink-0" style={{ background: RISK[l].color }} />
                  <div className="flex-1 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="grid h-9 w-9 place-items-center rounded-xl" style={{ background: `${RISK[l].color}22`, color: RISK[l].color }}>
                          {level >= 4 ? <BellRing size={18} /> : <AlertTriangle size={18} />}</div>
                        <div>
                          <div className="font-bold">Route {routeLetter(route.index)} · mile {Math.round(cp.distance_miles)}</div>
                          <div className="text-[12px] text-ink-soft">Arrive {fmtDateTime(cp.eta)} · {cp.latitude.toFixed(2)}, {cp.longitude.toFixed(2)}</div>
                        </div>
                      </div>
                      <RiskBadge level={l} />
                    </div>
                    <p className="mt-3 text-[13px]">{cp.risk.explanation}</p>
                    {cp.risk.advice && <p className="mt-1 text-[13px] text-ink-soft">{cp.risk.advice}</p>}
                    <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-ink-soft tabular">
                      <span>Wind {fmtNum(cp.wind_mph, 1, 'mph')}</span><span>Gusts {fmtNum(cp.gust_mph, 1, 'mph')}</span>
                      <span>Rain {fmtNum(cp.rain_in_hr, 3, 'in/hr')}</span><span>Snow {fmtNum(cp.snow_in_hr, 3, 'in/hr')}</span>
                      <span>Governing: {cp.risk.governing_factors.join(', ') || '—'}</span>
                    </div>
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      )}
    </>
  )
}

export default function HazardAlerts() {
  return <TripScope base="/app/alerts" title="Hazard Alerts" subtitle="Every checkpoint at MODERATE or worse, with the reason and what to do.">{(t) => <Body trip={t} />}</TripScope>
}
