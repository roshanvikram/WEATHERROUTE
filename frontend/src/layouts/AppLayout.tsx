import { AnimatePresence, motion } from 'framer-motion'
import { ChevronDown, ChevronsLeft, ChevronsRight, LogOut, Menu, Plus, Search, Settings, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import WeatherField from '../components/backdrop/WeatherField'
import Logo from '../components/Logo'
import { SourceBadge } from '../components/ui'
import { useApp } from '../hooks/AppContext'
import { auth, useAuth } from '../hooks/auth'
import { api } from '../lib/api'
import { ALL_NAV, NAV_GROUPS, type NavItem } from './nav'

function isActive(pathname: string, item: NavItem) {
  return item.end ? pathname === item.to : pathname === item.to || pathname.startsWith(item.to + '/')
}

function Nav({ onNavigate, layoutId, collapsed }: { onNavigate?: () => void; layoutId: string; collapsed?: boolean }) {
  const { lastTripId } = useApp()
  const loc = useLocation()
  const [q, setQ] = useState('')
  const [shut, setShut] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('weatherroute.navgroups') ?? '[]') } catch { return [] } })
  const toggleGroup = (t: string) => setShut((s) => { const n = s.includes(t) ? s.filter((x) => x !== t) : [...s, t]; localStorage.setItem('weatherroute.navgroups', JSON.stringify(n)); return n })
  const needle = q.trim().toLowerCase()
  useEffect(() => {
    const t = setTimeout(() => document.querySelector('aside nav [aria-current="page"]')?.scrollIntoView({ block: 'center' }), 60)
    return () => clearTimeout(t)
  }, [loc.pathname])
  const groups = [...NAV_GROUPS, { title: 'Account', items: [{ to: '/app/settings', label: 'Settings', icon: Settings, hint: 'Defaults and data sources' }] }]
    .map((g) => ({ ...g, items: g.items.filter((i) => !needle || `${i.label} ${i.hint}`.toLowerCase().includes(needle)) }))
    .filter((g) => g.items.length)
  return (
    <nav className="flex flex-col gap-3" aria-label="Main">
      {!collapsed && (
        <label className="relative block">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft/70" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a feature" aria-label="Find a feature"
            className="w-full rounded-xl border border-white/80 bg-white/55 py-2 pl-8 pr-3 text-[13px] text-ink placeholder:text-ink-soft/60 outline-none backdrop-blur focus:border-[#22d3ee] focus:ring-4 focus:ring-[#22d3ee]/15" />
        </label>
      )}
      {groups.map((g) => {
        const hasActive = g.items.some((i) => isActive(loc.pathname, i as NavItem))
        const isOpen = collapsed || !!needle || hasActive || !shut.includes(g.title)
        return (
        <div key={g.title} className="flex flex-col gap-0.5">
          {!collapsed ? (
            <button onClick={() => toggleGroup(g.title)} aria-expanded={isOpen} className="group mb-1 flex items-center justify-between rounded-md px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-soft/70 hover:text-ink">
              <span className="flex items-center gap-1.5">{g.title}{(g.title === 'Deep Learning' || g.title === 'AI Agents') && <span className="rounded bg-gradient-to-r from-[#0ea5e9] to-[#6366f1] px-1 py-px text-[8.5px] tracking-normal text-white">NEW</span>}</span>
              <ChevronDown size={12} className={`transition ${isOpen ? '' : '-rotate-90'}`} />
            </button>
          ) : <div className="mx-auto mb-1 h-px w-6 bg-[#0e7490]/15" />}
          {isOpen && g.items.map((item) => {
            const { to, label, icon: Icon } = item
            const target = 'trip' in item && item.trip && lastTripId ? `${to}/${lastTripId}` : to
            const active = isActive(loc.pathname, item as NavItem)
            return (
              <NavLink key={to} to={target} end={'end' in item ? item.end : false} onClick={onNavigate} aria-current={active ? 'page' : undefined}
                title={collapsed ? label : item.hint}
                className={`relative flex items-center gap-3 rounded-xl px-3 py-[7px] text-[13.5px] font-medium transition ${collapsed ? 'justify-center' : ''} ${active ? 'text-[#03121a] font-semibold' : 'text-ink-soft hover:bg-white/60 hover:text-ink'}`}>
                {active && (
                  <motion.span layoutId={layoutId} className="absolute inset-0 rounded-xl border border-white bg-gradient-to-r from-[#22d3ee]/35 via-white/70 to-white/60 shadow-[0_8px_20px_-12px_rgba(8,145,178,0.6),inset_0_1px_0_white]"
                    transition={{ type: 'spring', stiffness: 400, damping: 34 }}>
                    <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-[#0891b2] shadow-[0_0_10px_#22d3ee]" />
                  </motion.span>
                )}
                <Icon size={17} strokeWidth={2} aria-hidden className="relative shrink-0" />
                {!collapsed && <span className="relative truncate">{label}</span>}
              </NavLink>
            )
          })}
        </div>
        )
      })}
      {!groups.length && <div className="px-3 text-[12px] text-ink-soft">No feature matches “{q}”.</div>}
    </nav>
  )
}

function DataSources() {
  const { config, configError } = useApp()
  if (configError) return <div className="rounded-xl bg-[#dc3c3d]/15 p-2.5 text-xs text-[#8f1b1c]">API unreachable: {configError}</div>
  if (!config) return null
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl border border-white/80 bg-white/50 px-3 py-2 backdrop-blur" title="Data sources in use">
      <span className="relative flex h-1.5 w-1.5 shrink-0"><span className="absolute inset-0 rounded-full bg-[#3fd8c0] animate-ping-soft" /><span className="relative h-1.5 w-1.5 rounded-full bg-[#3fd8c0]" /></span>
      <SourceBadge demo={config.routing.is_demo} label={config.routing.is_demo ? 'Demo' : config.routing.source === 'osrm' ? 'OSRM roads' : 'Mapbox'} />
      <SourceBadge demo={false} label="Open-Meteo" />
    </div>
  )
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?'
}

function UserChip({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const session = useAuth()
  const nav = useNavigate()
  if (!session) return null
  const { user } = session
  const signOut = async () => {
    try { await api.logout() } catch { /* already signed out on the server */ }
    auth.set(null)
    nav('/login', { replace: true })
  }
  return (
    <div className={`flex items-center gap-2.5 rounded-xl border border-white/80 bg-white/55 p-2 backdrop-blur ${collapsed ? 'flex-col' : ''}`}>
      <Link to="/app/settings" onClick={onNavigate} title={`${user.name} · ${user.email}`}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-[#0ea5e9] to-[#2dd4bf] text-[13px] font-bold text-white">{initials(user.name)}</Link>
      {!collapsed && (
        <Link to="/app/settings" onClick={onNavigate} className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold text-ink">{user.name}</div>
          <div className="truncate text-[11.5px] text-ink-soft">{user.email}</div>
        </Link>
      )}
      <button onClick={signOut} aria-label="Sign out" title="Sign out"
        className="rounded-lg p-2 text-ink-soft transition hover:bg-white hover:text-[#b42318]"><LogOut size={16} /></button>
    </div>
  )
}

function SidebarBody({ onNavigate, layoutId, collapsed }: { onNavigate?: () => void; layoutId: string; collapsed?: boolean }) {
  return (
    <>
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-24 -top-24 h-72 w-72 rounded-full bg-[#22d3ee]/30 blur-[90px] animate-drift-a" />
        <div className="absolute -bottom-24 -right-24 h-72 w-72 rounded-full bg-[#2dd4bf]/22 blur-[90px] animate-drift-c" />
        <WeatherField theme="light" density={0.3} />
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col gap-4">
        <Link to="/app/plan" onClick={onNavigate} title="New analysis"
          className="flex shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#22d3ee] to-[#7dd3fc] px-3 py-2.5 text-sm font-semibold text-[#03121a] shadow-[0_10px_30px_-10px_rgba(34,211,238,0.9)] transition hover:brightness-110">
          <Plus size={16} /> {!collapsed && 'New analysis'}
        </Link>
        <div className="sidebar-scroll -mr-2 min-h-0 flex-1 overflow-y-auto pr-2 [mask-image:linear-gradient(to_bottom,black_92%,transparent)]"><Nav onNavigate={onNavigate} layoutId={layoutId} collapsed={collapsed} /></div>
        {!collapsed && <div className="shrink-0"><DataSources /></div>}
        <div className="shrink-0"><UserChip collapsed={collapsed} onNavigate={onNavigate} /></div>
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
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('weatherroute.sidebar') === 'collapsed')
  const toggle = () => setCollapsed((c) => { localStorage.setItem('weatherroute.sidebar', c ? 'open' : 'collapsed'); return !c })
  const loc = useLocation()
  const current = ALL_NAV.find((n) => isActive(loc.pathname, n)) ?? (loc.pathname.startsWith('/app/settings') ? { label: 'Settings' } : undefined)
  const group = NAV_GROUPS.find((g) => g.items.some((i) => i === current))
  const W = collapsed ? 84 : 272
  return (
    <div className="relative min-h-screen bg-aurora transition-[padding] duration-300">
      <style>{`@media (min-width:1024px){.wr-shell{padding-left:${W}px}.wr-bg{left:${W}px}}`}</style>
      <div className="wr-shell transition-[padding] duration-300">
      {/* Light animated canvas behind the content */}
      <div aria-hidden className="wr-bg pointer-events-none fixed inset-0 overflow-hidden transition-[left] duration-300">
        <div className="absolute -right-40 -top-40 h-[560px] w-[560px] rounded-full bg-[#22d3ee]/30 blur-[110px] animate-drift-b" />
        <div className="absolute -left-20 top-1/2 h-[460px] w-[460px] rounded-full bg-[#0ea5e9]/22 blur-[110px] animate-drift-a" />
        <div className="absolute bottom-[-10%] right-[20%] h-[420px] w-[420px] rounded-full bg-[#2dd4bf]/20 blur-[120px] animate-drift-c" />
        <div className="absolute inset-0 bg-grid-light [mask-image:linear-gradient(to_bottom,black,transparent_70%)]" />
        <WeatherField theme="light" density={0.35} />
      </div>

      <aside className="fixed inset-y-0 left-0 z-30 hidden flex-col overflow-hidden border-r border-white/80 bg-gradient-to-b from-[#e3f6fb]/80 via-white/55 to-[#e6f7f6]/75 px-3 py-5 shadow-[8px_0_40px_-20px_rgba(8,60,90,0.35)] backdrop-blur-2xl transition-[width] duration-300 lg:flex" style={{ width: W }}>
        <div className={`relative mb-4 flex items-center ${collapsed ? 'justify-center' : 'justify-between px-2'}`}>
          <Link to="/" aria-label="WeatherRoute home">{collapsed ? <Logo className="[&>span:last-child]:hidden" /> : <Logo />}</Link>
        </div>
        <SidebarBody layoutId="nav-active" collapsed={collapsed} />
        <button onClick={toggle} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="relative mt-3 flex items-center justify-center gap-2 rounded-xl border border-white/80 bg-white/40 py-2 text-[12px] text-ink-soft hover:bg-white/70 hover:text-ink">
          {collapsed ? <ChevronsRight size={16} /> : <><ChevronsLeft size={16} /> Collapse</>}
        </button>
      </aside>

      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-white/80 bg-white/60 px-4 py-3 backdrop-blur-2xl lg:hidden">
        <Link to="/"><Logo /></Link>
        <button aria-label="Open menu" onClick={() => setOpen(true)} className="rounded-lg p-2 text-ink"><Menu /></button>
      </header>
      <AnimatePresence>
        {open && (
          <motion.div className="fixed inset-0 z-40 bg-navy-950/50 backdrop-blur-sm lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            exit={{ opacity: 0 }} onClick={() => setOpen(false)}>
            <motion.aside initial={{ x: -290 }} animate={{ x: 0 }} exit={{ x: -290 }} transition={{ type: 'tween', duration: 0.22 }}
              className="relative flex h-full w-[284px] flex-col bg-gradient-to-b from-[#e3f6fb] via-[#f4fbfd] to-[#e6f7f6] px-3 py-5" onClick={(e) => e.stopPropagation()}>
              <div className="relative mb-5 flex items-center justify-between px-2"><Logo />
                <button aria-label="Close menu" onClick={() => setOpen(false)} className="text-ink-soft"><X /></button></div>
              <SidebarBody onNavigate={() => setOpen(false)} layoutId="nav-active-m" />
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="no-print sticky top-0 z-20 hidden border-b border-white/70 bg-white/45 backdrop-blur-2xl lg:block">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between px-8 py-3">
          <div className="flex items-center gap-2 text-[13px] text-ink-soft">
            <span>{group?.title ?? 'Workspace'}</span><span className="text-ink-soft/40">/</span><span className="font-semibold text-ink">{current?.label ?? 'WeatherRoute'}</span>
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
    </div>
  )
}
