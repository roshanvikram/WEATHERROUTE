import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { RISK } from '../../lib/risk'
import type { Route } from '../../lib/types'

const KEYS = [
  ['LOW', 'low_miles'], ['MODERATE', 'moderate_miles'], ['HIGH', 'high_miles'], ['SEVERE', 'severe_miles'],
  ['NO TRAVEL', 'no_travel_miles'], ['UNKNOWN', 'unknown_miles'],
] as const

/** Stacked horizontal bars: miles in each risk band per route (status colours, 2px surface gaps). */
export default function RiskMilesChart({ routes }: { routes: Route[] }) {
  const data = [...routes].sort((a, b) => a.index - b.index).map((r) => ({
    name: `Route ${String.fromCharCode(65 + r.index)}${r.is_recommended ? ' ★' : ''}`,
    ...Object.fromEntries(KEYS.map(([label, key]) => [label, Number(r[key].toFixed(1))])),
  }))
  const used = KEYS.filter(([label]) => data.some((d) => (d as Record<string, number | string>)[label] as number > 0))
  return (
    <div className="h-[220px]" role="img" aria-label="Miles in each risk band per route">
      <ResponsiveContainer>
        <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16, top: 4, bottom: 4 }} barCategoryGap={14}>
          <CartesianGrid horizontal={false} stroke="#e7e7e7" />
          <XAxis type="number" tick={{ fontSize: 12, fill: '#666' }} tickLine={false} axisLine={false} unit=" mi" />
          <YAxis type="category" dataKey="name" tick={{ fontSize: 12, fill: '#191919', fontWeight: 600 }} tickLine={false} axisLine={false} width={88} />
          <Tooltip cursor={{ fill: 'rgba(11,27,51,0.04)' }} formatter={(v) => `${v} mi`}
            contentStyle={{ borderRadius: 12, border: '1px solid #e3e8f0', fontSize: 12 }} />
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: '#666' }} />
          {used.map(([label]) => (
            <Bar key={label} dataKey={label} stackId="m" fill={RISK[label].color} stroke="#fff" strokeWidth={2} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
