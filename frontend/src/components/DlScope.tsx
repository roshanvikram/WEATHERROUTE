import { motion } from 'framer-motion'
import { BrainCircuit, Cpu, Loader2, MapPin, RefreshCw, Radio } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { dl, labMatches, useDl } from '../hooks/dlStore'
import { fmtDateTime } from '../lib/format'
import type { DlLab } from '../lib/types'
import LocationInput from './LocationInput'
import { Card, EmptyState, ErrorBanner, PageHeader, SourceBadge } from './ui'

const LIVE_MS = 15 * 60_000
const STEPS = ['Fetching 92 days of live hourly weather', 'Training the 5-member wind ensemble', 'Fitting the gust and hazard networks',
  'Training the autoencoders', 'Clustering weather regimes', 'Scoring the 16-day forecast']

function Training() {
  const [i, setI] = useState(0)
  useEffect(() => { const t = setInterval(() => setI((x) => Math.min(x + 1, STEPS.length - 1)), 700); return () => clearInterval(t) }, [])
  return (
    <Card className="glass-border relative overflow-hidden p-8">
      <div aria-hidden className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-[#22d3ee]/25 blur-3xl animate-drift-a" />
      <div className="relative flex flex-col items-center text-center">
        <div className="relative grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-[#0ea5e9] to-[#14b8a6] text-white shadow-[0_12px_30px_-10px_rgba(14,165,233,0.8)]">
          <BrainCircuit size={30} />
          <span className="absolute inset-0 rounded-2xl ring-4 ring-[#22d3ee]/30 animate-ping-soft" />
        </div>
        <h3 className="mt-4 text-lg font-bold">Training neural networks on live data</h3>
        <p className="mt-1 text-sm text-ink-soft">Models train from scratch for this exact location. This takes a few seconds.</p>
        <ol className="mt-5 grid w-full max-w-md gap-1.5 text-left text-[13px]">
          {STEPS.map((s, k) => (
            <li key={s} className={`flex items-center gap-2 rounded-lg px-3 py-1.5 transition ${k < i ? 'text-ink' : k === i ? 'bg-white/70 font-semibold text-ink ring-1 ring-line' : 'text-ink-soft/60'}`}>
              {k < i ? <span className="h-2 w-2 rounded-full bg-[#14b8a6]" /> : k === i ? <Loader2 size={13} className="animate-spin text-[#0ea5e9]" /> : <span className="h-2 w-2 rounded-full bg-line" />}
              {s}
            </li>
          ))}
        </ol>
      </div>
    </Card>
  )
}

/** Frame for every deep-learning page: location + load, live retraining, and the shared result. */
export default function DlScope({ title, subtitle, icon, children }: { title: string; subtitle: string; icon: ReactNode; children: (lab: DlLab) => ReactNode }) {
  const s = useDl()
  const ready = labMatches(s)
  useEffect(() => { if (s.place && !ready && !s.loading && !s.error) dl.train() }, [s.place, ready, s.loading, s.error])
  useEffect(() => {
    if (!s.live || !s.place) return
    const t = setInterval(() => dl.train(true), LIVE_MS)
    return () => clearInterval(t)
  }, [s.live, s.place])

  return (
    <div className="space-y-6">
      <PageHeader title={title} subtitle={subtitle}
        eyebrow={<div className="flex flex-wrap gap-1.5"><span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0ea5e9] to-[#14b8a6] px-2.5 py-1 text-xs font-semibold text-white">{icon} Deep learning</span><SourceBadge demo={false} label="Trained on live Open-Meteo" /></div>} />
      <Card className="glass-border p-5">
        <div className="grid items-end gap-4 md:grid-cols-[1fr_180px_auto_auto]">
          <LocationInput label="Location" value={s.place} onChange={dl.setPlace} placeholder="City, yard or stop" icon={<MapPin size={16} />} />
          <label className="text-sm font-semibold">Load (lb)
            <input className="input mt-1.5 tabular" inputMode="numeric" defaultValue={s.load || ''} placeholder="0"
              onBlur={(e) => dl.setLoad(Math.min(100000, Number(e.target.value.replace(/[^\d]/g, '')) || 0))}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
          </label>
          <button onClick={() => dl.setLive(!s.live)} aria-pressed={s.live}
            className={`btn h-[46px] ${s.live ? 'bg-[#e6faf6] text-[#0f766e] ring-1 ring-[#14b8a6]/40' : 'btn-secondary'}`} title="Retrain on fresh data every 15 minutes">
            <Radio size={15} className={s.live ? 'animate-pulse' : ''} /> {s.live ? 'Live' : 'Paused'}
          </button>
          <button className="btn-primary h-[46px]" disabled={!s.place || s.loading} onClick={() => dl.train(true)}>
            {s.loading ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />} Retrain
          </button>
        </div>
        {ready && s.lab && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-line pt-3 text-[12.5px] text-ink-soft">
            <span className="flex items-center gap-1.5"><Cpu size={13} className="text-[#0ea5e9]" /><b className="text-ink">{s.lab.models.length} networks</b> trained in {s.lab.runtime_seconds}s{s.lab.cached ? ' (cached this hour)' : ''}</span>
            <span><b className="text-ink tabular">{s.lab.history_hours.toLocaleString()}</b> past hours · <b className="text-ink tabular">{s.lab.forecast_hours}</b> forecast hours</span>
            <span>Last {s.lab.validation_days} days held out for validation</span>
            <span>Data fetched {fmtDateTime(s.lab.fetched_at)}</span>
          </motion.div>
        )}
      </Card>
      {s.error && <ErrorBanner message={s.error} onRetry={() => dl.train(true)} />}
      {!s.place && <EmptyState icon={<BrainCircuit size={22} />} title="Choose a location to train on"
        body="The networks learn from the last 92 days of live hourly weather at that point and score its 16-day forecast. No bundled dataset is used." />}
      {s.place && s.loading && !ready && <Training />}
      {ready && s.lab && (
        <>
          {children(s.lab)}
          <p className="text-[12px] leading-relaxed text-ink-soft">{s.lab.data_note}</p>
        </>
      )}
    </div>
  )
}
