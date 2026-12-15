import { motion } from 'framer-motion'
import { CalendarClock } from 'lucide-react'
import { useMemo, useState } from 'react'
import { fmtDateTime } from '../../lib/format'
import { LEVELS, RISK, levelToLabel } from '../../lib/risk'
import type { Route, Trip } from '../../lib/types'
import { Card, CardHeader, RiskBadge } from '../ui'

const DELAYS = Array.from({ length: 13 }, (_, i) => i * 2) // 0..24 h in 2 h steps
const MAX_COLS = 24
const HOUR = 3_600_000

type Cell = { level: number | null; from: number; to: number }
type Row = { delay: number; cells: Cell[]; worst: number | null; missing: boolean }

/**
 * What-if grid: the risk each stretch of the route would have if the truck left later.
 * Built only from the hourly forecast stored with each checkpoint (no new data, no extrapolation):
 * for a delay d, a checkpoint reached at ETA uses the forecast hour ceil(ETA + d).
 * Cells with no forecast hour (beyond the stored window or the forecast horizon) show as "no data".
 */
export function buildDepartureWindow(route: Route): { rows: Row[]; cols: number } {
  const cps = route.checkpoints
  if (!cps.length) return { rows: [], cols: 0 }
  const cols = Math.min(MAX_COLS, cps.length)
  const total = route.distance_miles || cps[cps.length - 1].distance_miles || 1
  const binOf = (miles: number) => Math.min(cols - 1, Math.floor((miles / total) * cols))
  const rows: Row[] = DELAYS.map((delay) => {
    const cells: Cell[] = Array.from({ length: cols }, (_, i) => ({ level: null, from: (i * total) / cols, to: ((i + 1) * total) / cols }))
    let missing = false
    for (const cp of cps) {
      const s = cp.hourly_series
      const b = binOf(cp.distance_miles)
      if (!s?.length) { missing = true; continue }
      const t0 = Date.parse(s[0].t)
      const idx = Math.ceil((Date.parse(cp.eta) - t0) / HOUR + delay - 1e-9)
      const lvl = idx >= 0 && idx < s.length ? s[idx].level : null
      if (lvl == null) { missing = true; continue }
      cells[b].level = Math.max(cells[b].level ?? 0, lvl)
    }
    // Bins with no checkpoint inherit nothing: they stay "no data" rather than being invented.
    // They are a layout gap (two checkpoints fell into one mile column), not a missing forecast, so they do
    // not make the row incomplete: completeness depends only on every checkpoint having a forecast hour.
    const worst = cells.reduce<number | null>((m, c) => (c.level == null ? m : Math.max(m ?? 0, c.level)), null)
    return { delay, cells, worst, missing }
  })
  return { rows, cols }
}

export default function DepartureWindow({ trip, route }: { trip: Trip; route: Route }) {
  const { rows, cols } = useMemo(() => buildDepartureWindow(route), [route])
  const [hover, setHover] = useState<{ r: number; c: number } | null>(null)
  if (!rows.length) return null
  const complete = rows.filter((r) => !r.missing && r.worst != null)
  const best = complete.reduce<Row | null>((b, r) => (!b || (r.worst! < b.worst!) ? r : b), null)
  const now = rows[0]
  const dep = Date.parse(trip.departure_at)
  const h = hover ? rows[hover.r].cells[hover.c] : null

  return (
    <Card>
      <CardHeader icon={<CalendarClock size={18} />} title="Departure window"
        subtitle={`Worst risk along each stretch of Route ${String.fromCharCode(65 + route.index)} if you leave later — from the stored hourly forecast`}
        action={best && now.worst != null && best.delay !== 0 && best.worst! < now.worst ? (
          <div className="hidden rounded-xl bg-[#e8f7eb] px-3 py-2 text-right text-[12px] text-[#067a18] ring-1 ring-[#0aac23]/25 md:block">
            Leaving <b>+{best.delay} h</b> lowers the worst level to <b>{levelToLabel(best.worst)}</b>
          </div>
        ) : null} />
      <div className="overflow-x-auto p-5">
        <div className="min-w-[640px]">
          <div className="grid items-center gap-x-3 gap-y-1" style={{ gridTemplateColumns: '92px 1fr 96px' }}>
            <div className="label">Leave at</div>
            <div className="flex justify-between text-[11px] text-ink-soft"><span>Origin</span><span>Route mile →</span><span>Destination</span></div>
            <div className="label text-right">Worst</div>
            {rows.map((r, ri) => (
              <Row key={r.delay} r={r} ri={ri} cols={cols} dep={dep} isBest={best?.delay === r.delay} onHover={setHover} hover={hover} />
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink-soft">
              {LEVELS.map((l) => <span key={l} className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-[3px]" style={{ background: RISK[l].color }} />{l}</span>)}
              <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-[3px] border border-dashed border-[#9aa4b5] bg-[#eef1f5]" />No data</span>
            </div>
            <div className="min-h-[20px] text-[12px] text-ink tabular" aria-live="polite">
              {hover && h ? <>Leave +{rows[hover.r].delay} h · miles {Math.round(h.from)}–{Math.round(h.to)} · <b>{levelToLabel(h.level) === 'UNKNOWN' ? 'no data' : levelToLabel(h.level)}</b></> : <span className="text-ink-soft">Hover a cell for details</span>}
            </div>
          </div>
          <p className="mt-3 text-[12px] text-ink-soft">
            Uses hour-stamped forecast values (precipitation is the preceding-hour total), so the first row can differ slightly from the checkpoint ratings, which interpolate wind between hours.
            Re-run the analysis with the new departure time for exact ratings.
          </p>
        </div>
      </div>
    </Card>
  )
}

function Row({ r, ri, cols, dep, isBest, onHover, hover }: { r: Row; ri: number; cols: number; dep: number; isBest: boolean; onHover: (v: { r: number; c: number } | null) => void; hover: { r: number; c: number } | null }) {
  return (
    <>
      <div className={`text-[12px] tabular ${ri === 0 ? 'font-bold text-ink' : 'text-ink-soft'}`}>
        {ri === 0 ? 'Planned' : `+${r.delay} h`}
        <div className="text-[10px] font-normal text-ink-soft/80">{fmtDateTime(new Date(dep + r.delay * HOUR).toISOString(), { month: undefined, day: undefined, weekday: 'short' })}</div>
      </div>
      <div className={`grid gap-[3px] rounded-lg p-[3px] ${isBest ? 'ring-2 ring-[#0aac23]/50' : ri === 0 ? 'ring-2 ring-[#0ea5e9]/40' : ''}`}
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }} onMouseLeave={() => onHover(null)}>
        {r.cells.map((c, ci) => {
          const label = levelToLabel(c.level)
          const active = hover?.r === ri && hover?.c === ci
          return (
            <motion.span key={ci} role="img" aria-label={`Leave +${r.delay} h, miles ${Math.round(c.from)} to ${Math.round(c.to)}: ${label === 'UNKNOWN' ? 'no data' : label}`}
              onMouseEnter={() => onHover({ r: ri, c: ci })}
              initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: active ? 1.18 : 1 }} transition={{ delay: active ? 0 : (ri + ci) * 0.008, duration: 0.25 }}
              className={`h-6 rounded-[5px] ${c.level == null ? 'border border-dashed border-[#c5ccd8] bg-[#eef1f5]' : ''} ${active ? 'z-10 shadow-md ring-2 ring-white' : ''}`}
              style={c.level == null ? undefined : { background: RISK[label].color, opacity: label === 'LOW' ? 0.55 : 1 }} />
          )
        })}
      </div>
      <div className="flex justify-end">
        {r.worst == null ? <span className="text-[11px] text-ink-soft">No data</span> : (
          <span className="flex flex-col items-end gap-0.5">
            <RiskBadge level={levelToLabel(r.worst) as never} size="sm" />
            {r.missing && <span className="text-[10px] text-ink-soft" title="Part of this row has no forecast, so the worst level may be higher">partial</span>}
          </span>
        )}
      </div>
    </>
  )
}
