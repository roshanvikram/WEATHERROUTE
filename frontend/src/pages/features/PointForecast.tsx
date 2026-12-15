import { CloudRain, Loader2, MapPin, Snowflake, Thermometer, Wind } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import LocationInput from '../../components/LocationInput'
import { Card, CardHeader, EmptyState, ErrorBanner, PageHeader, RiskBadge, SourceBadge, Stat } from '../../components/ui'
import { useApp } from '../../hooks/AppContext'
import { api } from '../../lib/api'
import { fmtDateTime, fmtNum, fmtTime } from '../../lib/format'
import { RISK, levelToLabel } from '../../lib/risk'
import type { Place, PointForecast as PF, RiskLabel } from '../../lib/types'

const axis = { tick: { fontSize: 11, fill: '#55627a' }, tickLine: false, axisLine: false }
const tip = { contentStyle: { borderRadius: 12, border: '1px solid #e3e8f0', fontSize: 12 } }

export default function PointForecast() {
  const { prefs } = useApp()
  const [place, setPlace] = useState<Place | null>(null)
  const [load, setLoad] = useState(String(prefs.defaultLoad))
  const [data, setData] = useState<PF | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const run = async () => {
    if (!place) return
    setBusy(true); setErr(null)
    try { setData(await api.pointForecast(place.latitude, place.longitude, Math.min(100000, Number(load) || 0), 48)) }
    catch (e) { setErr((e as Error).message); setData(null) } finally { setBusy(false) }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (place) run() }, [place])

  const now = data?.series[0]
  const series = data?.series.map((s) => ({ ...s, label: fmtTime(s.t) })) ?? []
  const lvl = (n: number | null) => (n == null ? null : (levelToLabel(n) as RiskLabel))

  return (
    <div className="space-y-6">
      <PageHeader title="Point Forecast" subtitle="Live 48-hour forecast for any place, rated for your load — before you even plan a route."
        eyebrow={<SourceBadge demo={false} label="Live Open-Meteo forecast" />} />
      <Card className="glass-border p-5">
        <div className="grid items-end gap-4 md:grid-cols-[1fr_200px_auto]">
          <LocationInput label="Location" value={place} onChange={setPlace} placeholder="City, yard or stop" icon={<MapPin size={16} />} />
          <label className="text-sm font-semibold">Load (lb)
            <input className="input mt-1.5 tabular" inputMode="numeric" value={load} onChange={(e) => setLoad(e.target.value.replace(/[^\d]/g, ''))} onBlur={() => place && run()} />
          </label>
          <button className="btn-primary h-[46px]" disabled={!place || busy} onClick={run}>{busy && <Loader2 size={15} className="animate-spin" />} Get forecast</button>
        </div>
      </Card>
      {err && <ErrorBanner message={err} onRetry={run} />}
      {!data && !err && <EmptyState icon={<MapPin size={22} />} title="Pick a location" body="Search for a place to see wind, rain, snow and the hour-by-hour risk for your truck." />}
      {data && now && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Wind now" value={fmtNum(now.wind_mph, 0, 'mph')} hint={`Gusts ${fmtNum(now.gust_mph, 0, 'mph')}`} icon={<Wind size={16} />} />
            <Stat label="Rain now" value={fmtNum(now.rain_in_hr, 2)} hint="in/hr (rain + showers)" icon={<CloudRain size={16} />} />
            <Stat label="Snow now" value={fmtNum(now.snow_in_hr, 2)} hint="in/hr" icon={<Snowflake size={16} />} />
            <Stat label="Temperature" value={fmtNum(now.temperature_f, 0, '°F')} hint={`Issued ${fmtDateTime(data.issued_at)}`} icon={<Thermometer size={16} />} />
          </div>
          <Card>
            <CardHeader title="Hour-by-hour risk" subtitle={`${place?.label} · ${Number(load).toLocaleString()} lb · next ${data.hours} hours`}
              action={data.worst && <div className="text-right text-[12px]"><div className="text-ink-soft">Worst</div><div className="flex items-center gap-2"><RiskBadge size="sm" level={lvl(data.worst.level)} /><span className="tabular">{fmtDateTime(data.worst.t)}</span></div></div>} />
            <div className="p-5">
              <div className="grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${series.length}, minmax(0,1fr))` }}>
                {series.map((s) => {
                  const l = levelToLabel(s.level)
                  return <span key={s.t} title={`${fmtDateTime(s.t)} · ${l === 'UNKNOWN' ? 'no data' : l}`} className={`h-9 rounded-[4px] ${s.level == null ? 'border border-dashed border-[#c5ccd8] bg-[#eef1f5]' : ''}`} style={s.level == null ? undefined : { background: RISK[l].color, opacity: l === 'LOW' ? 0.5 : 1 }} />
                })}
              </div>
              <div className="mt-2 flex justify-between text-[11px] text-ink-soft tabular">{[0, 12, 24, 36, 48].filter((h) => h < series.length).map((h) => <span key={h}>{h === 0 ? 'Now' : `+${h} h`}</span>)}</div>
            </div>
          </Card>
          <div className="grid gap-6 xl:grid-cols-2">
            <Card>
              <CardHeader title="Wind" subtitle="Sustained (solid) and gusts (dashed), mph · bands at 25 / 35 / 45 / 55" />
              <div className="h-[260px] p-4"><ResponsiveContainer>
                <LineChart data={series} margin={{ left: -10, right: 10, top: 8 }}>
                  <CartesianGrid vertical={false} stroke="#e7edf3" /><XAxis dataKey="label" {...axis} interval={5} /><YAxis {...axis} domain={[0, (m: number) => Math.max(40, Math.ceil(m / 10) * 10)]} />
                  <Tooltip {...tip} formatter={(v, n) => [v == null ? 'no data' : `${Number(v).toFixed(1)} mph`, n]} />
                  {[25, 35, 45, 55].map((y, i) => <ReferenceLine key={y} y={y} stroke={RISK[(['MODERATE', 'HIGH', 'SEVERE', 'NO TRAVEL'] as const)[i]].color} strokeDasharray="4 4" ifOverflow="hidden" />)}
                  <Line dataKey="gust_mph" name="Gusts" stroke="#9aa4b5" strokeDasharray="5 4" strokeWidth={2} dot={false} />
                  <Line dataKey="wind_mph" name="Sustained" stroke="#0891b2" strokeWidth={2.5} dot={false} />
                </LineChart></ResponsiveContainer></div>
            </Card>
            <div className="grid gap-6">
              {(['rain_in_hr', 'snow_in_hr'] as const).map((k) => (
                <Card key={k}>
                  <CardHeader title={k === 'rain_in_hr' ? 'Rain' : 'Snowfall'} subtitle="in/hr, preceding-hour totals" />
                  <div className="h-[110px] p-3"><ResponsiveContainer>
                    <BarChart data={series} margin={{ left: -10, right: 10 }}><CartesianGrid vertical={false} stroke="#e7edf3" />
                      <XAxis dataKey="label" {...axis} interval={5} /><YAxis {...axis} domain={[0, (m: number) => Math.max(k === 'rain_in_hr' ? 0.1 : 0.5, m)]} tickFormatter={(v) => Number(v).toFixed(2)} />
                      <Tooltip {...tip} formatter={(v) => (v == null ? 'no data' : `${Number(v).toFixed(3)} in/hr`)} />
                      <Bar dataKey={k} fill={k === 'rain_in_hr' ? '#0284c7' : '#7dd3fc'} radius={[3, 3, 0, 0]} />
                    </BarChart></ResponsiveContainer></div>
                </Card>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
