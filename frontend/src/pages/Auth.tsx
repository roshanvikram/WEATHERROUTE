import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertCircle, ArrowLeft, ArrowRight, Bot, BrainCircuit, Check, Eye, EyeOff, Loader2, Lock, Mail, ShieldCheck, User,
} from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import WeatherField from '../components/backdrop/WeatherField'
import Logo from '../components/Logo'
import { auth, useAuth } from '../hooks/auth'
import { api, ApiError } from '../lib/api'

type Mode = 'login' | 'signup'
type FieldErrors = Partial<Record<'name' | 'email' | 'password', string>>

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** Client-side hints that mirror the server's password rules (the server still decides). */
function passwordChecks(pw: string, email: string, name: string) {
  const local = email.split('@')[0]?.toLowerCase() ?? ''
  return [
    { ok: pw.length >= 8, label: 'At least 8 characters' },
    { ok: pw.length > 0 && !/^\d+$/.test(pw), label: 'Not only numbers' },
    { ok: /[a-zA-Z]/.test(pw) && /[^a-zA-Z]/.test(pw), label: 'Letters plus a number or symbol' },
    { ok: pw.length > 0 && !(local.length > 2 && pw.toLowerCase().includes(local)) && !(name.length > 2 && pw.toLowerCase().includes(name.toLowerCase())),
      label: 'Not your name or email' },
  ]
}

function strength(pw: string) {
  if (!pw) return 0
  let s = 0
  if (pw.length >= 8) s++
  if (pw.length >= 12) s++
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++
  if (/\d/.test(pw)) s++
  if (/[^a-zA-Z0-9]/.test(pw)) s++
  return Math.min(4, Math.max(1, s - (pw.length < 8 ? 1 : 0)))
}
const STRENGTH = [
  { label: '', color: 'bg-[#e3e8f0]' },
  { label: 'Weak', color: 'bg-[#ef4444]' },
  { label: 'Fair', color: 'bg-[#f59e0b]' },
  { label: 'Good', color: 'bg-[#0ea5e9]' },
  { label: 'Strong', color: 'bg-[#10b981]' },
]

function Field({ id, label, icon, error, children, aside }: { id: string; label: string; icon: ReactNode; error?: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <label htmlFor={id} className="text-[13px] font-semibold text-ink">{label}</label>
        {aside}
      </div>
      <div className={`group relative flex items-center rounded-xl border bg-white/90 shadow-[0_1px_2px_rgba(16,40,70,0.04)] transition focus-within:bg-white ${error ? 'border-[#f04438]/70 focus-within:ring-4 focus-within:ring-[#f04438]/15' : 'border-[#d5e3ec] focus-within:border-[#0891b2] focus-within:ring-4 focus-within:ring-[#0891b2]/15'}`}>
        <span className="pointer-events-none pl-3.5 text-ink-soft/70 group-focus-within:text-[#0891b2]">{icon}</span>
        {children}
      </div>
      <AnimatePresence initial={false}>
        {error && (
          <motion.p id={`${id}-error`} role="alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
            className="mt-1.5 flex items-start gap-1.5 text-[12.5px] text-[#b42318]"><AlertCircle size={14} className="mt-px shrink-0" />{error}</motion.p>
        )}
      </AnimatePresence>
    </div>
  )
}

const inputCls = 'auth-input w-full bg-transparent px-3 py-3 text-[15px] text-ink outline-none placeholder:text-ink-soft/50'

export default function AuthPage({ mode }: { mode: Mode }) {
  const session = useAuth()
  const nav = useNavigate()
  const loc = useLocation()
  const from = (loc.state as { from?: string } | null)?.from ?? '/app'

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [caps, setCaps] = useState(false)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [touched, setTouched] = useState(false)

  if (session) return <Navigate to={from} replace />

  const signup = mode === 'signup'
  const checks = passwordChecks(password, email, name)
  const score = strength(password)

  function validate(): FieldErrors {
    const e: FieldErrors = {}
    if (signup && !name.trim()) e.name = 'Enter your name.'
    if (!email.trim()) e.email = 'Enter your email address.'
    else if (!EMAIL_RE.test(email.trim())) e.email = 'That doesn’t look like an email address.'
    if (!password) e.password = 'Enter your password.'
    else if (signup && !checks.every((c) => c.ok)) e.password = 'Choose a password that meets every rule below.'
    return e
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault()
    setTouched(true)
    setFormError(null)
    const e = validate()
    setErrors(e)
    if (Object.keys(e).length) return
    setBusy(true)
    try {
      const s = signup
        ? await api.register(name.trim(), email.trim(), password)
        : await api.login(email.trim(), password)
      auth.set(s)
      nav(from, { replace: true })
    } catch (err) {
      if (err instanceof ApiError) {
        const d = (err.details ?? {}) as Record<string, string[] | undefined>
        const fe: FieldErrors = {}
        for (const k of ['name', 'email', 'password'] as const) if (d[k]?.length) fe[k] = d[k]!.join(' ')
        setErrors(fe)
        if (!Object.keys(fe).length) setFormError(err.status === 429 ? 'Too many attempts. Wait a minute and try again.' : err.message)
      } else setFormError('Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const onPwKey = (e: React.KeyboardEvent<HTMLInputElement>) => setCaps(e.getModifierState?.('CapsLock') ?? false)
  const live = (f: () => void) => { f(); if (touched) setErrors({}) }

  return (
    <div className="relative min-h-screen overflow-hidden bg-aurora text-ink">
      <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -right-40 -top-40 h-[560px] w-[560px] rounded-full bg-[#22d3ee]/30 blur-[110px] animate-drift-b" />
        <div className="absolute -left-20 top-1/2 h-[460px] w-[460px] rounded-full bg-[#0ea5e9]/22 blur-[110px] animate-drift-a" />
        <div className="absolute bottom-[-10%] right-[20%] h-[420px] w-[420px] rounded-full bg-[#2dd4bf]/20 blur-[120px] animate-drift-c" />
        <div className="absolute inset-0 bg-grid-light [mask-image:linear-gradient(to_bottom,black,transparent_70%)]" />
        <WeatherField theme="light" density={0.35} />
      </div>

      <div className="relative mx-auto grid min-h-screen max-w-7xl items-center gap-12 px-5 py-10 lg:grid-cols-[1.05fr_minmax(0,460px)] lg:px-10">
        {/* Story column */}
        <motion.div initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.5 }} className="hidden lg:block">
          <Link to="/" aria-label="WeatherRoute home"><Logo /></Link>
          <h1 className="mt-14 text-[52px] font-extrabold leading-[1.03] tracking-[-0.035em]">
            Your fleet’s weather<br /><span className="bg-gradient-to-r from-[#0e7490] via-[#0891b2] to-[#14b8a6] bg-clip-text text-transparent">co-pilot.</span>
          </h1>
          <p className="mt-5 max-w-md text-[17px] leading-relaxed text-ink-soft">
            Sign in to keep your trip analyses private to your account, and pick up where you left off on any device.
          </p>
          <ul className="mt-10 space-y-4">
            {[
              { icon: ShieldCheck, t: 'Exact safety rules', b: 'Wind, rain, snow and load limits applied to every checkpoint.' },
              { icon: BrainCircuit, t: 'Live deep learning', b: 'Networks trained on the latest Open-Meteo data for your location.' },
              { icon: Bot, t: 'Ten Claude agents', b: 'Briefings, what-ifs and memos grounded in your own trips.' },
            ].map(({ icon: I, t, b }, i) => (
              <motion.li key={t} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 + i * 0.08 }}
                className="flex max-w-md items-start gap-3.5 rounded-2xl border border-white/80 bg-white/55 p-4 shadow-[0_10px_30px_-18px_rgba(8,60,90,0.35)] backdrop-blur-xl">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#22d3ee]/25 to-[#2dd4bf]/15 text-[#0e7490]"><I size={19} /></span>
                <span><span className="block font-semibold">{t}</span><span className="text-[14px] text-ink-soft">{b}</span></span>
              </motion.li>
            ))}
          </ul>
        </motion.div>

        {/* Form column */}
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }} className="w-full">
          <div className="mb-6 flex items-center justify-between lg:hidden">
            <Link to="/" aria-label="WeatherRoute home"><Logo /></Link>
          </div>
          <div className="relative rounded-[28px] border border-white/90 bg-white/70 p-7 shadow-[0_40px_100px_-30px_rgba(8,60,90,0.35)] backdrop-blur-2xl sm:p-9">
            <div aria-hidden className="pointer-events-none absolute -top-px left-10 right-10 h-px bg-gradient-to-r from-transparent via-[#22d3ee]/80 to-transparent" />

            {/* Mode switch */}
            <div role="tablist" aria-label="Account" className="relative mb-7 grid grid-cols-2 rounded-xl border border-[#d5e3ec] bg-white/60 p-1 text-sm font-semibold">
              {(['login', 'signup'] as const).map((m) => (
                <Link key={m} to={m === 'login' ? '/login' : '/signup'} state={loc.state} replace role="tab" aria-selected={mode === m}
                  className={`relative z-10 rounded-lg py-2 text-center transition ${mode === m ? 'text-[#03121a]' : 'text-ink-soft hover:text-ink'}`}>
                  {mode === m && <motion.span layoutId="auth-tab" className="absolute inset-0 -z-10 rounded-lg bg-gradient-to-r from-[#22d3ee] to-[#7dd3fc]" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
                  {m === 'login' ? 'Sign in' : 'Create account'}
                </Link>
              ))}
            </div>

            <h2 className="text-[26px] font-extrabold tracking-tight">{signup ? 'Create your account' : 'Welcome back'}</h2>
            <p className="mt-1.5 text-[14px] text-ink-soft">{signup ? 'It takes less than a minute.' : 'Sign in to open your dashboard.'}</p>

            <AnimatePresence>
              {formError && (
                <motion.div role="alert" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                  className="mt-5 flex items-start gap-2 rounded-xl border border-[#fda29b] bg-[#fef3f2] px-3.5 py-3 text-[13.5px] text-[#b42318]">
                  <AlertCircle size={16} className="mt-0.5 shrink-0" />{formError}
                </motion.div>
              )}
            </AnimatePresence>

            <form onSubmit={submit} noValidate className="mt-6 space-y-4">
              {signup && (
                <Field id="name" label="Full name" icon={<User size={17} />} error={errors.name}>
                  <input id="name" autoComplete="name" className={inputCls} placeholder="Ana Rivera" value={name} maxLength={80}
                    aria-invalid={!!errors.name} aria-describedby={errors.name ? 'name-error' : undefined}
                    onChange={(e) => live(() => setName(e.target.value))} />
                </Field>
              )}
              <Field id="email" label="Email" icon={<Mail size={17} />} error={errors.email}>
                <input id="email" type="email" autoComplete="email" inputMode="email" className={inputCls} placeholder="you@company.com" value={email}
                  aria-invalid={!!errors.email} aria-describedby={errors.email ? 'email-error' : undefined} autoFocus={!signup}
                  onChange={(e) => live(() => setEmail(e.target.value))} />
              </Field>
              <Field id="password" label="Password" icon={<Lock size={17} />} error={errors.password}
                aside={caps ? <span className="text-[12px] font-semibold text-[#b54708]">Caps Lock is on</span> : undefined}>
                <input id="password" type={show ? 'text' : 'password'} autoComplete={signup ? 'new-password' : 'current-password'} className={inputCls}
                  placeholder={signup ? 'Create a password' : 'Your password'} value={password} maxLength={128}
                  aria-invalid={!!errors.password} aria-describedby={errors.password ? 'password-error' : undefined}
                  onKeyUp={onPwKey} onKeyDown={onPwKey} onChange={(e) => live(() => setPassword(e.target.value))} />
                <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}
                  className="mr-1.5 rounded-lg p-2 text-ink-soft transition hover:bg-[#eef6fa] hover:text-ink">{show ? <EyeOff size={17} /> : <Eye size={17} />}</button>
              </Field>

              {signup && (
                <div className="rounded-xl border border-[#d5e3ec] bg-white/60 p-3.5">
                  <div className="flex items-center gap-3">
                    <div className="grid flex-1 grid-cols-4 gap-1.5" aria-hidden>
                      {[1, 2, 3, 4].map((i) => <span key={i} className={`h-1.5 rounded-full transition-colors duration-300 ${score >= i ? STRENGTH[score].color : 'bg-[#e3e8f0]'}`} />)}
                    </div>
                    <span className="w-14 text-right text-[12px] font-semibold text-ink" aria-live="polite">{STRENGTH[score].label}</span>
                  </div>
                  <ul className="mt-3 grid grid-cols-1 gap-1.5 text-[12.5px] sm:grid-cols-2">
                    {checks.map((c) => (
                      <li key={c.label} className={`flex items-center gap-1.5 transition-colors ${c.ok ? 'text-[#067647]' : 'text-ink-soft'}`}>
                        <span className={`grid h-4 w-4 place-items-center rounded-full ${c.ok ? 'bg-[#10b981]/20' : 'bg-[#e3e8f0]'}`}>{c.ok && <Check size={11} strokeWidth={3} />}</span>{c.label}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <button type="submit" disabled={busy}
                className="group mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#22d3ee] to-[#7dd3fc] py-3.5 text-[15px] font-bold text-[#03121a] shadow-[0_14px_40px_-12px_rgba(34,211,238,0.9)] transition hover:brightness-110 disabled:cursor-wait disabled:opacity-70">
                {busy ? <><Loader2 size={18} className="animate-spin" /> {signup ? 'Creating account…' : 'Signing in…'}</>
                  : <>{signup ? 'Create account' : 'Sign in'} <ArrowRight size={18} className="transition group-hover:translate-x-0.5" /></>}
              </button>
            </form>

            <p className="mt-6 text-center text-[14px] text-ink-soft">
              {signup ? 'Already have an account? ' : 'New to WeatherRoute? '}
              <Link to={signup ? '/login' : '/signup'} state={loc.state} replace className="font-semibold text-[#0891b2] hover:underline">
                {signup ? 'Sign in' : 'Create an account'}
              </Link>
            </p>
          </div>
          <Link to="/" className="mx-auto mt-6 flex w-fit items-center gap-1.5 text-[13px] text-ink-soft hover:text-ink"><ArrowLeft size={14} /> Back to home</Link>
        </motion.div>
      </div>
    </div>
  )
}
