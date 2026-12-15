import { Bot, BrainCircuit, CheckCircle2, Satellite, SlidersHorizontal } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import type { AiStatus } from '../lib/types'
import { Card, CardHeader, ErrorBanner, PageHeader, SourceBadge } from '../components/ui'
import { useApp } from '../hooks/AppContext'


export default function Settings() {
  const { config, configError, prefs, setPrefs } = useApp()
  const [saved, setSaved] = useState(false)
  const [ai, setAi] = useState<AiStatus | null>(null)
  useEffect(() => { api.aiStatus().then(setAi).catch(() => setAi(null)) }, [])
  const [load, setLoad] = useState(String(prefs.defaultLoad))
  const [interval, setInterval_] = useState(prefs.defaultInterval)
  const save = () => {
    const n = Math.max(0, Math.min(100000, Math.round(Number(load) || 0)))
    setPrefs({ defaultLoad: n, defaultInterval: interval }); setLoad(String(n)); setSaved(true)
    window.setTimeout(() => setSaved(false), 2000)
  }
  return (
    <div className="space-y-6">
      <PageHeader title="Settings" subtitle="Planning defaults and the data sources in use." />
      {configError && <ErrorBanner message={configError} />}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Planning defaults" subtitle="Stored in this browser" icon={<SlidersHorizontal size={18} />} />
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <label className="text-sm font-semibold">Default load (lb)
              <input className="input mt-1.5 tabular" inputMode="numeric" value={load} onChange={(e) => setLoad(e.target.value.replace(/[^\d]/g, ''))} />
            </label>
            <label className="text-sm font-semibold">Default checkpoint interval
              <select className="input mt-1.5" value={interval} onChange={(e) => setInterval_(Number(e.target.value) as 10 | 25 | 50)}>
                {[10, 25, 50].map((v) => <option key={v} value={v}>{v} miles</option>)}
              </select>
            </label>
            <div className="flex items-center gap-3"><button className="btn-primary" onClick={save}>Save defaults</button>
              {saved && <span className="flex items-center gap-1 text-sm text-[#067a18]"><CheckCircle2 size={15} /> Saved</span>}</div>
          </div>
        </Card>
        <Card>
          <CardHeader title="Data sources" subtitle="What is live and what is demo, right now" icon={<Satellite size={18} />} />
          {config ? (
            <dl className="divide-y divide-line text-sm">
              <div className="flex items-center justify-between px-5 py-3"><dt>Routing &amp; geocoding</dt><dd className="flex items-center gap-2"><span className="text-ink-soft">{config.routing.provider}</span><SourceBadge demo={config.routing.is_demo} /></dd></div>
              <div className="flex items-center justify-between px-5 py-3"><dt>Weather</dt><dd className="flex items-center gap-2"><span className="text-ink-soft">{config.weather.provider}</span><SourceBadge demo={false} /></dd></div>
              <div className="flex items-center justify-between px-5 py-3"><dt>Forecast horizon</dt><dd className="text-ink-soft">{config.weather.forecast_days} days · until {new Date(config.weather.horizon_end).toLocaleString()}</dd></div>
              <div className="flex items-center justify-between px-5 py-3"><dt>Map tiles</dt><dd className="text-ink-soft">{config.map.mapbox_public_token ? 'Mapbox' : 'OpenStreetMap (no Mapbox token)'}</dd></div>
              <div className="flex items-center justify-between px-5 py-3"><dt className="flex items-center gap-1.5"><BrainCircuit size={14} /> Deep learning</dt><dd className="text-ink-soft">Trained on demand on live Open-Meteo (past 92 days)</dd></div>
              <div className="flex items-center justify-between px-5 py-3"><dt className="flex items-center gap-1.5"><Bot size={14} /> AI agents (Claude)</dt><dd className="flex items-center gap-2"><span className="text-ink-soft">{ai?.model ?? '—'}</span>
                {ai && (ai.configured ? <span className="rounded-full bg-[#e6faf6] px-2.5 py-1 text-xs font-semibold text-[#0f766e]">Connected</span> : <span className="rounded-full bg-[#fff6dd] px-2.5 py-1 text-xs font-semibold text-[#8a5a00]">No API key</span>)}</dd></div>
            </dl>
          ) : <div className="p-5"><div className="skeleton h-32" /></div>}
          {config?.routing.is_demo && (
            <p className="border-t border-line px-5 py-3 text-[13px] text-ink-soft">Demo routing draws three synthetic corridors between the real origin and destination. Set <code className="rounded bg-navy-50 px-1">MAPBOX_ACCESS_TOKEN</code> on the server for real road routes.</p>
          )}
        </Card>
      </div>

      <Card className="p-5 text-[14px]">
        The exact risk rules live on <Link to="/app/thresholds" className="font-semibold text-[#0891b2] hover:underline">Safety Thresholds</Link>; try any conditions in the <Link to="/app/calculator" className="font-semibold text-[#0891b2] hover:underline">Risk Calculator</Link>.
      </Card>
    </div>
  )
}
