import { Activity, BrainCircuit, CalendarSearch, CloudHail, Gauge, Layers, Microscope, ScanSearch, ShieldAlert, Sparkles, Wind } from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, ErrorBar, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer,
  Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis,
} from 'recharts'
import DlScope from '../../components/DlScope'
import { Card, CardHeader, RiskBadge, Stat } from '../../components/ui'
import { fmtDate, fmtDateTime, fmtNum, fmtTime } from '../../lib/format'
import { RISK, levelToLabel } from '../../lib/risk'
import type { DlLab, DlModel, RiskLabel } from '../../lib/types'

const axis = { tick: { fontSize: 11, fill: '#55627a' }, tickLine: false, axisLine: false }
const tip = { contentStyle: { borderRadius: 12, border: '1px solid #e3e8f0', fontSize: 12 } }
const C = { neural: '#0ea5e9', forecast: '#94a3b8', teal: '#14b8a6', ink: '#03121a', warn: '#f47230' }
const REGIME = ['#0ea5e9', '#14b8a6', '#f59e0b', '#8b5cf6', '#ef4444', '#64748b']
const pct = (v: number | null | undefined, d = 0) => (v == null ? '—' : `${(v * 100).toFixed(d)}%`)
const dayHour = (iso: string) => new Date(iso).toLocaleString('en-US', { weekday: 'short', hour: 'numeric' })

function Skill({ value, label = 'vs baseline' }: { value: number | null | undefined; label?: string }) {
  if (value == null) return <span className="text-ink-soft">—</span>
  const good = value > 0
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ${good ? 'bg-[#e6faf6] text-[#0f766e]' : 'bg-[#fdeaea] text-[#8f1b1c]'}`}>{good ? '+' : ''}{value.toFixed(1)}% {label}</span>
}

function Note({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl border border-[#fbb315]/40 bg-[#fff8e6] px-4 py-3 text-[13px] text-[#7a5200]">{children}</div>
}

function modelOf(lab: DlLab, key: string): DlModel | undefined { return lab.models.find((m) => m.key === key) }

function ModelFooter({ m }: { m?: DlModel }) {
  if (!m) return null
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line px-5 py-3 text-[12px] text-ink-soft">
      <span>Network <b className="text-ink tabular">{m.architecture}</b> ({m.head})</span>
      <span><b className="text-ink tabular">{m.params.toLocaleString()}</b> parameters</span>
      <span><b className="text-ink tabular">{m.train_samples.toLocaleString()}</b> train / <b className="text-ink tabular">{m.val_samples.toLocaleString()}</b> validation hours</span>
      <span>Best epoch {m.best_epoch} of {m.epochs} · {m.seconds}s</span>
    </div>
  )
}

// ---------------------------------------------------------------- 1. Neural wind nowcast
export function NeuralNowcast() {
  return (
    <DlScope title="Neural Wind Nowcast" icon={<Wind size={13} />} subtitle="A 5-network deep ensemble predicts wind 1–12 hours ahead from the latest conditions, with an uncertainty band.">
      {(lab) => {
        const n = lab.wind_nowcast
        const data = [
          ...n.recent.map((r) => ({ label: fmtTime(r.t), observed: r.wind_mph })),
          ...n.horizons.map((h) => ({ label: `+${h.h} h`, neural: h.neural_mph, err: [h.neural_mph - h.low_mph, h.high_mph - h.neural_mph], forecast: h.forecast_mph })),
        ]
        const h6 = n.horizons.find((h) => h.h === 6)
        return (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Stat label="Wind now" value={fmtNum(n.now_wind_mph, 0, 'mph')} hint={fmtDateTime(n.now)} icon={<Wind size={16} />} />
              {n.horizons.slice(1).map((h) => (
                <Stat key={h.h} label={`Neural +${h.h} h`} value={fmtNum(h.neural_mph, 0, 'mph')}
                  hint={<span className="flex flex-wrap items-center gap-2">±{fmtNum(h.spread_mph * 1.96, 1)} · <Skill value={h.skill_pct} label="vs persistence" /></span>} icon={<BrainCircuit size={16} />} />
              ))}
            </div>
            <Card>
              <CardHeader title="Last 24 hours and the neural nowcast" subtitle="Solid: past hours · Blue points: ensemble mean with 95% band · Grey: live Open-Meteo forecast for the same hours" />
              <div className="h-[320px] p-4"><ResponsiveContainer>
                <ComposedChart data={data} margin={{ left: -10, right: 12, top: 12 }}>
                  <CartesianGrid vertical={false} stroke="#e7edf3" /><XAxis dataKey="label" {...axis} interval={2} /><YAxis {...axis} unit=" mph" width={60} />
                  <Tooltip {...tip} formatter={(v, name) => [Array.isArray(v) ? '' : `${Number(v).toFixed(1)} mph`, name]} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  {[25, 35, 45].map((y) => <ReferenceLine key={y} y={y} stroke="#cbd5e1" strokeDasharray="4 4" ifOverflow="hidden" />)}
                  <Line dataKey="observed" name="Past hours" stroke={C.ink} strokeWidth={2} dot={false} connectNulls={false} />
                  <Line dataKey="forecast" name="Open-Meteo forecast" stroke={C.forecast} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 4 }} />
                  <Line dataKey="neural" name="Neural ensemble" stroke={C.neural} strokeWidth={0} dot={{ r: 6, fill: C.neural, stroke: 'white', strokeWidth: 2 }}>
                    <ErrorBar dataKey="err" width={8} strokeWidth={2} stroke={C.neural} direction="y" />
                  </Line>
                </ComposedChart>
              </ResponsiveContainer></div>
              <ModelFooter m={modelOf(lab, 'wind_nowcast')} />
            </Card>
            <Card>
              <CardHeader title="Validation skill by horizon" subtitle={`Mean absolute error on the ${lab.validation_days} held-out days, against "the wind stays as it is now"`} />
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead className="text-left text-[11px] uppercase tracking-wide text-ink-soft"><tr>{['Horizon', 'Neural', '95% band', 'Forecast', 'Risk (rule engine)', 'Neural MAE', 'Persistence MAE', 'Skill'].map((h) => <th key={h} className="px-5 py-2.5 font-semibold">{h}</th>)}</tr></thead>
                <tbody>{n.horizons.map((h) => (
                  <tr key={h.h} className="border-t border-line">
                    <td className="px-5 py-2.5 font-semibold">+{h.h} h</td><td className="px-5 tabular">{fmtNum(h.neural_mph, 1, 'mph')}</td>
                    <td className="px-5 tabular text-ink-soft">{fmtNum(h.low_mph, 0)}–{fmtNum(h.high_mph, 0)}</td><td className="px-5 tabular">{fmtNum(h.forecast_mph, 1, 'mph')}</td>
                    <td className="px-5"><RiskBadge size="sm" level={h.label} /></td>
                    <td className="px-5 tabular">{fmtNum(h.val_mae, 2)}</td><td className="px-5 tabular text-ink-soft">{fmtNum(h.persistence_mae, 2)}</td><td className="px-5"><Skill value={h.skill_pct} label="" /></td>
                  </tr>))}</tbody>
              </table></div>
            </Card>
            {h6 && <p className="text-[12.5px] text-ink-soft">The risk column applies the official wind band to the neural wind with the forecast rain and snow. It is context: route decisions use the forecast-based rule engine.</p>}
          </>
        )
      }}
    </DlScope>
  )
}

// ---------------------------------------------------------------- 2. Gust estimator
export function GustEstimator() {
  return (
    <DlScope title="Gust Estimator" icon={<Activity size={13} />} subtitle="A network learns how gusts relate to wind, pressure, temperature and humidity here, then checks the forecast gusts.">
      {(lab) => {
        const g = lab.gust
        const data = g.series.map((s) => ({ ...s, label: dayHour(s.t) }))
        return (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Stat label="Validation MAE" value={fmtNum(g.val_mae, 2, 'mph')} hint={<Skill value={g.skill_pct} />} icon={<Gauge size={16} />} />
              <Stat label="Baseline MAE" value={fmtNum(g.baseline_mae, 2, 'mph')} hint={`Fixed ratio: gust = ${fmtNum(g.gust_ratio, 2)} × wind`} icon={<Activity size={16} />} />
              <Stat label="Largest disagreement" value={fmtNum(g.max_disagreement_mph, 1, 'mph')} hint="Neural vs forecast gust, next 48 h" icon={<ShieldAlert size={16} />} />
              <Stat label="Peak forecast gust" value={fmtNum(Math.max(...g.series.map((s) => s.forecast_gust_mph ?? 0)), 0, 'mph')} hint="Open-Meteo, next 48 h" icon={<Wind size={16} />} />
            </div>
            <Card>
              <CardHeader title="Next 48 hours: neural vs forecast gusts" subtitle="Gusts are context only — risk bands use sustained wind" />
              <div className="h-[320px] p-4"><ResponsiveContainer>
                <LineChart data={data} margin={{ left: -10, right: 12, top: 12 }}>
                  <CartesianGrid vertical={false} stroke="#e7edf3" /><XAxis dataKey="label" {...axis} interval={5} /><YAxis {...axis} unit=" mph" width={60} />
                  <Tooltip {...tip} formatter={(v, n) => [`${Number(v).toFixed(1)} mph`, n]} /><Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line dataKey="wind_mph" name="Sustained wind (forecast)" stroke={C.ink} strokeWidth={1.5} dot={false} />
                  <Line dataKey="forecast_gust_mph" name="Gust (forecast)" stroke={C.forecast} strokeDasharray="5 4" strokeWidth={2} dot={false} />
                  <Line dataKey="neural_gust_mph" name="Gust (neural)" stroke={C.neural} strokeWidth={2.5} dot={false} />
                </LineChart>
              </ResponsiveContainer></div>
              <ModelFooter m={modelOf(lab, 'gust')} />
            </Card>
          </>
        )
      }}
    </DlScope>
  )
}

// ---------------------------------------------------------------- 3. Risk outlook
export function RiskOutlook() {
  return (
    <DlScope title="Neural Risk Outlook" icon={<Gauge size={13} />} subtitle="A softmax classifier reads current conditions and gives the probability of each risk level 6 hours from now.">
      {(lab) => {
        const r = lab.risk_outlook
        return (
          <>
            {r.status !== 'ok' && <Note>{r.note}</Note>}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Stat label="Most likely in 6 h" value={r.most_likely ? <RiskBadge level={r.most_likely} /> : '—'} hint={r.target_time ? fmtDateTime(r.target_time) : undefined} icon={<BrainCircuit size={16} />} />
              <Stat label="Rule engine at that hour" value={r.rule_level_at_target ? <RiskBadge level={r.rule_level_at_target} /> : '—'} hint="From the live forecast (governs)" icon={<ShieldAlert size={16} />} />
              <Stat label="Validation accuracy" value={pct(r.accuracy, 1)} hint={`Persistence: ${pct(r.persistence_accuracy, 1)}`} icon={<Gauge size={16} />} />
              <Stat label="Levels seen here" value={r.classes.length} hint={r.classes.join(', ')} icon={<Layers size={16} />} />
            </div>
            <Card>
              <CardHeader title="Probability by level, 6 hours ahead" />
              <div className="space-y-3 p-5">
                {r.probabilities.map((p) => (
                  <div key={p.label} className="grid grid-cols-[110px_1fr_60px] items-center gap-3">
                    <RiskBadge size="sm" level={p.label} />
                    <div className="h-3 overflow-hidden rounded-full bg-navy-100"><div className="h-full rounded-full transition-all" style={{ width: `${Math.max(1, p.p * 100)}%`, background: RISK[p.label].color }} /></div>
                    <span className="text-right text-sm font-semibold tabular">{pct(p.p, 1)}</span>
                  </div>
                ))}
              </div>
              <ModelFooter m={modelOf(lab, 'risk_outlook')} />
            </Card>
            <p className="text-[12.5px] text-ink-soft">At most locations nearly every hour is LOW, so accuracy is naturally high; compare it with persistence before trusting the probabilities.</p>
          </>
        )
      }}
    </DlScope>
  )
}

// ---------------------------------------------------------------- 4. Hazard probability
export function HazardProbability() {
  return (
    <DlScope title="Hazard Onset Probability" icon={<ShieldAlert size={13} />} subtitle="The probability that conditions reach MODERATE or worse within the next 12 hours, scored hour by hour.">
      {(lab) => {
        const h = lab.hazard
        const data = (h.series ?? []).map((s) => ({ label: dayHour(s.t), p: s.p * 100, rule: s.rule_level }))
        return (
          <>
            {h.status !== 'ok' && <Note>{h.note}</Note>}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Stat label="Probability now" value={pct(h.p_now)} hint={`${h.threshold}+ within ${h.window_h} h`} icon={<ShieldAlert size={16} />} />
              <Stat label="Base rate" value={pct(h.base_rate, 1)} hint="Share of past hours that saw one" icon={<Layers size={16} />} />
              <Stat label="AUC" value={fmtNum(h.auc, 3)} hint="0.5 = chance, 1 = perfect ranking" icon={<Gauge size={16} />} />
              <Stat label="Brier score" value={fmtNum(h.brier, 4)} hint={`Climatology ${fmtNum(h.climatology_brier, 4)} (lower is better)`} icon={<Activity size={16} />} />
            </div>
            {h.status === 'ok' && (
              <Card>
                <CardHeader title="Next 48 hours" subtitle="Area: neural probability (%) · Bars: the rule engine's level for that hour" />
                <div className="h-[320px] p-4"><ResponsiveContainer>
                  <ComposedChart data={data} margin={{ left: -10, right: 12, top: 12 }}>
                    <CartesianGrid vertical={false} stroke="#e7edf3" /><XAxis dataKey="label" {...axis} interval={5} />
                    <YAxis yAxisId="p" {...axis} unit="%" domain={[0, 100]} /><YAxis yAxisId="l" orientation="right" {...axis} domain={[0, 5]} ticks={[1, 2, 3, 4, 5]} width={30} />
                    <Tooltip {...tip} formatter={(v, n) => (n === 'Rule level' ? [levelToLabel(Number(v)), n] : [`${Number(v).toFixed(1)}%`, n])} />
                    <Bar yAxisId="l" dataKey="rule" name="Rule level" barSize={6} radius={[3, 3, 0, 0]}>
                      {data.map((d, i) => <Cell key={i} fill={RISK[levelToLabel(d.rule) as RiskLabel]?.color ?? '#cbd5e1'} fillOpacity={0.55} />)}
                    </Bar>
                    <defs><linearGradient id="hz" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={C.neural} stopOpacity={0.45} /><stop offset="100%" stopColor={C.neural} stopOpacity={0.02} /></linearGradient></defs>
                    <Area yAxisId="p" dataKey="p" name="Probability" stroke={C.neural} strokeWidth={2} fill="url(#hz)" />
                  </ComposedChart>
                </ResponsiveContainer></div>
                <ModelFooter m={modelOf(lab, 'hazard')} />
              </Card>
            )}
          </>
        )
      }}
    </DlScope>
  )
}

// ---------------------------------------------------------------- 5. Anomaly detector
export function AnomalyDetector() {
  return (
    <DlScope title="Anomaly Detector" icon={<ScanSearch size={13} />} subtitle="An autoencoder learns what normal weather looks like here; forecast hours it cannot reconstruct are flagged as unusual.">
      {(lab) => {
        const a = lab.anomaly
        const data = a.series.map((s) => ({ label: dayHour(s.t), score: s.score }))
        return (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              <Stat label="Unusual forecast hours" value={a.flagged_count} hint="Next 7 days, above the 99th percentile" icon={<ScanSearch size={16} />} />
              <Stat label="Threshold" value={fmtNum(a.threshold, 3)} hint="Reconstruction error, 99th pct of history" icon={<Gauge size={16} />} />
              <Stat label="Typical error" value={fmtNum(a.history_p50, 3)} hint="Median over the past 92 days" icon={<Activity size={16} />} />
            </div>
            <Card>
              <CardHeader title="Reconstruction error, next 7 days" subtitle="Above the dashed line = unlike anything in the last 92 days here" />
              <div className="h-[280px] p-4"><ResponsiveContainer>
                <AreaChart data={data} margin={{ left: -10, right: 12, top: 12 }}>
                  <CartesianGrid vertical={false} stroke="#e7edf3" /><XAxis dataKey="label" {...axis} interval={11} /><YAxis {...axis} />
                  <Tooltip {...tip} formatter={(v) => [Number(v).toFixed(3), 'Error']} />
                  <ReferenceLine y={a.threshold} stroke={C.warn} strokeDasharray="5 4" label={{ value: 'threshold', fontSize: 11, fill: C.warn, position: 'insideTopRight' }} />
                  <defs><linearGradient id="an" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#8b5cf6" stopOpacity={0.4} /><stop offset="100%" stopColor="#8b5cf6" stopOpacity={0.02} /></linearGradient></defs>
                  <Area dataKey="score" stroke="#8b5cf6" strokeWidth={2} fill="url(#an)" />
                </AreaChart>
              </ResponsiveContainer></div>
              <ModelFooter m={modelOf(lab, 'anomaly')} />
            </Card>
            {a.flagged.length > 0 && (
              <Card>
                <CardHeader title="Flagged hours" subtitle="The variables the autoencoder found hardest to explain" />
                <div className="overflow-x-auto"><table className="w-full text-sm">
                  <thead className="text-left text-[11px] uppercase tracking-wide text-ink-soft"><tr>{['Time', 'Score', 'Unusual in', 'Wind', 'Temp', 'Rain', 'Snow'].map((h) => <th key={h} className="px-5 py-2.5 font-semibold">{h}</th>)}</tr></thead>
                  <tbody>{a.flagged.slice(0, 20).map((f) => (
                    <tr key={f.t} className="border-t border-line"><td className="px-5 py-2.5">{fmtDateTime(f.t)}</td><td className="px-5 tabular font-semibold">{f.score.toFixed(3)}</td>
                      <td className="px-5"><div className="flex flex-wrap gap-1">{f.drivers.map((d) => <span key={d} className="rounded-md bg-[#f3e8ff] px-1.5 py-0.5 text-[11px] font-semibold text-[#6b21a8]">{d}</span>)}</div></td>
                      <td className="px-5 tabular">{fmtNum(f.wind_mph, 0, 'mph')}</td><td className="px-5 tabular">{fmtNum(f.temp_f, 0, '°F')}</td><td className="px-5 tabular">{fmtNum(f.rain_in, 2)}</td><td className="px-5 tabular">{fmtNum(f.snow_in, 2)}</td></tr>))}</tbody>
                </table></div>
              </Card>
            )}
          </>
        )
      }}
    </DlScope>
  )
}

// ---------------------------------------------------------------- 6. Weather regimes
export function WeatherRegimes() {
  return (
    <DlScope title="Weather Regimes" icon={<Layers size={13} />} subtitle="An autoencoder compresses each hour into 2 numbers; k-means groups them into regimes, and the forecast is placed on the same map.">
      {(lab) => {
        const r = lab.regimes
        const past = r.points.filter((p) => p.kind === 'past')
        const fut = r.points.filter((p) => p.kind === 'forecast')
        const name = (id: number) => r.regimes.find((g) => g.id === id)?.name ?? `Regime ${id}`
        return (
          <>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {r.regimes.map((g) => (
                <Card key={g.id} className="card-hover p-4">
                  <div className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: REGIME[g.id % REGIME.length] }} /><b>{g.name}</b><span className="ml-auto text-[12px] text-ink-soft tabular">{pct(g.share)}</span></div>
                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-[12.5px]">
                    <dt className="text-ink-soft">Wind</dt><dd className="tabular">{fmtNum(g.wind_mph, 0, 'mph')}</dd>
                    <dt className="text-ink-soft">Gust</dt><dd className="tabular">{fmtNum(g.gust_mph, 0, 'mph')}</dd>
                    <dt className="text-ink-soft">Temp</dt><dd className="tabular">{fmtNum(g.temp_f, 0, '°F')}</dd>
                    <dt className="text-ink-soft">Rain hours</dt><dd className="tabular">{fmtNum(g.rain_hours_pct, 0, '%')}</dd>
                    <dt className="text-ink-soft">Snow hours</dt><dd className="tabular">{fmtNum(g.snow_hours_pct, 0, '%')}</dd>
                    <dt className="text-ink-soft">Cloud</dt><dd className="tabular">{fmtNum(g.cloud_pct, 0, '%')}</dd>
                  </dl>
                </Card>
              ))}
            </div>
            <div className="grid gap-6 xl:grid-cols-[1.2fr_1fr]">
              <Card>
                <CardHeader title="Latent weather map" subtitle="Faint dots: past hours · Ringed dots: forecast hours (next 7 days)" />
                <div className="h-[380px] p-4"><ResponsiveContainer>
                  <ScatterChart margin={{ left: -10, right: 12, top: 12 }}>
                    <CartesianGrid stroke="#eef2f6" /><XAxis type="number" dataKey="x" {...axis} name="z1" /><YAxis type="number" dataKey="y" {...axis} name="z2" /><ZAxis range={[24, 24]} />
                    <Tooltip {...tip} formatter={(v) => Number(v).toFixed(2)} />
                    <Scatter data={past} isAnimationActive={false}>{past.map((p, i) => <Cell key={i} fill={REGIME[p.c % REGIME.length]} fillOpacity={0.25} />)}</Scatter>
                    <Scatter data={fut} isAnimationActive={false}>{fut.map((p, i) => <Cell key={i} fill={REGIME[p.c % REGIME.length]} stroke="#03121a" strokeWidth={1} />)}</Scatter>
                  </ScatterChart>
                </ResponsiveContainer></div>
                <ModelFooter m={modelOf(lab, 'regimes')} />
              </Card>
              <Card>
                <CardHeader title="Regime timeline, next 7 days" />
                <div className="space-y-2 p-5">
                  {groupByDay(r.timeline).map(([day, rows]) => (
                    <div key={day} className="grid grid-cols-[72px_1fr] items-center gap-3">
                      <span className="text-[12px] font-semibold text-ink-soft">{day}</span>
                      <div className="flex h-6 overflow-hidden rounded-md">{rows.map((x) => <span key={x.t} title={`${fmtDateTime(x.t)} · ${name(x.regime)}`} className="flex-1" style={{ background: REGIME[x.regime % REGIME.length] }} />)}</div>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          </>
        )
      }}
    </DlScope>
  )
}

function groupByDay<T extends { t: string }>(rows: T[]): [string, T[]][] {
  const m = new Map<string, T[]>()
  rows.forEach((r) => { const k = new Date(r.t).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' }); m.set(k, [...(m.get(k) ?? []), r]) })
  return [...m.entries()]
}

// ---------------------------------------------------------------- 7. Precipitation type
const PT = { none: '#e2e8f0', rain: '#0ea5e9', snow: '#8b5cf6' } as Record<string, string>
export function PrecipType() {
  return (
    <DlScope title="Precipitation-Type Classifier" icon={<CloudHail size={13} />} subtitle="A classifier predicts none / rain / snow from temperature, dew point, humidity and pressure, and checks the forecast's type.">
      {(lab) => {
        const p = lab.precip_type
        const rows = groupByDay(p.series)
        return (
          <>
            {p.status !== 'ok' && <Note>{p.note}</Note>}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Stat label="Validation accuracy" value={pct(p.accuracy, 1)} hint={`Always-majority baseline ${pct(p.majority_accuracy, 1)}`} icon={<Gauge size={16} />} />
              <Stat label="Agrees with forecast" value={pct(p.agreement_with_forecast, 1)} hint="Next 7 days, hour by hour" icon={<CloudHail size={16} />} />
              <Stat label="Rain hours (past)" value={p.history_counts.rain ?? 0} hint={`of ${Object.values(p.history_counts).reduce((a, b) => a + b, 0).toLocaleString()}`} icon={<CloudHail size={16} />} />
              <Stat label="Snow hours (past)" value={p.history_counts.snow ?? 0} hint="Snowfall > 0.004 in/hr" icon={<CloudHail size={16} />} />
            </div>
            <Card>
              <CardHeader title="Next 7 days" subtitle="Top strip: forecast type · bottom strip: neural type" action={<div className="flex gap-3 text-[12px]">{Object.entries(PT).map(([k, c]) => <span key={k} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: c }} />{k}</span>)}</div>} />
              <div className="space-y-3 p-5">
                {rows.map(([day, rs]) => (
                  <div key={day} className="grid grid-cols-[72px_1fr] items-center gap-3">
                    <span className="text-[12px] font-semibold text-ink-soft">{day}</span>
                    <div className="space-y-1">
                      <div className="flex h-3 overflow-hidden rounded">{rs.map((r) => <span key={r.t} title={`${fmtDateTime(r.t)} forecast: ${r.forecast}`} className="flex-1" style={{ background: PT[r.forecast] }} />)}</div>
                      <div className="flex h-3 overflow-hidden rounded">{rs.map((r) => <span key={r.t} title={`${fmtDateTime(r.t)} neural: ${r.neural ?? '—'}`} className="flex-1" style={{ background: r.neural ? PT[r.neural] : '#f1f5f9' }} />)}</div>
                    </div>
                  </div>
                ))}
              </div>
              <ModelFooter m={modelOf(lab, 'precip_type')} />
            </Card>
          </>
        )
      }}
    </DlScope>
  )
}

// ---------------------------------------------------------------- 8. Explainable AI
export function ExplainableAI() {
  return (
    <DlScope title="Explainable AI" icon={<Microscope size={13} />} subtitle="Which inputs drive the hazard network: gradient × input saliency over the held-out hours and for right now.">
      {(lab) => {
        const s = lab.saliency
        if (s.status !== 'ok' || !s.ranking) return <Note>{s.note}</Note>
        const data = s.ranking.map((r) => ({ ...r, imp: r.importance * 100 }))
        return (
          <div className="grid gap-6 xl:grid-cols-2">
            <Card>
              <CardHeader title="Global importance" subtitle={s.method} />
              <div className="h-[520px] p-4"><ResponsiveContainer>
                <BarChart data={data} layout="vertical" margin={{ left: 20, right: 20 }}>
                  <CartesianGrid horizontal={false} stroke="#e7edf3" /><XAxis type="number" {...axis} unit="%" /><YAxis type="category" dataKey="feature" {...axis} width={90} />
                  <Tooltip {...tip} formatter={(v) => [`${Number(v).toFixed(1)}%`, 'Share']} />
                  <Bar dataKey="imp" radius={[0, 4, 4, 0]} barSize={14}>{data.map((_, i) => <Cell key={i} fill={i < 3 ? C.neural : '#93c5fd'} />)}</Bar>
                </BarChart>
              </ResponsiveContainer></div>
            </Card>
            <Card>
              <CardHeader title="Right now" subtitle="Positive pushes the hazard probability up, negative pushes it down" />
              <div className="h-[520px] p-4"><ResponsiveContainer>
                <BarChart data={[...data].sort((a, b) => Math.abs(b.now_contribution) - Math.abs(a.now_contribution))} layout="vertical" margin={{ left: 20, right: 20 }}>
                  <CartesianGrid horizontal={false} stroke="#e7edf3" /><XAxis type="number" {...axis} /><YAxis type="category" dataKey="feature" {...axis} width={90} />
                  <ReferenceLine x={0} stroke="#94a3b8" /><Tooltip {...tip} formatter={(v) => [Number(v).toFixed(3), 'Contribution (logit)']} />
                  <Bar dataKey="now_contribution" barSize={14} radius={4}>{data.map((d, i) => <Cell key={i} fill={d.now_contribution >= 0 ? C.warn : C.teal} />)}</Bar>
                </BarChart>
              </ResponsiveContainer></div>
            </Card>
          </div>
        )
      }}
    </DlScope>
  )
}

// ---------------------------------------------------------------- 9. Analog days
export function AnalogDays() {
  return (
    <DlScope title="Analog Days" icon={<CalendarSearch size={13} />} subtitle="For each forecast day, the past days (last 92) whose weather looked most alike in the autoencoder's latent space — and what happened then.">
      {(lab) => (
        <div className="grid gap-4 xl:grid-cols-2">
          {lab.analogs.days.map((d) => (
            <Card key={d.date} className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-line bg-gradient-to-r from-[#e0f2fe]/70 to-transparent px-5 py-3">
                <div><div className="label">Forecast</div><div className="font-bold">{fmtDate(d.date + 'T12:00:00Z')}</div></div>
                <DayStats s={d.forecast} />
              </div>
              <div className="divide-y divide-line">
                {d.matches.map((m) => (
                  <div key={m.date} className="flex items-center justify-between gap-3 px-5 py-2.5">
                    <div className="min-w-[130px]"><div className="text-sm font-semibold">{fmtDate(m.date + 'T12:00:00Z')}</div>
                      <div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-navy-100"><div className="h-full rounded-full bg-[#0ea5e9]" style={{ width: `${m.similarity * 100}%` }} /></div></div>
                    <DayStats s={m.observed} />
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}
    </DlScope>
  )
}

function DayStats({ s }: { s: DlLab['analogs']['days'][0]['forecast'] }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-[12px] tabular text-ink-soft">
      <span><b className="text-ink">{fmtNum(s.max_wind_mph, 0)}</b> mph</span><span>gust <b className="text-ink">{fmtNum(s.max_gust_mph, 0)}</b></span>
      <span>rain <b className="text-ink">{fmtNum(s.rain_in, 2)}"</b></span><span>snow <b className="text-ink">{fmtNum(s.snow_in, 2)}"</b></span>
      <RiskBadge size="sm" level={s.max_level} />
    </div>
  )
}

// ---------------------------------------------------------------- 10. Model lab
export function ModelLab() {
  return (
    <DlScope title="Model Lab" icon={<Sparkles size={13} />} subtitle="Every network trained for this location: architecture, training curves and validation skill against its baseline.">
      {(lab) => <ModelLabBody lab={lab} />}
    </DlScope>
  )
}

function ModelLabBody({ lab }: { lab: DlLab }) {
  const [sel, setSel] = useState(lab.models[0]?.key)
  const m = lab.models.find((x) => x.key === sel) ?? lab.models[0]
  const curve = useMemo(() => (m ? m.train_loss.map((t, i) => ({ epoch: i + 1, train: t, val: m.val_loss[i] })) : []), [m])
  const params = lab.models.reduce((a, x) => a + x.params, 0)
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Networks" value={lab.models.length} hint="Trained from scratch, this location" icon={<BrainCircuit size={16} />} />
        <Stat label="Parameters" value={params.toLocaleString()} hint="Across all networks" icon={<Layers size={16} />} />
        <Stat label="Training time" value={`${lab.runtime_seconds}s`} hint="NumPy, mini-batch Adam, early stopping" icon={<Activity size={16} />} />
        <Stat label="History" value={`${Math.round(lab.history_hours / 24)} d`} hint={`${lab.validation_days} d held out`} icon={<CalendarSearch size={16} />} />
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_1.1fr]">
        <Card>
          <CardHeader title="Networks" />
          <div className="divide-y divide-line">
            {lab.models.map((x) => (
              <button key={x.key} onClick={() => setSel(x.key)} className={`flex w-full items-start justify-between gap-3 px-5 py-3 text-left transition ${x.key === m?.key ? 'bg-[#e0f2fe]/60' : 'hover:bg-white/60'}`}>
                <div><div className="text-sm font-semibold">{x.title}</div><div className="mt-0.5 text-[12px] text-ink-soft tabular">{x.architecture} · {x.params.toLocaleString()} params · {x.task}</div></div>
                <div className="flex flex-wrap justify-end gap-1">{Object.entries(x.metrics).slice(0, 3).map(([k, v]) => <span key={k} className="rounded-md bg-navy-100 px-1.5 py-0.5 text-[11px] tabular">{k.replace(/_/g, ' ')} {v ?? '—'}</span>)}</div>
              </button>
            ))}
          </div>
        </Card>
        {m && (
          <Card>
            <CardHeader title={`Training curve — ${m.title}`} subtitle={`Best epoch ${m.best_epoch} of ${m.epochs}; weights restored from the best validation epoch`} />
            <div className="h-[340px] p-4"><ResponsiveContainer>
              <LineChart data={curve} margin={{ left: -6, right: 12, top: 12 }}>
                <CartesianGrid vertical={false} stroke="#e7edf3" /><XAxis dataKey="epoch" {...axis} /><YAxis {...axis} scale="log" domain={['auto', 'auto']} allowDataOverflow />
                <Tooltip {...tip} formatter={(v) => Number(v).toFixed(4)} /><Legend wrapperStyle={{ fontSize: 12 }} />
                <ReferenceLine x={m.best_epoch} stroke={C.teal} strokeDasharray="4 4" />
                <Line dataKey="train" name="Train loss" stroke={C.ink} dot={false} strokeWidth={2} />
                <Line dataKey="val" name="Validation loss" stroke={C.neural} dot={false} strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer></div>
            <ModelFooter m={m} />
          </Card>
        )}
      </div>
    </>
  )
}
