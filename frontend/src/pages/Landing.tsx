import { animate, motion, useInView, useMotionValue, useSpring, useTransform, type MotionValue } from 'framer-motion'
import {
  ArrowRight, BarChart3, Bot, BrainCircuit, Clock, CloudRain, CloudSun, Gauge, History, Map, Route as RouteIcon, ShieldCheck, Snowflake, Sparkles, Wind,
} from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Backdrop } from '../components/backdrop/WeatherField'
import Logo from '../components/Logo'
import { useAuth } from '../hooks/auth'
import { RiskBadge } from '../components/ui'
import type { RiskLabel } from '../lib/types'

/* ------------------------------------------------------------------ */
/* Hero illustration (clearly labelled; not live data)                 */
/* ------------------------------------------------------------------ */

// Illustrative sustained-wind profile (mph) along a route, one bar per checkpoint.
const WIND = [12, 15, 14, 19, 23, 27, 31, 38, 33, 26, 21, 17, 14]
const levelOf = (v: number): RiskLabel => (v >= 55 ? 'NO TRAVEL' : v >= 45 ? 'SEVERE' : v >= 35 ? 'HIGH' : v >= 25 ? 'MODERATE' : 'LOW')
const LEVEL_COLOR: Record<RiskLabel, string> = { LOW: '#3fd8c0', MODERATE: '#fbb315', HIGH: '#f18a59', SEVERE: '#dc3c3d', 'NO TRAVEL': '#7a1426' }

function useParallax() {
  const x = useMotionValue(0), y = useMotionValue(0)
  const sx = useSpring(x, { stiffness: 60, damping: 18 }), sy = useSpring(y, { stiffness: 60, damping: 18 })
  const onMove = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    x.set((e.clientX - r.left) / r.width - 0.5); y.set((e.clientY - r.top) / r.height - 0.5)
  }
  const onLeave = () => { x.set(0); y.set(0) }
  return { sx, sy, onMove, onLeave }
}

function Float({ children, sx, sy, depth, className, delay = 0 }: { children: ReactNode; sx: MotionValue<number>; sy: MotionValue<number>; depth: number; className: string; delay?: number }) {
  const tx = useTransform(sx, (v) => v * depth), ty = useTransform(sy, (v) => v * depth)
  return (
    <motion.div style={{ x: tx, y: ty }} className={`absolute z-10 ${className}`}>
      <motion.div initial={{ opacity: 0, y: 18, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ delay, duration: 0.6, ease: [0.2, 0.7, 0.2, 1] }}>
        <div className="animate-float" style={{ animationDelay: `${delay}s`, animationDuration: `${7 + Math.abs(depth) / 10}s` }}>{children}</div>
      </motion.div>
    </motion.div>
  )
}

function HeroConsole({ sx, sy }: { sx: MotionValue<number>; sy: MotionValue<number> }) {
  const H = 190, max = 50
  const peak = WIND.indexOf(Math.max(...WIND))
  const rx = useTransform(sy, (v) => v * -6), ry = useTransform(sx, (v) => v * 8)
  return (
    <div className="relative mx-auto w-full max-w-[600px] [perspective:1200px]" role="img"
      aria-label="Illustration: wind along a route, with one checkpoint in the HIGH band and a recommended alternative">
      <motion.div style={{ rotateX: rx, rotateY: ry }} initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.2 }}
        className="glass-dark relative rounded-3xl p-6">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40">Illustration</div>
            <div className="mt-1 font-display text-lg font-bold text-white">Wind along Route B</div>
            <div className="text-xs text-white/50">Sustained wind at each checkpoint, at arrival time</div>
          </div>
          <div className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-white/70">
            <Wind size={12} /> mph
          </div>
        </div>
        <svg viewBox={`0 0 ${WIND.length * 38} ${H + 26}`} className="mt-5 block w-full overflow-visible">
          <defs>
            <pattern id="hatch-l" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill="rgba(56,189,248,0.10)" /><line x1="0" y1="0" x2="0" y2="6" stroke="#38bdf8" strokeWidth="2.2" />
            </pattern>
            <linearGradient id="peak" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f18a59" /><stop offset="1" stopColor="#c2410c" /></linearGradient>
          </defs>
          {[25, 35].map((th) => {
            const y = H - (th / max) * H
            return (
              <g key={th}>
                <line x1="0" x2={WIND.length * 38} y1={y} y2={y} stroke={th === 25 ? '#fbb315' : '#f18a59'} strokeOpacity="0.55" strokeDasharray="4 5" />
                <text x={WIND.length * 38} y={y - 5} textAnchor="end" fontSize="10" fill="rgba(255,255,255,0.55)">{th} mph · {th === 25 ? 'MODERATE' : 'HIGH'}</text>
              </g>
            )
          })}
          {WIND.map((v, i) => {
            const bh = (v / max) * H
            const isPeak = i === peak
            return (
              <g key={i}>
                <motion.rect x={i * 38 + 5} width="28" rx="5" fill={isPeak ? 'url(#peak)' : 'url(#hatch-l)'}
                  stroke={isPeak ? 'none' : 'rgba(56,189,248,0.5)'} strokeWidth="1"
                  initial={{ height: 0, y: H }} animate={{ height: bh, y: H - bh }} transition={{ delay: 0.5 + i * 0.06, duration: 0.7, ease: 'easeOut' }} />
                <motion.rect x={i * 38 + 9} width="20" height="3" rx="1.5" fill={LEVEL_COLOR[levelOf(v)]}
                  initial={{ opacity: 0, y: H }} animate={{ opacity: 1, y: H - bh - 9 }} transition={{ delay: 0.6 + i * 0.06, duration: 0.7 }} />
                <text x={i * 38 + 19} y={H + 18} textAnchor="middle" fontSize="10" fill="rgba(255,255,255,0.4)">{i * 25}</text>
              </g>
            )
          })}
          <motion.g initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.6 }}>
            <rect x={peak * 38 - 22} y={H - (WIND[peak] / max) * H - 44} width="82" height="24" rx="12" fill="white" />
            <text x={peak * 38 + 19} y={H - (WIND[peak] / max) * H - 28} textAnchor="middle" fontSize="11" fontWeight="700" fill="#0b1b33">{WIND[peak]} mph · HIGH</text>
          </motion.g>
        </svg>
        <div className="mt-1 text-right text-[10px] text-white/35">miles from origin</div>
      </motion.div>

      <Float sx={sx} sy={sy} depth={34} delay={1.1} className="-right-2 -top-12 sm:-right-10">
        <div className="glass-dark flex items-center gap-3 rounded-2xl bg-[#062431]/70 px-4 py-3">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-[#00b894] to-[#0e7c66] text-sm font-bold text-white">A</div>
          <div><div className="text-sm font-semibold text-white">Route A · northern</div><div className="text-[11px] text-white/50">0 severe · 0 high-risk miles</div></div>
          <RiskBadge level="LOW" size="sm" />
        </div>
      </Float>
      <Float sx={sx} sy={sy} depth={-28} delay={1.35} className="-left-6 top-[40%] hidden sm:block lg:-left-20">
        <div className="glass-dark flex items-center gap-3 rounded-2xl bg-[#062431]/70 px-4 py-3">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-[#f47230] to-[#b8461a] text-sm font-bold text-white">B</div>
          <div><div className="text-sm font-semibold text-white">Checkpoint · mile 175</div><div className="text-[11px] text-white/50">38 mph wind, 45,000 lb load</div></div>
        </div>
      </Float>
      <Float sx={sx} sy={sy} depth={22} delay={1.6} className="-bottom-28 right-2 sm:-right-8">
        <div className="glass-dark w-[270px] rounded-2xl bg-[#062431]/70 p-4">
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#3fd8c0]"><Sparkles size={12} /> Recommendation</div>
          <div className="mt-1.5 text-sm font-semibold text-white">Take Route A</div>
          <p className="mt-0.5 text-[12px] leading-snug text-white/55">Route B is SEVERE at mile 175: 38 mph with over 40,000 lb. A stays LOW.</p>
          <div className="mt-2.5 flex gap-1.5"><RiskBadge level="LOW" size="sm" /><RiskBadge level="SEVERE" size="sm" /></div>
        </div>
      </Float>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Small pieces                                                        */
/* ------------------------------------------------------------------ */

function CountUp({ to, suffix = '' }: { to: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true })
  const [v, setV] = useState(0)
  useEffect(() => {
    if (!inView) return
    const c = animate(0, to, { duration: 1.2, ease: 'easeOut', onUpdate: (x) => setV(Math.round(x)) })
    return () => c.stop()
  }, [inView, to])
  return <span ref={ref} className="tabular">{v}{suffix}</span>
}

// Facts about the product itself (not usage claims).
const FACTS = [
  { n: 3, s: '', label: 'route alternatives compared' },
  { n: 5, s: '', label: 'risk levels, fixed thresholds' },
  { n: 48, s: ' h', label: 'forecast timeline on the map' },
]

const EASE = [0.2, 0.7, 0.2, 1] as const
const fade = { initial: { opacity: 0, y: 22 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: '-60px' }, transition: { duration: 0.55, ease: EASE } }

function Section({ id, eyebrow, title, sub, children }: { id?: string; eyebrow: string; title: ReactNode; sub?: string; children: ReactNode }) {
  return (
    <section id={id} className="relative mx-auto max-w-7xl scroll-mt-24 px-6 py-24">
      <motion.div {...fade} className="max-w-2xl">
        <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#67e8f9]"><span className="h-px w-6 bg-[#67e8f9]" />{eyebrow}</div>
        <h2 className="mt-3 text-3xl font-extrabold text-white md:text-[42px] md:leading-[1.1]">{title}</h2>
        {sub && <p className="mt-4 text-lg text-white/55">{sub}</p>}
      </motion.div>
      <div className="mt-12">{children}</div>
    </section>
  )
}

/* Bento visuals (decorative; the real views live in the app) */
function MiniHeat() {
  const rows = 6, cols = 16
  return (
    <div>
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }}>
        {Array.from({ length: rows * cols }, (_, i) => {
          const r = Math.floor(i / cols), c = i % cols
          const d = Math.hypot(c - 9 + r * 1.1, (r - 1.2) * 1.5)
          const lvl = d < 1.5 ? 3 : d < 2.9 ? 2 : d < 4.4 ? 1 : 0
          const color = ['rgba(63,216,192,0.22)', '#fbb315cc', '#f18a59', '#dc3c3d'][lvl]
          return <motion.span key={i} className="aspect-square rounded-[4px]" style={{ background: color }}
            initial={{ opacity: 0, scale: 0.5 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }} transition={{ delay: (r + c) * 0.025 }} />
        })}
      </div>
      <div className="mt-2 flex justify-between text-[10px] text-white/35"><span>↓ leave later · route mile →</span><span>Departure-window heatmap</span></div>
    </div>
  )
}

function MiniRoutes() {
  const paths = ['M10 90 C 60 80, 90 40, 150 35 S 230 20, 270 15', 'M10 90 C 70 100, 140 85, 190 60 S 250 25, 270 15', 'M10 90 C 40 50, 90 15, 160 12 S 240 8, 270 15']
  const colors = ['#257de0', '#f47230', '#00b894']
  return (
    <svg viewBox="0 0 280 105" className="w-full">
      {paths.map((d, i) => (
        <motion.path key={i} d={d} fill="none" stroke={colors[i]} strokeWidth={i === 2 ? 4 : 2.5} strokeLinecap="round" opacity={i === 2 ? 1 : 0.6}
          initial={{ pathLength: 0 }} whileInView={{ pathLength: 1 }} viewport={{ once: true }} transition={{ duration: 1.3, delay: i * 0.25 }} />
      ))}
      <circle cx="10" cy="90" r="5" fill="white" /><circle cx="270" cy="15" r="5" fill="#0b1b33" stroke="white" strokeWidth="2.5" />
    </svg>
  )
}

function MiniGauge() {
  const rows: [string, string, number][] = [['Any load', 'No travel at 55+ mph', 100], ['> 30,000 lb', 'No travel at 45+ mph', 82], ['> 40,000 lb', 'Severe at 35+ mph', 64]]
  return (
    <div className="space-y-3">
      {rows.map(([l, r, w], i) => (
        <div key={i}>
          <div className="flex justify-between text-[11px] text-white/55"><span>{l}</span><span>{r}</span></div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/10">
            <motion.div className="h-full rounded-full bg-gradient-to-r from-[#3fd8c0] via-[#fbb315] to-[#dc3c3d]"
              initial={{ width: 0 }} whileInView={{ width: `${w}%` }} viewport={{ once: true }} transition={{ duration: 1, delay: 0.2 + i * 0.15 }} />
          </div>
        </div>
      ))}
    </div>
  )
}

function MiniTimeline() {
  return (
    <div className="pt-2">
      <div className="relative h-2 rounded-full bg-white/10">
        <motion.div className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#38bdf8] to-[#38bdf8]" initial={{ width: '8%' }} whileInView={{ width: '62%' }} viewport={{ once: true }} transition={{ duration: 1.6 }} />
        <motion.div className="absolute -top-1.5 h-5 w-5 -translate-x-1/2 rounded-full border-2 border-white bg-[#38bdf8] shadow-lg" initial={{ left: '8%' }} whileInView={{ left: '62%' }} viewport={{ once: true }} transition={{ duration: 1.6 }} />
      </div>
      <div className="mt-3 flex justify-between text-[10px] text-white/40"><span>Depart</span><span>+12 h</span><span>+24 h</span><span>+36 h</span><span>+48 h</span></div>
    </div>
  )
}

function MiniBars() {
  const v = [40, 62, 48, 75, 55, 88, 70]
  return (
    <div className="flex h-24 items-end gap-2">
      {v.map((h, i) => (
        <motion.div key={i} className={`flex-1 rounded-t-md ${i === v.length - 2 ? 'bg-[#38bdf8]' : 'hatch text-[#38bdf8]/60 ring-1 ring-inset ring-[#38bdf8]/40'}`}
          initial={{ height: 0 }} whileInView={{ height: `${h}%` }} viewport={{ once: true }} transition={{ duration: 0.7, delay: i * 0.06 }} />
      ))}
    </div>
  )
}

const BENTO: { icon: typeof Wind; title: string; body: string; span: string; visual: ReactNode }[] = [
  { icon: Clock, title: 'Forecast at the hour you arrive', body: 'Every checkpoint is rated with the forecast for the hour the truck gets there — and the departure-window heatmap shows how leaving later changes the risk.', span: 'lg:col-span-4', visual: <MiniHeat /> },
  { icon: RouteIcon, title: 'Three real alternatives', body: 'Up to three drivable routes. If fewer exist, you see fewer — never padded.', span: 'lg:col-span-2', visual: <MiniRoutes /> },
  { icon: Gauge, title: 'Load-aware wind rules', body: 'Heavier trailers get stricter crosswind limits, built into every rating.', span: 'lg:col-span-2', visual: <MiniGauge /> },
  { icon: CloudSun, title: '48-hour weather timeline', body: 'Scrub the forecast along the route on a live heatmap with the truck’s expected position.', span: 'lg:col-span-2', visual: <MiniTimeline /> },
  { icon: BarChart3, title: 'Analytics & history', body: 'Every analysis is saved. Compare routes and study risk over time.', span: 'lg:col-span-2', visual: <MiniBars /> },
]

const STEPS = [
  { n: '01', icon: Map, title: 'Enter the trip', body: 'Origin, destination, departure, load and checkpoint spacing (10, 25 or 50 mi).' },
  { n: '02', icon: RouteIcon, title: 'Sample every route', body: 'Checkpoints along each route, each with its own arrival time.' },
  { n: '03', icon: CloudSun, title: 'Forecast at arrival', body: 'Wind, rain and snow from Open-Meteo for that place and hour, in batched requests.' },
  { n: '04', icon: ShieldCheck, title: 'Rank by safety', body: 'Fewest severe miles, then high-risk miles, then average risk, then time.' },
]

const BANDS: { icon: typeof Wind; title: string; rows: [RiskLabel, string][] }[] = [
  { icon: Wind, title: 'Wind', rows: [['LOW', '< 25 mph'], ['MODERATE', '25–34'], ['HIGH', '35–44'], ['SEVERE', '45–54'], ['NO TRAVEL', '55+']] },
  { icon: CloudRain, title: 'Rain', rows: [['LOW', '< 0.10 in/hr'], ['MODERATE', '0.10–0.25'], ['HIGH', '0.25–0.50'], ['SEVERE', '0.50–1.00'], ['NO TRAVEL', '> 1.00']] },
  { icon: Snowflake, title: 'Snow', rows: [['LOW', '< 0.5 in/hr'], ['MODERATE', '0.5–1.0'], ['HIGH', '1.0–2.0'], ['SEVERE', '2.0–3.0'], ['NO TRAVEL', '> 3.0']] },
]

/* ------------------------------------------------------------------ */

export default function Landing() {
  const session = useAuth()
  const { sx, sy, onMove, onLeave } = useParallax()
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 24)
    on(); window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])

  return (
    <div className="min-h-screen overflow-x-clip bg-[#03121a] text-white">
      {/* Floating pill navigation */}
      <div className="fixed inset-x-0 top-4 z-50 px-4">
        <header className={`mx-auto flex max-w-6xl items-center justify-between rounded-2xl px-4 py-3 transition-all duration-300 ${scrolled ? 'glass-dark bg-[#041d27]/70' : 'border border-white/10 bg-white/[0.03] backdrop-blur-md'}`}>
          <Logo light />
          <nav className="hidden items-center gap-7 text-sm text-white/65 md:flex">
            <a href="#capabilities" className="transition hover:text-white">Capabilities</a>
            <a href="#how" className="transition hover:text-white">How it works</a>
            <a href="#safety" className="transition hover:text-white">Safety rules</a>
          </nav>
          <div className="flex items-center gap-2">
            {session
              ? <Link to="/app" className="hidden rounded-xl px-3 py-2 text-sm font-semibold text-white/80 hover:text-white sm:block">Dashboard</Link>
              : <Link to="/login" className="hidden rounded-xl px-3 py-2 text-sm font-semibold text-white/80 hover:text-white sm:block">Sign in</Link>}
            <Link to="/app/plan" className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-sm font-semibold text-navy-900 transition hover:bg-white/90">Plan a route <ArrowRight size={16} /></Link>
          </div>
        </header>
      </div>

      {/* Hero */}
      <section className="relative flex min-h-[100svh] items-center overflow-hidden" onMouseMove={onMove} onMouseLeave={onLeave}>
        <Backdrop theme="dark" />
        <div className="absolute inset-y-0 left-0 w-[60%] bg-[radial-gradient(ellipse_at_30%_50%,rgba(7,12,29,0.7),transparent_70%)]" aria-hidden />
        <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-[#03121a]" aria-hidden />
        <div className="relative mx-auto grid w-full max-w-7xl items-center gap-20 px-6 pb-28 pt-36 lg:grid-cols-[1.02fr_1fr]">
          <div>
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}
              className="inline-flex items-center gap-2 rounded-full border border-[#38bdf8]/30 bg-[#38bdf8]/10 px-3 py-1.5 text-xs font-medium text-[#a5f3fc]">
              <span className="relative flex h-2 w-2"><span className="absolute inset-0 rounded-full bg-[#3fd8c0] animate-ping-soft" /><span className="relative h-2 w-2 rounded-full bg-[#3fd8c0]" /></span>
              Weather-aware routing for trucking
            </motion.div>
            <motion.h1 initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.08 }}
              className="mt-6 text-[44px] font-extrabold leading-[1.02] tracking-[-0.035em] md:text-[72px]">
              Every mile forecast.<br /><span className="text-gradient">One safe route.</span>
            </motion.h1>
            <motion.p initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.16 }}
              className="mt-6 max-w-xl text-lg leading-relaxed text-white/60">
              WeatherRoute checks wind, rain and snow at the exact hour your truck reaches each stretch of road — then tells you, in plain words, which route to take.
            </motion.p>
            <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.24 }} className="mt-9 flex flex-wrap gap-3">
              <Link to="/app/plan" className="group inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#22d3ee] to-[#7dd3fc] px-6 py-3.5 font-semibold text-[#03121a] shadow-[0_12px_40px_-10px_rgba(14,165,233,0.8)] transition hover:brightness-110">
                Plan a route <ArrowRight size={18} className="transition group-hover:translate-x-0.5" />
              </Link>
              <Link to={session ? '/app' : '/signup'} className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-6 py-3.5 font-semibold text-white backdrop-blur transition hover:bg-white/10">{session ? 'Open dashboard' : 'Create account'}</Link>
            </motion.div>
            <motion.dl initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5 }} className="mt-14 grid max-w-lg grid-cols-3 gap-6">
              {FACTS.map((f) => (
                <div key={f.label}>
                  <dt className="sr-only">{f.label}</dt>
                  <dd className="font-display text-4xl font-extrabold"><CountUp to={f.n} suffix={f.s} /></dd>
                  <div className="mt-1 text-[13px] leading-snug text-white/45">{f.label}</div>
                </div>
              ))}
            </motion.dl>
          </div>
          <div className="pb-12 lg:pb-0"><HeroConsole sx={sx} sy={sy} /></div>
        </div>
      </section>

      {/* Data sources strip (attribution, not endorsements) */}
      <div className="border-y border-white/5 bg-white/[0.02]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-12 gap-y-3 px-6 py-6 text-sm text-white/40">
          <span className="text-[11px] uppercase tracking-[0.16em]">Data from</span>
          <span className="font-semibold text-white/60">Open-Meteo forecasts</span>
          <span className="font-semibold text-white/60">Mapbox Directions</span>
          <span className="font-semibold text-white/60">OpenStreetMap</span>
          <span className="font-semibold text-white/60">Claude by Anthropic</span>
        </div>
      </div>

      {/* Intelligence: deep learning + AI agents */}
      <section className="relative mx-auto max-w-7xl px-6 pt-24">
        <div className="grid gap-5 md:grid-cols-2">
          {[
            { icon: BrainCircuit, tag: '10 deep-learning features', title: 'Neural networks trained on live weather', to: '/app/dl/nowcast', cta: 'Open the DL lab',
              body: 'Pick any place: an ensemble wind nowcast, gust and hazard-probability networks, an autoencoder anomaly detector, weather regimes, analog days and saliency maps — trained in seconds on the last 92 days of live data, each scored against a baseline.',
              items: ['Neural wind nowcast', 'Hazard probability', 'Anomaly detector', 'Explainable AI'] },
            { icon: Bot, tag: '10 Claude AI agents', title: 'Agents that use the real tools', to: '/app/ai/copilot', cta: 'Meet the copilot',
              body: 'A dispatch copilot, a plain-English trip planner, driver briefings, what-if scenarios, live re-checks and more. Every number they quote comes from a tool call to the live analysis — and they can never recommend an unsafe route.',
              items: ['Dispatch copilot', 'NL trip planner', 'What-if agent', 'Live re-check'] },
          ].map((c) => (
            <motion.div key={c.title} {...fade} className="group relative overflow-hidden rounded-[28px] border border-white/10 bg-white/[0.04] p-8 backdrop-blur-xl">
              <div aria-hidden className="absolute -right-24 -top-24 h-64 w-64 rounded-full bg-[#22d3ee]/15 blur-3xl transition group-hover:bg-[#22d3ee]/25" />
              <div className="relative">
                <div className="inline-flex items-center gap-2 rounded-full border border-[#67e8f9]/30 bg-[#22d3ee]/10 px-3 py-1 text-[12px] font-semibold text-[#a5f3fc]"><c.icon size={14} /> {c.tag}</div>
                <h3 className="mt-4 text-2xl font-bold text-white">{c.title}</h3>
                <p className="mt-3 text-[15px] leading-relaxed text-white/60">{c.body}</p>
                <div className="mt-5 flex flex-wrap gap-2">{c.items.map((x) => <span key={x} className="rounded-full bg-white/[0.06] px-3 py-1 text-[12px] text-white/70 ring-1 ring-white/10">{x}</span>)}</div>
                <Link to={c.to} className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-[#67e8f9] transition group-hover:gap-2.5">{c.cta} <ArrowRight size={15} /></Link>
              </div>
            </motion.div>
          ))}
        </div>
      </section>

      {/* Problem */}
      <section className="relative mx-auto max-w-5xl px-6 py-28 text-center">
        <motion.p {...fade} className="text-2xl font-semibold leading-snug text-white/35 md:text-[34px] md:leading-[1.3]">
          Routing apps optimise for minutes. <span className="text-white">A loaded trailer in a 45 mph crosswind is a different trip</span> from the same road on a calm day.
          <span className="text-white"> WeatherRoute turns hourly forecasts into a route decision</span> a driver can understand at a glance.
        </motion.p>
      </section>

      <Section id="capabilities" eyebrow="Capabilities" title={<>Built for the cab<br className="hidden md:block" /> and the control room</>}>
        <div className="grid gap-4 lg:grid-cols-6">
          {BENTO.map(({ icon: Icon, title, body, span, visual }, i) => (
            <motion.div key={title} {...fade} transition={{ ...fade.transition, delay: i * 0.06 }}
              className={`glass-dark group relative overflow-hidden rounded-3xl p-6 transition hover:border-white/20 ${span}`}>
              <div className="absolute -right-16 -top-16 h-40 w-40 rounded-full bg-[#38bdf8]/10 blur-3xl transition group-hover:bg-[#38bdf8]/25" aria-hidden />
              <div className="grid h-10 w-10 place-items-center rounded-xl border border-white/10 bg-white/5 text-[#7dd3fc]"><Icon size={19} /></div>
              <h3 className="mt-4 text-lg font-bold text-white">{title}</h3>
              <p className="mt-1.5 text-[15px] text-white/50">{body}</p>
              <div className="mt-6" aria-hidden>{visual}</div>
            </motion.div>
          ))}
          <motion.div {...fade} className="glass-dark relative overflow-hidden rounded-3xl p-6 lg:col-span-6">
            <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
              <div className="flex items-start gap-4">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/5 text-[#3fd8c0]"><ShieldCheck size={19} /></div>
                <div>
                  <h3 className="text-lg font-bold">Never an unsafe pick</h3>
                  <p className="mt-1 max-w-xl text-[15px] text-white/50">Any NO TRAVEL checkpoint marks a route unsafe. If every route is unsafe, WeatherRoute says “no safe route” instead of picking the least-bad one.</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {(['LOW', 'MODERATE', 'HIGH', 'SEVERE', 'NO TRAVEL'] as RiskLabel[]).map((l) => <RiskBadge key={l} level={l} />)}
              </div>
            </div>
          </motion.div>
        </div>
      </Section>

      <Section id="how" eyebrow="How it works" title="From address to decision in four steps">
        <div className="relative grid gap-8 md:grid-cols-2 lg:grid-cols-4">
          <motion.div className="absolute left-0 right-0 top-6 hidden h-px origin-left bg-gradient-to-r from-[#38bdf8] via-[#38bdf8] to-[#3fd8c0] lg:block"
            initial={{ scaleX: 0 }} whileInView={{ scaleX: 1 }} viewport={{ once: true }} transition={{ duration: 1.4, ease: 'easeInOut' }} aria-hidden />
          {STEPS.map(({ n, icon: Icon, title, body }, i) => (
            <motion.div key={n} {...fade} transition={{ ...fade.transition, delay: 0.2 + i * 0.12 }} className="relative">
              <div className="relative grid h-12 w-12 place-items-center rounded-2xl border border-white/15 bg-[#062431] text-[#7dd3fc] shadow-[0_0_0_6px_#03121a]"><Icon size={20} /></div>
              <div className="mt-5 font-display text-xs font-bold tracking-widest text-white/35">STEP {n}</div>
              <h3 className="mt-1 text-lg font-bold">{title}</h3>
              <p className="mt-1.5 text-[15px] text-white/50">{body}</p>
            </motion.div>
          ))}
        </div>
      </Section>

      <Section id="safety" eyebrow="Safety rules" title="Transparent thresholds. No black box."
        sub="Wind, rain and snow are rated separately, then the truck-load rules apply. The most dangerous result wins, and the reason is written next to the rating.">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1.1fr]">
          {BANDS.map(({ icon: Icon, title, rows }, i) => (
            <motion.div key={title} {...fade} transition={{ ...fade.transition, delay: i * 0.08 }} className="glass-dark rounded-3xl p-5">
              <div className="flex items-center gap-2 font-bold"><Icon size={18} className="text-[#7dd3fc]" /> {title}</div>
              <ul className="mt-4 space-y-2.5">
                {rows.map(([lvl, rule]) => (
                  <li key={lvl} className="flex items-center justify-between gap-2 text-[13px] text-white/75"><span className="tabular">{rule}</span><RiskBadge level={lvl} size="sm" /></li>
                ))}
              </ul>
            </motion.div>
          ))}
          <motion.div {...fade} transition={{ ...fade.transition, delay: 0.24 }} className="relative overflow-hidden rounded-3xl border border-[#38bdf8]/30 bg-gradient-to-br from-[#0ea5e9]/20 to-[#22d3ee]/10 p-5">
            <div className="flex items-center gap-2 font-bold"><Gauge size={18} className="text-[#7dd3fc]" /> Truck load</div>
            <ul className="mt-4 space-y-3 text-[13.5px] text-white/80">
              <li className="flex gap-2.5"><ShieldCheck size={17} className="mt-0.5 shrink-0 text-[#3fd8c0]" />Wind 55 mph or more: no travel at any load.</li>
              <li className="flex gap-2.5"><ShieldCheck size={17} className="mt-0.5 shrink-0 text-[#3fd8c0]" />Over 30,000 lb in 45–54 mph wind: no travel.</li>
              <li className="flex gap-2.5"><ShieldCheck size={17} className="mt-0.5 shrink-0 text-[#3fd8c0]" />Over 40,000 lb in 35–44 mph wind: severe.</li>
              <li className="flex gap-2.5"><ShieldCheck size={17} className="mt-0.5 shrink-0 text-[#3fd8c0]" />Missing forecasts show as “no data” — never filled in.</li>
            </ul>
          </motion.div>
        </div>
      </Section>

      <section className="mx-auto max-w-7xl px-6 pb-24">
        <motion.div {...fade} className="relative overflow-hidden rounded-[32px] border border-white/10 px-8 py-20 text-center md:px-16">
          <Backdrop theme="dark" />
          <div className="relative">
            <h2 className="text-3xl font-extrabold md:text-5xl">Check your next load <span className="text-gradient">before it rolls.</span></h2>
            <p className="mx-auto mt-4 max-w-xl text-white/55">Pick two places, a departure time and your load. It takes about a minute.</p>
            <div className="mt-9 flex flex-wrap justify-center gap-3">
              <Link to="/app/plan" className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3.5 font-semibold text-navy-900 hover:bg-white/90"><Map size={18} /> Plan a route</Link>
              <Link to="/app/history" className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-6 py-3.5 font-semibold backdrop-blur hover:bg-white/10"><History size={18} /> Trip history</Link>
            </div>
          </div>
        </motion.div>
      </section>

      <footer className="border-t border-white/5">
        <div className="mx-auto flex max-w-7xl flex-col gap-8 px-6 py-12 md:flex-row md:items-start md:justify-between">
          <div className="max-w-sm">
            <Logo light />
            <p className="mt-3 text-sm text-white/45">Weather-aware truck routing. Routes by Mapbox, forecasts by Open-Meteo.</p>
          </div>
          <div className="grid grid-cols-2 gap-12 text-sm">
            <div className="space-y-2"><div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/35">Product</div>
              <Link to="/app/plan" className="block text-white/55 hover:text-white">Plan a route</Link>
              <Link to="/app/analytics" className="block text-white/55 hover:text-white">Analytics</Link>
              <Link to="/app/settings" className="block text-white/55 hover:text-white">Risk thresholds</Link></div>
            <div className="space-y-2"><div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/35">Data</div>
              <a href="https://open-meteo.com/" className="block text-white/55 hover:text-white" target="_blank" rel="noreferrer">Open-Meteo</a>
              <a href="https://www.mapbox.com/" className="block text-white/55 hover:text-white" target="_blank" rel="noreferrer">Mapbox</a>
              <a href="https://www.openstreetmap.org/copyright" className="block text-white/55 hover:text-white" target="_blank" rel="noreferrer">OpenStreetMap</a></div>
          </div>
        </div>
        <div className="border-t border-white/5 py-5 text-center text-xs text-white/35">Weather information supports, and does not replace, the driver’s judgement and official warnings.</div>
      </footer>
    </div>
  )
}
