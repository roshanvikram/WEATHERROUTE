import { AlertCircle, Database, FlaskConical, Inbox, RefreshCw, Satellite } from 'lucide-react'
import type { ReactNode } from 'react'
import { riskStyle, STATUS } from '../../lib/risk'
import type { RiskLabel, RouteStatus } from '../../lib/types'

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`card ${className}`}>{children}</div>
}

export function CardHeader({ title, subtitle, action, icon }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
      <div className="flex items-start gap-3">
        {icon && <div className="mt-0.5 text-navy-600">{icon}</div>}
        <div>
          <h3 className="text-[15px] font-bold text-ink">{title}</h3>
          {subtitle && <p className="mt-0.5 text-[13px] text-ink-soft">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  )
}

export function RiskBadge({ level, size = 'md' }: { level: RiskLabel | null | undefined; size?: 'sm' | 'md' }) {
  const s = riskStyle(level)
  const Icon = s.icon
  return (
    <span className={`inline-flex items-center gap-1 rounded-full font-semibold ring-1 ${s.bg} ${s.text} ${s.ring}
      ${size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'}`}>
      <Icon size={size === 'sm' ? 12 : 14} strokeWidth={2.4} aria-hidden />
      {level ?? 'No data'}
    </span>
  )
}

export function StatusPill({ status }: { status: RouteStatus }) {
  const s = STATUS[status]
  return <span title={s.description} className={`rounded-full px-2.5 py-1 text-xs font-semibold ${s.tone}`}>{s.label}</span>
}

export function SourceBadge({ demo, label }: { demo: boolean; label?: string }) {
  return demo ? (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#fff6dd] px-2.5 py-1 text-xs font-semibold text-[#8a5a00] ring-1 ring-[#fbb315]/40">
      <FlaskConical size={13} aria-hidden /> {label ?? 'Demo data'}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#e8f1fc] px-2.5 py-1 text-xs font-semibold text-[#1b64be] ring-1 ring-[#257de0]/25">
      <Satellite size={13} aria-hidden /> {label ?? 'Live data'}
    </span>
  )
}

export function Stat({ label, value, hint, icon, tone }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode; tone?: string }) {
  return (
    <Card className="card-hover group relative overflow-hidden p-5">
      <div aria-hidden className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-[#38bdf8]/10 blur-2xl transition group-hover:bg-[#38bdf8]/20" />
      <div className="relative flex items-center justify-between">
        <span className="label">{label}</span>
        {icon && <span className={`grid h-8 w-8 place-items-center rounded-lg bg-navy-50 ring-1 ring-line ${tone ?? 'text-[#0ea5e9]'}`}>{icon}</span>}
      </div>
      <div className="relative mt-3 font-display text-[32px] font-extrabold leading-none tracking-tight tabular text-ink">{value}</div>
      {hint && <div className="relative mt-2 text-[13px] text-ink-soft">{hint}</div>}
    </Card>
  )
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden />
}

export function PageSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-8 w-64" />
      <div className="grid gap-4 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}</div>
      <Skeleton className="h-[420px]" />
    </div>
  )
}

export function ErrorBanner({ message, onRetry, title = 'Something went wrong' }: { message: string; onRetry?: () => void; title?: string }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-xl border border-[#dc3c3d]/25 bg-[#fdeaea] px-4 py-3 text-sm text-[#8f1b1c]">
      <AlertCircle size={18} className="mt-0.5 shrink-0" aria-hidden />
      <div className="flex-1">
        <div className="font-semibold">{title}</div>
        <div className="mt-0.5">{message}</div>
      </div>
      {onRetry && <button onClick={onRetry} className="btn-ghost !px-2 !py-1 text-[#8f1b1c]"><RefreshCw size={14} /> Retry</button>}
    </div>
  )
}

export function EmptyState({ title, body, action, icon }: { title: string; body: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line bg-white/60 px-6 py-14 text-center">
      <div className="mb-3 rounded-2xl bg-navy-100 p-3 text-navy-700">{icon ?? <Inbox size={22} />}</div>
      <h3 className="text-lg font-bold">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-ink-soft">{body}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: string; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow && <div className="mb-1.5">{eyebrow}</div>}
        <h1 className="text-2xl font-extrabold tracking-tight text-ink md:text-[32px]">{title}</h1>
        {subtitle && <p className="mt-1 text-[15px] text-ink-soft">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function DatasetBadge() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-navy-100 px-2.5 py-1 text-xs font-semibold text-navy-700">
      <Database size={13} aria-hidden /> Historical dataset
    </span>
  )
}
