import { CloudRain, Gauge, ShieldCheck, Snowflake, Wind } from 'lucide-react'
import { Card, CardHeader, ErrorBanner, PageHeader, RiskBadge, Skeleton } from '../../components/ui'
import { useApp } from '../../hooks/AppContext'
import type { RiskLabel } from '../../lib/types'

const TABLES = [
  { key: 'wind_mph', title: 'Wind (sustained, mph)', icon: Wind },
  { key: 'rain_in_hr', title: 'Rain (in/hr)', icon: CloudRain },
  { key: 'snow_in_hr', title: 'Snow (in/hr)', icon: Snowflake },
  { key: 'load_rules', title: 'Truck load rules', icon: Gauge },
]

export default function Thresholds() {
  const { config, configError } = useApp()
  return (
    <div className="space-y-6">
      <PageHeader title="Safety Thresholds" subtitle="The exact rules behind every rating, served by the API that applies them." />
      {configError && <ErrorBanner message={configError} />}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {TABLES.map(({ key, title, icon: Icon }) => (
          <Card key={key} className="glass-border p-5">
            <div className="flex items-center gap-2 font-bold"><span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-[#22d3ee] to-[#0284c7] text-white"><Icon size={16} /></span>{title}</div>
            {config ? (
              <ul className="mt-4 space-y-2.5">
                {((config.risk_thresholds[key] as { level: string; rule: string }[]) ?? []).map((r, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 text-[13px]"><span>{r.rule}</span><RiskBadge level={r.level as RiskLabel} size="sm" /></li>
                ))}
              </ul>
            ) : <Skeleton className="mt-4 h-40" />}
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader icon={<ShieldCheck size={18} />} title="How the rules combine" />
        <ol className="list-decimal space-y-2 p-5 pl-10 text-[14px]">
          <li>Wind, rain and snow are each placed in a band. Wind bands use sustained 10 m wind; gusts are shown beside every checkpoint but do not change the band.</li>
          <li>The truck-load rules are applied to the wind speed: 55 mph or more is NO TRAVEL at any load; 45–54 mph with more than 30,000 lb is NO TRAVEL; 35–44 mph with more than 40,000 lb is SEVERE.</li>
          <li>The most dangerous result is the checkpoint's rating, and the factors that produced it are named in the explanation.</li>
          <li>A route with any NO TRAVEL checkpoint is UNSAFE and is never recommended. If every route is unsafe, the outcome is “no safe route”.</li>
          <li>Missing forecasts are rated “no data” and make a route UNVERIFIED — they are never filled in.</li>
        </ol>
        {config && <p className="border-t border-line px-5 py-3 text-[13px] text-ink-soft"><b className="text-ink">Boundaries.</b> {config.risk_thresholds.boundary_policy as string}</p>}
      </Card>
    </div>
  )
}
