import { AnimatePresence, motion } from 'framer-motion'
import {
  Bot, Check, CheckCircle2, ClipboardCopy, KeyRound, Loader2, MapPin, Route as RouteIcon, Send, Sparkles, Square, Trash2, Wrench, XCircle,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import { Link, useNavigate, useParams } from 'react-router-dom'
import remarkGfm from 'remark-gfm'
import LocationInput from '../../components/LocationInput'
import { TripPicker } from '../../components/TripScope'
import { Card, EmptyState, ErrorBanner, PageHeader, PageSkeleton } from '../../components/ui'
import { useApp } from '../../hooks/AppContext'
import { api } from '../../lib/api'
import type { AgentEvent, AgentInfo, AiStatus, Place } from '../../lib/types'
import { AGENT_META } from './agents'

let statusCache: AiStatus | null = null

type Step = { id: string; name: string; input: unknown; state: 'running' | 'ok' | 'error'; summary?: string; tripId?: string | null }
type Turn = { role: 'user' | 'assistant'; text: string; steps: Step[]; error?: string; thinking?: boolean; done?: boolean; usage?: { input_tokens: number; output_tokens: number } }

const TOOL_LABEL: Record<string, string> = {
  geocode_place: 'Finding the place', analyze_trip: 'Running a full route analysis', get_trip: 'Reading the trip',
  list_checkpoints: 'Listing checkpoints', point_forecast: 'Fetching the live forecast', evaluate_risk: 'Applying the risk thresholds',
  get_thresholds: 'Reading the safety thresholds', load_sensitivity: 'Re-rating routes at other loads', departure_options: 'Testing later departures',
  recheck_trip: 'Re-fetching live weather for every checkpoint', dl_insights: 'Training neural networks on live data',
}

export default function AgentPage() {
  const { agentKey = 'copilot', tripId } = useParams()
  const [status, setStatus] = useState<AiStatus | null>(statusCache)
  const [statusErr, setStatusErr] = useState<string | null>(null)
  useEffect(() => {
    if (statusCache) return
    api.aiStatus().then((s) => { statusCache = s; setStatus(s) }).catch((e) => setStatusErr(e.message))
  }, [])
  if (statusErr) return <ErrorBanner message={statusErr} />
  if (!status) return <PageSkeleton />
  const agent = status.agents.find((a) => a.key === agentKey)
  if (!agent) return <EmptyState title="Unknown agent" body="Pick an agent from the sidebar." />
  return <AgentConsole key={`${agent.key}:${tripId ?? ''}`} agent={agent} status={status} tripId={tripId} />
}

function AgentConsole({ agent, status, tripId }: { agent: AgentInfo; status: AiStatus; tripId?: string }) {
  const meta = AGENT_META[agent.key]
  const Icon = meta?.icon ?? Bot
  const { lastTripId, prefs } = useApp()
  const nav = useNavigate()
  const trip = tripId ?? (agent.scope === 'trip' ? lastTripId : null)
  const [turns, setTurns] = useState<Turn[]>([])
  const [input, setInput] = useState('')
  const [place, setPlace] = useState<Place | null>(null)
  const [load, setLoad] = useState(String(prefs.defaultLoad))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const ctrl = useRef<AbortController | null>(null)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => () => ctrl.current?.abort(), [])
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [turns])

  const patchLast = (f: (t: Turn) => Turn) => setTurns((ts) => ts.map((t, i) => (i === ts.length - 1 ? f(t) : t)))

  const onEvent = (e: AgentEvent) => {
    if (e.type === 'text') patchLast((t) => ({ ...t, text: t.text + e.text, thinking: false }))
    else if (e.type === 'thinking') patchLast((t) => ({ ...t, thinking: true }))
    else if (e.type === 'tool_call') patchLast((t) => ({ ...t, thinking: false, steps: [...t.steps, { id: e.id, name: e.name, input: e.input, state: 'running' }] }))
    else if (e.type === 'tool_result') patchLast((t) => ({ ...t, steps: t.steps.map((s) => (s.id === e.id ? { ...s, state: e.ok ? 'ok' : 'error', summary: e.summary, tripId: e.trip_id } : s)) }))
    else if (e.type === 'error') patchLast((t) => ({ ...t, error: e.message, thinking: false }))
    else if (e.type === 'done') patchLast((t) => ({ ...t, done: true, thinking: false, usage: e.usage }))
  }

  const send = async (message?: string) => {
    const text = (message ?? input).trim() || (agent.scope !== 'chat' && agent.scope !== 'text' ? agent.starter : '')
    if (!text || busy) return
    if (agent.scope === 'trip' && !trip) { setErr('Choose an analysis first.'); return }
    if (agent.scope === 'point' && !place) { setErr('Choose a location first.'); return }
    setErr(null)
    const history = agent.scope === 'chat'
      ? [...turns.filter((t) => t.text.trim()).map((t) => ({ role: t.role, content: t.text })), { role: 'user', content: text }]
      : [{ role: 'user', content: text }]
    setTurns((ts) => [...(agent.scope === 'chat' ? ts : []), { role: 'user', text, steps: [] }, { role: 'assistant', text: '', steps: [], thinking: true }])
    setInput('')
    setBusy(true)
    const c = (ctrl.current = new AbortController())
    try {
      await api.runAgent(agent.key, {
        messages: history, trip_id: trip ?? undefined,
        ...(place ? { latitude: place.latitude, longitude: place.longitude, label: place.label, load_lbs: Number(load) || 0 } : {}),
      }, onEvent, c.signal)
    } catch (e) {
      patchLast((t) => ({ ...t, error: (e as Error).message, thinking: false }))
    } finally {
      setBusy(false)
      patchLast((t) => ({ ...t, thinking: false }))
    }
  }
  const stop = () => { ctrl.current?.abort(); setBusy(false); patchLast((t) => ({ ...t, thinking: false, error: t.text ? undefined : 'Stopped.' })) }

  const configured = status.configured
  return (
    <div className="space-y-6">
      <PageHeader title={agent.title} subtitle={agent.summary}
        eyebrow={<div className="flex flex-wrap gap-1.5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0891b2] to-[#6366f1] px-2.5 py-1 text-xs font-semibold text-white"><Sparkles size={13} /> AI agent</span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/70 px-2.5 py-1 text-xs font-semibold text-ink ring-1 ring-line"><Bot size={13} /> {status.model}</span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/70 px-2.5 py-1 text-xs font-semibold text-ink-soft ring-1 ring-line"><Wrench size={13} /> {agent.tools.length} live tools</span>
        </div>}
        actions={agent.scope === 'trip' ? <TripPicker base={`/app/ai/${agent.key}`} current={trip} /> : undefined} />

      {!configured && (
        <Card className="glass-border overflow-hidden">
          <div className="flex flex-col gap-4 p-6 md:flex-row md:items-start">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#0891b2] to-[#6366f1] text-white"><KeyRound size={22} /></div>
            <div className="flex-1">
              <h3 className="text-lg font-bold">Connect an AI provider to turn on the agents</h3>
              <p className="mt-1 text-sm text-ink-soft">The agents call Claude (Anthropic) or Groq, so they need an API key for one of them on the server. Nothing is simulated — until a key is set, this page stays off.</p>
              <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">
                <li>Create a key at <b>console.anthropic.com</b> or <b>console.groq.com</b> → API keys.</li>
                <li>Add <code className="rounded bg-navy-100 px-1.5 py-0.5 text-[12px]">ANTHROPIC_API_KEY=sk-ant-…</code> or <code className="rounded bg-navy-100 px-1.5 py-0.5 text-[12px]">GROQ_API_KEY=gsk_…</code> to <code className="rounded bg-navy-100 px-1.5 py-0.5 text-[12px]">backend/.env</code>.</li>
                <li>Restart the backend (<code className="rounded bg-navy-100 px-1.5 py-0.5 text-[12px]">python manage.py runserver</code>) and reload this page.</li>
              </ol>
            </div>
          </div>
        </Card>
      )}

      <Card className="glass-border p-5">
        {agent.scope === 'trip' && (trip
          ? <div className="flex flex-wrap items-center gap-3"><RouteIcon size={16} className="text-[#0891b2]" /><span className="text-sm">Working on the selected analysis.</span>
              <Link to={`/app/analysis/${trip}`} className="text-sm font-semibold text-[#0e7490] underline-offset-2 hover:underline">Open it</Link></div>
          : <div className="text-sm text-ink-soft">Pick a saved analysis above, or <Link to="/app/plan" className="font-semibold text-[#0e7490]">plan a route</Link> first.</div>)}
        {agent.scope === 'point' && (
          <div className="grid items-end gap-4 md:grid-cols-[1fr_180px]">
            <LocationInput label="Location" value={place} onChange={setPlace} placeholder="City, yard or stop" icon={<MapPin size={16} />} />
            <label className="text-sm font-semibold">Load (lb)<input className="input mt-1.5 tabular" inputMode="numeric" value={load} onChange={(e) => setLoad(e.target.value.replace(/[^\d]/g, ''))} /></label>
          </div>
        )}
        <div className={agent.scope === 'trip' || agent.scope === 'point' ? 'mt-4' : ''}>
          <div className="flex items-end gap-3">
            <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={agent.scope === 'text' ? 3 : 2}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }}
              placeholder={meta?.placeholder ?? (agent.starter ? `${agent.starter} (or ask something specific)` : 'Ask anything…')}
              className="input min-h-[52px] flex-1 resize-y" disabled={!configured} aria-label="Message" />
            {busy
              ? <button onClick={stop} className="btn-secondary h-[52px]"><Square size={15} /> Stop</button>
              : <button onClick={() => send()} disabled={!configured} className="btn-primary h-[52px]"><Send size={15} /> {agent.scope === 'chat' || agent.scope === 'text' ? 'Send' : 'Run agent'}</button>}
          </div>
          {meta?.examples && turns.length === 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {meta.examples.map((x) => <button key={x} disabled={!configured || busy} onClick={() => send(x)} className="rounded-full border border-line bg-white/70 px-3 py-1.5 text-[12.5px] text-ink-soft transition hover:border-[#22d3ee] hover:text-ink disabled:opacity-50">{x}</button>)}
            </div>
          )}
        </div>
      </Card>
      {err && <ErrorBanner message={err} />}

      {turns.length === 0 ? (
        <EmptyState icon={<Icon size={22} />} title={meta?.emptyTitle ?? 'Ready'} body={meta?.emptyBody ?? agent.summary} />
      ) : (
        <div className="space-y-4">
          {turns.length > 2 && <div className="flex justify-end"><button className="btn-ghost text-xs" onClick={() => setTurns([])}><Trash2 size={14} /> Clear</button></div>}
          <AnimatePresence initial={false}>
            {turns.map((t, i) => <TurnView key={i} t={t} onOpenTrip={(id) => nav(`/app/analysis/${id}`)} />)}
          </AnimatePresence>
          <div ref={end} />
        </div>
      )}
    </div>
  )
}

function TurnView({ t, onOpenTrip }: { t: Turn; onOpenTrip: (id: string) => void }) {
  const [copied, setCopied] = useState(false)
  if (t.role === 'user') {
    return (
      <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="flex justify-end">
        <div className="max-w-[80%] rounded-2xl rounded-br-md bg-gradient-to-br from-[#0e5a7a] to-[#12284a] px-4 py-2.5 text-sm text-white shadow">{t.text}</div>
      </motion.div>
    )
  }
  const trips = t.steps.filter((s) => s.tripId && s.name === 'analyze_trip')
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
      <Card className="overflow-hidden">
        {t.steps.length > 0 && (
          <div className="space-y-1.5 border-b border-line bg-white/40 px-5 py-3">
            {t.steps.map((s) => (
              <div key={s.id} className="flex items-center gap-2 text-[12.5px]">
                {s.state === 'running' ? <Loader2 size={14} className="animate-spin text-[#0891b2]" /> : s.state === 'ok' ? <CheckCircle2 size={14} className="text-[#14b8a6]" /> : <XCircle size={14} className="text-[#dc3c3d]" />}
                <span className="font-semibold text-ink">{TOOL_LABEL[s.name] ?? s.name}</span>
                {s.summary && s.summary !== 'ok' && <span className="truncate text-ink-soft">— {s.summary}</span>}
              </div>
            ))}
          </div>
        )}
        <div className="px-5 py-4">
          {t.thinking && !t.text && <div className="flex items-center gap-2 text-sm text-ink-soft"><span className="flex gap-1">{[0, 1, 2].map((k) => <span key={k} className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#0891b2]" style={{ animationDelay: `${k * 120}ms` }} />)}</span> Thinking…</div>}
          {t.text && <div className="prose-ai"><ReactMarkdown remarkPlugins={[remarkGfm]}>{t.text}</ReactMarkdown></div>}
          {t.error && <div className="mt-2"><ErrorBanner title="The agent stopped" message={t.error} /></div>}
        </div>
        {(t.done || trips.length > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-2.5 text-[12px] text-ink-soft">
            <div className="flex flex-wrap gap-2">
              {trips.map((s) => <button key={s.id} onClick={() => onOpenTrip(s.tripId!)} className="btn-secondary !px-3 !py-1.5 text-[12px]"><RouteIcon size={13} /> Open the analysis</button>)}
            </div>
            <div className="flex items-center gap-3">
              {t.usage && <span className="tabular">{(t.usage.input_tokens + t.usage.output_tokens).toLocaleString()} tokens</span>}
              {t.text && <button className="btn-ghost !px-2 !py-1 text-[12px]" onClick={() => { navigator.clipboard.writeText(t.text); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>
                {copied ? <Check size={13} /> : <ClipboardCopy size={13} />} {copied ? 'Copied' : 'Copy'}</button>}
            </div>
          </div>
        )}
      </Card>
    </motion.div>
  )
}
