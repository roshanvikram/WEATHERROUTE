import { motion } from 'framer-motion'
import { Calculator, CloudRain, Gauge, Snowflake, Wind } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Card, CardHeader, ErrorBanner, PageHeader, RiskBadge } from '../../components/ui'
import { api } from '../../lib/api'
import { RISK } from '../../lib/risk'
import type { RiskLabel } from '../../lib/types'

type Res = Awaited<ReturnType<typeof api.evaluateRisk>>
// Display-only band edges for the scales (the rating itself always comes from the server).
const SCALES = {
  wind: { max: 70, step: 0.5, unit: 'mph', icon: Wind, label: 'Sustained wind', cuts: [25, 35, 45, 55] },
  rain: { max: 1.5, step: 0.01, unit: 'in/hr', icon: CloudRain, label: 'Rain', cuts: [0.1, 0.25, 0.5, 1.0] },
  snow: { max: 4, step: 0.05, unit: 'in/hr', icon: Snowflake, label: 'Snow', cuts: [0.5, 1, 2, 3] },
  load: { max: 80000, step: 500, unit: 'lb', icon: Gauge, label: 'Truck load', cuts: [30000, 40000] },
} as const
const BAND_COLORS = [RISK.LOW.color, RISK.MODERATE.color, RISK.HIGH.color, RISK.SEVERE.color, RISK['NO TRAVEL'].color]

function Scale({ k, value, onChange, level }: { k: keyof typeof SCALES; value: number; onChange: (v: number) => void; level: string | null }) {
  const s = SCALES[k]
  const Icon = s.icon
  const edges = [0, ...s.cuts, s.max]
  return (
    <div className="rounded-2xl border border-white/80 bg-white/50 p-4">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2 text-sm font-bold"><Icon size={16} className="text-[#0891b2]" />{s.label}</span>
        <span className="flex items-center gap-2"><input type="number" className="input !w-28 !py-1.5 text-right tabular" min={0} max={s.max} step={s.step}
          value={value} onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))} aria-label={`${s.label} value`} />
          <span className="w-10 text-[12px] text-ink-soft">{s.unit}</span></span>
      </div>
      <div className="relative mt-4">
        <div className="flex h-2 overflow-hidden rounded-full">
          {edges.slice(0, -1).map((e, i) => <span key={i} style={{ width: `${((edges[i + 1] - e) / s.max) * 100}%`, background: k === 'load' ? ['#cfeef7', '#9fdcee', '#5cc4e0'][i] : BAND_COLORS[i], opacity: 0.85 }} />)}
        </div>
        <input type="range" className="slider absolute inset-x-0 -top-1.5" min={0} max={s.max} step={s.step} value={Math.min(value, s.max)}
          onChange={(e) => onChange(Number(e.target.value))} aria-label={s.label} />
      </div>
      <div className="mt-2 flex justify-between text-[10px] text-ink-soft tabular">{edges.map((e) => <span key={e}>{e.toLocaleString()}</span>)}</div>
      {level && k !== 'load' && <div className="mt-2"><RiskBadge size="sm" level={level as RiskLabel} /></div>}
    </div>
  )
}

export default function RiskCalculator() {
  const [v, setV] = useState({ wind: 38, rain: 0.05, snow: 0, load: 42000 })
  const [res, setRes] = useState<Res | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    const t = setTimeout(() => {
      api.evaluateRisk({ wind_mph: v.wind, rain_in_hr: v.rain, snow_in_hr: v.snow, load_lbs: Math.round(v.load) })
        .then((r) => { setRes(r); setErr(null) }).catch((e) => setErr((e as Error).message))
    }, 220)
    return () => clearTimeout(t)
  }, [v])
  const overall = res?.overall as RiskLabel | null | undefined
  const color = overall ? RISK[overall].color : '#9aa4b5'
  return (
    <div className="space-y-6">
      <PageHeader title="Risk Calculator" subtitle="Drag the conditions and watch the live rating — computed by the same engine that scores your routes." />
      {err && <ErrorBanner message={err} />}
      <div className="grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <Card className="glass-border">
          <CardHeader icon={<Calculator size={18} />} title="Conditions" subtitle="Values are rounded to 0.01 mph and 0.001 in/hr before classification" />
          <div className="grid gap-4 p-5 md:grid-cols-2">
            {(Object.keys(SCALES) as (keyof typeof SCALES)[]).map((k) => (
              <Scale key={k} k={k} value={v[k]} onChange={(x) => setV({ ...v, [k]: x })} level={res ? (res as Record<string, unknown>)[k] as string | null : null} />
            ))}
          </div>
        </Card>
        <Card className="glass-border relative overflow-hidden">
          <motion.div aria-hidden className="absolute -right-24 -top-24 h-72 w-72 rounded-full blur-3xl" animate={{ background: `${color}55` }} transition={{ duration: 0.5 }} />
          <div className="relative p-6">
            <div className="label">Overall rating</div>
            <motion.div key={overall ?? 'none'} initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="mt-3 font-display text-5xl font-extrabold" style={{ color }}>
              {overall ?? '—'}
            </motion.div>
            {res && (
              <>
                <div className="mt-4 flex flex-wrap gap-2 text-[12px] text-ink-soft">
                  {(['wind', 'rain', 'snow', 'load'] as const).map((k) => <span key={k} className="flex items-center gap-1 capitalize">{k} {res[k] ? <RiskBadge size="sm" level={res[k] as RiskLabel} /> : '—'}</span>)}
                </div>
                <p className="mt-5 text-[14px]">{res.explanation}</p>
                <p className="mt-2 text-[13px] text-ink-soft">{res.advice}</p>
              </>
            )}
          </div>
        </Card>
      </div>
    </div>
  )
}
