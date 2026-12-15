import { Database, FileCheck2, Fingerprint, Layers } from 'lucide-react'
import { Card, CardHeader, DatasetBadge, ErrorBanner, PageHeader, Skeleton, Stat } from '../../components/ui'
import { useAsync } from '../../hooks/useAsync'
import { api } from '../../lib/api'

/* eslint-disable @typescript-eslint/no-explicit-any */
const corrColor = (v: number) => {
  // Diverging: negative -> orange-red, positive -> sky blue, 0 -> neutral grey.
  const a = Math.min(1, Math.abs(v))
  return v >= 0 ? `rgba(2,132,199,${0.08 + a * 0.82})` : `rgba(220,90,40,${0.08 + a * 0.82})`
}

export default function DataQuality() {
  const { data, error, loading, reload } = useAsync(() => api.dataset(), [])
  if (loading) return <div><PageHeader title="Data Quality" subtitle="Loading the dataset audit…" /><Skeleton className="h-96" /></div>
  if (error || !data) return <div><PageHeader title="Data Quality" /><ErrorBanner title="Dataset audit unavailable" message={error ?? ''} onRetry={reload} /></div>
  const q = data.quality as any
  const sections = q.sections as any[]
  const missing = Object.entries(data.missing_by_model as Record<string, { overall_missing_pct: number }>).sort((a, b) => a[1].overall_missing_pct - b[1].overall_missing_pct)
  const m = q.correlation_best_match.matrix as Record<string, Record<string, number>>
  const vars = Object.keys(m)
  const totalCells = sections.reduce((s, x) => s + (x.cells ?? 0), 0)
  const missCells = sections.reduce((s, x) => s + (x.missing_cells ?? 0), 0)

  return (
    <div className="space-y-6">
      <PageHeader title="Data Quality" subtitle="Audit of the bundled historical file: what it contains, what is missing and how it was cleaned." eyebrow={<DatasetBadge />} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="File size" value={`${(q.file.size_bytes / 1_048_576).toFixed(1)} MB`} hint={`${q.file.lines.toLocaleString()} lines · ${q.file.format}`} icon={<Database size={16} />} />
        <Stat label="Weather models" value={q.models.length} hint="columns are variable × model" icon={<Layers size={16} />} />
        <Stat label="Missing cells" value={`${((missCells / Math.max(1, totalCells)) * 100).toFixed(1)}%`} hint={`${missCells.toLocaleString()} of ${totalCells.toLocaleString()}`} icon={<FileCheck2 size={16} />} />
        <Stat label="Empty columns dropped" value={q.cleaning.empty_columns_dropped} hint={`${q.cleaning.duplicate_timestamps_removed} duplicate timestamps removed`} icon={<FileCheck2 size={16} />} />
      </div>
      <Card className="p-5">
        <div className="flex items-start gap-3"><Fingerprint size={18} className="mt-0.5 text-[#0891b2]" />
          <div className="min-w-0 text-[13px]"><div className="font-bold">{q.file.name}</div>
            <div className="mt-0.5 break-all font-mono text-[12px] text-ink-soft">SHA-256 {q.file.sha256}</div>
            <div className="mt-1 text-ink-soft">Point {q.metadata.latitude}, {q.metadata.longitude} · elevation {q.metadata.elevation} m · {q.metadata.timezone}. The original file is kept read-only and unmodified; all processing writes to <code>data/processed/</code>.</div></div></div>
      </Card>
      <Card>
        <CardHeader title="Sections" subtitle="The export holds three time series blocks" />
        <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-[13px]">
          <thead><tr className="border-b border-line text-left text-ink-soft">{['Section', 'Rows', 'Columns', 'Models', 'Variables', 'From', 'To', 'Empty columns', 'Missing'].map((h) => <th key={h} className="px-4 py-2.5 font-semibold">{h}</th>)}</tr></thead>
          <tbody>{sections.map((s) => (
            <tr key={s.section} className="border-b border-line/60">
              <td className="px-4 py-2 font-semibold capitalize">{s.section}</td><td className="px-4 py-2 tabular">{s.rows.toLocaleString()}</td>
              <td className="px-4 py-2 tabular">{s.columns.toLocaleString()}</td><td className="px-4 py-2 tabular">{s.models}</td><td className="px-4 py-2 tabular">{s.variables}</td>
              <td className="px-4 py-2 tabular">{s.time_start?.replace('T', ' ')}</td><td className="px-4 py-2 tabular">{s.time_end?.replace('T', ' ')}</td>
              <td className="px-4 py-2 tabular">{s.all_empty_columns}</td><td className="px-4 py-2 tabular">{((s.missing_cells / Math.max(1, s.cells)) * 100).toFixed(1)}%</td>
            </tr>))}</tbody></table></div>
      </Card>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Missing data by model" subtitle="Share of empty hourly cells, lowest first" />
          <ul className="max-h-[520px] space-y-2 overflow-auto p-5">
            {missing.map(([name, d]) => (
              <li key={name} className="grid grid-cols-[170px_1fr_52px] items-center gap-3 text-[12px]">
                <span className="truncate font-mono" title={name}>{name}</span>
                <span className="h-2.5 overflow-hidden rounded-full bg-[#e0f2f8]"><span className="block h-full rounded-full bg-gradient-to-r from-[#22d3ee] to-[#0284c7]" style={{ width: `${d.overall_missing_pct}%` }} /></span>
                <span className="text-right tabular text-ink-soft">{d.overall_missing_pct.toFixed(1)}%</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Correlation between variables" subtitle="Pearson r, best-match model, archived period · blue positive, orange negative" />
          <div className="overflow-x-auto p-5">
            <div className="grid gap-[3px]" style={{ gridTemplateColumns: `120px repeat(${vars.length}, minmax(38px,1fr))` }}>
              <span />{vars.map((v) => <span key={v} className="truncate text-center text-[10px] text-ink-soft" title={v}>{v.split('_')[0]}</span>)}
              {vars.map((r) => [
                <span key={r} className="truncate pr-2 text-right text-[11px] text-ink-soft" title={r}>{r}</span>,
                ...vars.map((c) => { const v = m[r][c]; return (
                  <span key={r + c} title={`${r} × ${c}: r = ${v?.toFixed(2)}`} className="grid h-9 place-items-center rounded-[4px] text-[10px] tabular"
                    style={{ background: v == null ? '#eef1f5' : corrColor(v), color: v != null && Math.abs(v) > 0.55 ? 'white' : '#13203a' }}>{v == null ? '—' : v.toFixed(2)}</span>
                ) }),
              ])}
            </div>
          </div>
        </Card>
      </div>
      <Card>
        <CardHeader title="What the file contains" subtitle="Checked against the questions in the brief" />
        <dl className="grid gap-px bg-line/60 sm:grid-cols-2 xl:grid-cols-3">
          {Object.entries(q.content as Record<string, unknown>).map(([k, v]) => (
            <div key={k} className="bg-white/70 px-5 py-3 text-[13px]"><dt className="font-semibold capitalize">{k.replace(/_/g, ' ')}</dt>
              <dd className="mt-0.5 text-ink-soft">{v === true ? 'Yes' : v === false ? 'No' : String(v)}</dd></div>
          ))}
        </dl>
      </Card>
    </div>
  )
}
