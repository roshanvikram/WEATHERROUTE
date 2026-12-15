import { Calculator, CheckCircle2, Database, Loader2, Satellite, SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'
import { Card, CardHeader, ErrorBanner, PageHeader, RiskBadge, SourceBadge } from '../components/ui'
import { useApp } from '../hooks/AppContext'
import { api } from '../lib/api'
import type { RiskLabel } from '../lib/types'

const TABLES: [string, string][] = [['wind_mph', 'Wind (sustained, mph)'], ['rain_in_hr', 'Rain (in/hr)'], ['snow_in_hr', 'Snow (in/hr)'], ['load_rules', 'Truck load rules']]

function Calculator_() {
  const [v, setV] = useState({ wind: '30', rain: '0', snow: '0', load: '42000' })
  const [res, setRes] = useState<Awaited<ReturnType<typeof api.evaluateRisk>> | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const num = (s: string) => (s.trim() === '' ? null : Number(s))
  const run = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setErr(null)
    try { setRes(await api.evaluateRisk({ wind_mph: num(v.wind), rain_in_hr: num(v.rain), snow_in_hr: num(v.snow), load_lbs: Number(v.load) || 0 })) }
    catch (x) { setErr((x as Error).message); setRes(null) } finally { setBusy(false) }
  }
  return (
    <Card>
      <CardHeader title="Risk calculator" subtitle="Check how the engine classifies any conditions — the same code that scores your routes" icon={<Calculator size={18} />} />
      <form onSubmit={run} className="grid gap-4 p-5 sm:grid-cols-4">
        {([['wind', 'Wind mph'], ['rain', 'Rain in/hr'], ['snow', 'Snow in/hr'], ['load', 'Load lb']] as const).map(([k, l]) => (
          <label key={k} className="text-sm font-semibold">{l}
            <input className="input mt-1.5 tabular" inputMode="decimal" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
          </label>
        ))}
        <div className="sm:col-span-4"><button className="btn-primary" disabled={busy}>{busy && <Loader2 size={15} className="animate-spin" />} Classify</button></div>
      </form>
      {err && <div className="px-5 pb-5"><ErrorBanner message={err} /></div>}
      {res && (
        <div className="border-t border-line p-5">
          <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">Overall:</span><RiskBadge level={res.overall as RiskLabel} />
            <span className="ml-3 text-[13px] text-ink-soft">Wind <RiskBadge size="sm" level={res.wind as RiskLabel} /> Rain <RiskBadge size="sm" level={res.rain as RiskLabel} /> Snow <RiskBadge size="sm" level={res.snow as RiskLabel} /> Load {res.load ? <RiskBadge size="sm" level={res.load as RiskLabel} /> : '—'}</span></div>
          <p className="mt-3 text-[13px]">{res.explanation}</p>
          <p className="mt-1 text-[13px] text-ink-soft">{res.advice}</p>
        </div>
      )}
    </Card>
  )
}

export default function Settings() {
  const { config, configError, prefs, setPrefs } = useApp()
  const [saved, setSaved] = useState(false)
  const [load, setLoad] = useState(String(prefs.defaultLoad))
  const [interval, setInterval_] = useState(prefs.defaultInterval)
  const save = () => {
    const n = Math.max(0, Math.min(100000, Math.round(Number(load) || 0)))
    setPrefs({ defaultLoad: n, defaultInterval: interval }); setLoad(String(n)); setSaved(true)
    window.setTimeout(() => setSaved(false), 2000)
  }
  return (
    <div className="space-y-6">
      <PageHeader title="Settings" subtitle="Planning defaults, data sources and the exact rules behind every risk rating." />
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
              <div className="flex items-center justify-between px-5 py-3"><dt className="flex items-center gap-1.5"><Database size={14} /> Historical dataset</dt><dd className="text-ink-soft">Analytics only — never a route forecast</dd></div>
            </dl>
          ) : <div className="p-5"><div className="skeleton h-32" /></div>}
          {config?.routing.is_demo && (
            <p className="border-t border-line px-5 py-3 text-[13px] text-ink-soft">Demo routing draws three synthetic corridors between the real origin and destination. Set <code className="rounded bg-navy-50 px-1">MAPBOX_ACCESS_TOKEN</code> on the server for real road routes.</p>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader title="Risk thresholds" subtitle="Applied exactly as specified. The most dangerous applicable level wins at each checkpoint." />
        <div className="grid gap-px bg-line md:grid-cols-2 xl:grid-cols-4">
          {TABLES.map(([key, title]) => (
            <div key={key} className="bg-white p-5">
              <div className="label mb-3">{title}</div>
              <ul className="space-y-2">
                {((config?.risk_thresholds[key] as { level: string; rule: string }[]) ?? []).map((r, i) => (
                  <li key={i} className="flex items-center justify-between gap-2 text-[13px]"><span>{r.rule}</span><RiskBadge level={r.level as RiskLabel} size="sm" /></li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        {config && <p className="border-t border-line px-5 py-3 text-[13px] text-ink-soft"><b className="text-ink">Boundaries.</b> {config.risk_thresholds.boundary_policy as string} Wind bands use sustained 10 m wind; gusts are displayed alongside.</p>}
      </Card>

      <Calculator_ />
    </div>
  )
}
