import { AnimatePresence, motion } from 'framer-motion'
import { BarChart3, CloudSun, History, LayoutDashboard, Map, Menu, Plus, Route, Settings, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import WeatherField from '../components/backdrop/WeatherField'
import Logo from '../components/Logo'
import { SourceBadge } from '../components/ui'
import { useApp } from '../hooks/AppContext'

const NAV = [
  { to: '/app', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/app/plan', label: 'Plan a Route', icon: Map },
  { to: '/app/analysis', label: 'Route Analysis', icon: Route },
  { to: '/app/weather', label: 'Weather Intelligence', icon: CloudSun },
  { to: '/app/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/app/history', label: 'Trip History', icon: History },
  { to: '/app/settings', label: 'Settings', icon: Settings },
]

function Nav({ onNavigate, layoutId }: { onNavigate?: () => void; layoutId: string }) {
  const { lastTripId } = useApp()
  const loc = useLocation()
  return (
    <nav className="flex flex-col gap-1" aria-label="Main">
      <div className="mb-1 px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/30">Workspace</div>
      {NAV.map(({ to, label, icon: Icon, end }) => {
        const target = (to === '/app/analysis' || to === '/app/weather') && lastTripId ? `${to}/${lastTripId}` : to
        const active = end ? loc.pathname === to : loc.pathname.startsWith(to)
        return (
          <NavLink key={to} to={target} end={end} onClick={onNavigate} aria-current={active ? 'page' : undefined}
            className={`relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] font-medium transition ${active ? 'text-white' : 'text-white/55 hover:bg-white/[0.04] hover:text-white'}`}>
            {active && (
              <motion.span layoutId={layoutId} className="absolute inset-0 rounded-xl border border-white/10 bg-gradient-to-r from-[#4f6bff]/30 to-[#8b5cff]/10"
                transition={{ type: 'spring', stiffness: 400, damping: 34 }}>
                <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-[#8f9bff]" />
              </motion.span>
            )}
            <Icon size={18} strokeWidth={2} aria-hidden className="relative" />
            <span className="relative">{label}</span>
          </NavLink>
        )
      })}
    </nav>
  )
}

function DataSources() {
  const { config, configError } = useApp()
  if (configError) return <div className="rounded-xl bg-[#dc3c3d]/15 p-3 text-xs text-white/80">API unreachable: {configError}</div>
  if (!config) return null
  return (
    <div className="space-y-2.5 rounded-2xl border border-white/10 bg-white/[0.04] p-3.5 backdrop-blur">
      <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/40">
        <span className="relative flex h-1.5 w-1.5"><span className="absolute inset-0 rounded-full bg-[#3fd8c0] animate-ping-soft" /><span className="relative h-1.5 w-1.5 rounded-full bg-[#3fd8c0]" /></span>
        Data sources
      </div>
      <div className="flex items-center justify-between text-xs text-white/75">Routing <SourceBadge demo={config.routing.is_demo} label={config.routing.is_demo ? 'Demo' : 'Mapbox'} /></div>
      <div className="flex items-center justify-between text-xs text-white/75">Weather <SourceBadge demo={false} label="Open-Meteo" /></div>
    </div>
  )
}

function SidebarBody({ onNavigate, layoutId }: { onNavigate?: () => void; layoutId: string }) {
  return (
    <>
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-24 -top-24 h-72 w-72 rounded-full bg-[#4f6bff]/25 blur-[90px]" />
        <div className="absolute -bottom-24 -right-24 h-72 w-72 rounded-full bg-[#8b5cff]/20 blur-[90px]" />
        <WeatherField theme="dark" density={0.35} className="opacity-60" />
      </div>
      <div className="relative flex h-full flex-col gap-7">
        <Nav onNavigate={onNavigate} layoutId={layoutId} />
        <Link to="/app/plan" onClick={onNavigate}
          className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#4f6bff] to-[#7c5cff] px-3 py-2.5 text-sm font-semibold text-white shadow-[0_10px_30px_-10px_rgba(110,100,255,0.9)] transition hover:brightness-110">
          <Plus size={16} /> New analysis
        </Link>
        <div className="mt-auto"><DataSources /></div>
      </div>
    </>
  )
}

function UtcClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t) }, [])
  return (
    <span className="tabular text-[13px] text-ink-soft">
      {now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} · {now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
    </span>
  )
}

export default function AppLayout() {
  const [open, setOpen] = useState(false)
  const loc = useLocation()
  const current = NAV.find((n) => (n.end ? loc.pathname === n.to : loc.pathname.startsWith(n.to)))
  return (
    <div className="relative min-h-screen bg-[#f3f5fb] lg:pl-[272px]">
      {/* Light animated canvas behind the content */}
      <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden lg:left-[272px]">
        <div className="absolute -right-40 -top-40 h-[520px] w-[520px] rounded-full bg-[#7c8cff]/14 blur-[110px] animate-drift-b" />
        <div className="absolute -left-20 top-1/2 h-[420px] w-[420px] rounded-full bg-[#3fd8c0]/10 blur-[110px] animate-drift-a" />
        <div className="absolute inset-0 bg-grid-light [mask-image:linear-gradient(to_bottom,black,transparent_70%)]" />
        <WeatherField theme="light" density={0.35} />
      </div>

      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[272px] flex-col bg-[#070c1d] px-4 py-6 lg:flex">
        <Link to="/" className="relative mb-7 px-2"><Logo light /></Link>
        <SidebarBody layoutId="nav-active" />
      </aside>

      <header className="sticky top-0 z-30 flex items-center justify-between bg-[#070c1d] px-4 py-3 lg:hidden">
        <Link to="/"><Logo light /></Link>
        <button aria-label="Open menu" onClick={() => setOpen(true)} className="rounded-lg p-2 text-white"><Menu /></button>
      </header>
      <AnimatePresence>
        {open && (
          <motion.div className="fixed inset-0 z-40 bg-navy-950/50 backdrop-blur-sm lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            exit={{ opacity: 0 }} onClick={() => setOpen(false)}>
            <motion.aside initial={{ x: -290 }} animate={{ x: 0 }} exit={{ x: -290 }} transition={{ type: 'tween', duration: 0.22 }}
              className="relative flex h-full w-[272px] flex-col bg-[#070c1d] px-4 py-5" onClick={(e) => e.stopPropagation()}>
              <div className="relative mb-6 flex items-center justify-between px-2"><Logo light />
                <button aria-label="Close menu" onClick={() => setOpen(false)} className="text-white/70"><X /></button></div>
              <SidebarBody onNavigate={() => setOpen(false)} layoutId="nav-active-m" />
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="sticky top-0 z-20 hidden border-b border-white/60 bg-white/55 backdrop-blur-xl lg:block">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between px-8 py-3">
          <div className="flex items-center gap-2 text-[13px] text-ink-soft">
            <span>Workspace</span><span className="text-ink-soft/40">/</span><span className="font-semibold text-ink">{current?.label ?? 'WeatherRoute'}</span>
          </div>
          <UtcClock />
        </div>
      </div>

      <main className="relative mx-auto max-w-[1440px] px-4 py-6 md:px-8 md:py-8">
        <motion.div key={loc.pathname} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: [0.2, 0.7, 0.2, 1] }}>
          <Outlet />
        </motion.div>
      </main>
    </div>
  )
}
