import { motion } from 'framer-motion'
import { ArrowDownUp, CalendarClock, CloudSun, Flag, Gauge, Loader2, MapPin, Route as RouteIcon, ShieldCheck, Weight } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import LocationInput from '../components/LocationInput'
import { Card, ErrorBanner, PageHeader, SourceBadge } from '../components/ui'
import { useApp } from '../hooks/AppContext'
import { api, ApiError } from '../lib/api'
import { tzName } from '../lib/format'
import type { Place } from '../lib/types'

const pad = (n: number) => String(n).padStart(2, '0')
const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const localTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`

const LOAD_PRESETS = [
  { label: 'Empty', value: 0 }, { label: '20k', value: 20000 }, { label: '30k', value: 30000 },
  { label: '40k', value: 40000 }, { label: '45k', value: 45000 },
]
const STAGES = ['Finding route alternatives', 'Placing weather checkpoints', 'Fetching forecasts for arrival times',
  'Scoring risk and ranking routes']

type Errors = Partial<Record<'origin' | 'destination' | 'date' | 'time' | 'load', string>>

export default function PlanRoute() {
  const { config, prefs, setLastTripId } = useApp()
  const navigate = useNavigate()
  const nextHour = useMemo(() => { const d = new Date(); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1); return d }, [])
  const [origin, setOrigin] = useState<Place | null>(null)
  const [destination, setDestination] = useState<Place | null>(null)
  const [date, setDate] = useState(localDate(nextHour))
  const [time, setTime] = useState(localTime(nextHour))
  const [load, setLoad] = useState<string>(String(prefs.defaultLoad))
  const [interval, setInterval_] = useState<10 | 25 | 50>(prefs.defaultInterval)
  const [errors, setErrors] = useState<Errors>({})
  const [submitting, setSubmitting] = useState(false)
  const [stage, setStage] = useState(0)
  const [apiError, setApiError] = useState<string | null>(null)

  const horizon = config ? new Date(config.weather.horizon_end) : null
  const maxDate = horizon ? localDate(horizon) : undefined

  useEffect(() => {
    if (!submitting) return
    setStage(0)
    const t = window.setInterval(() => setStage((s) => Math.min(s + 1, STAGES.length - 1)), 900)
    return () => window.clearInterval(t)
  }, [submitting])

  const validate = (): Errors => {
    const e: Errors = {}
    if (!origin) e.origin = 'Choose a starting location from the suggestions.'
    if (!destination) e.destination = 'Choose a destination from the suggestions.'
    if (origin && destination && Math.abs(origin.latitude - destination.latitude) < 1e-3 &&
      Math.abs(origin.longitude - destination.longitude) < 1e-3) e.destination = 'Destination must be different from the origin.'
    const dep = new Date(`${date}T${time}`)
    if (!date) e.date = 'Pick a departure date.'
    if (!time) e.time = 'Pick a departure time.'
    if (date && time) {
      if (isNaN(dep.getTime())) e.time = 'Enter a valid date and time.'
      else if (dep.getTime() < Date.now() - 3600_000) e.time = 'Departure is in the past.'
      else if (horizon && dep > horizon) e.date = `Forecasts only reach ${horizon.toLocaleDateString()}. Choose an earlier date.`
    }
    const n = Number(load)
    if (load.trim() === '' || !Number.isFinite(n) || !Number.isInteger(n)) e.load = 'Enter the load as a whole number of pounds.'
    else if (n < 0) e.load = 'Load cannot be negative.'
    else if (n > 100000) e.load = 'Load must be 100,000 lb or less.'
    return e
  }

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault()
    setApiError(null)
    const e = validate()
    setErrors(e)
    if (Object.keys(e).length) return
    setSubmitting(true)
    try {
      const trip = await api.analyze({
        origin: origin!, destination: destination!, departure_at: new Date(`${date}T${time}`).toISOString(),
        load_lbs: Number(load), interval_miles: interval,
      })
      setLastTripId(trip.id)
      navigate(`/app/analysis/${trip.id}`, { state: { trip } })
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Analysis failed. Please try again.'
      setApiError(msg)
    } finally {
      setSubmitting(false)
    }
  }

  const loadNum = Number(load)

  return (
    <div>
      <PageHeader title="Plan a route" eyebrow={<span className="label">Step 1 of 2</span>}
        subtitle="Tell us where, when and how heavy. We compare up to three routes against the forecast at the time you'll actually be at each point."
        actions={config && <><SourceBadge demo={config.routing.is_demo} label={config.routing.is_demo ? 'Demo routing' : 'Mapbox routing'} /><SourceBadge demo={false} label="Live forecasts" /></>} />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card className="p-6 md:p-8">
          <form onSubmit={submit} noValidate className="space-y-7">
            <fieldset className="space-y-4" disabled={submitting}>
              <legend className="label mb-3">Trip</legend>
              <LocationInput label="Origin" value={origin} onChange={setOrigin} placeholder="e.g. Chicago, IL" error={errors.origin}
                icon={<MapPin size={17} />} />
              <div className="flex justify-center">
                <button type="button" className="btn-ghost !py-1.5 text-xs" onClick={() => { setOrigin(destination); setDestination(origin) }}
                  aria-label="Swap origin and destination"><ArrowDownUp size={14} /> Swap</button>
              </div>
              <LocationInput label="Destination" value={destination} onChange={setDestination} placeholder="e.g. Denver, CO"
                error={errors.destination} icon={<Flag size={17} />} />
              {config?.geocoding.is_demo && (
                <p className="text-[13px] text-ink-soft">Offline mode: worldwide search is unreachable, so only ~70 major US cities are listed. Check the server's internet connection.</p>
              )}
            </fieldset>

            <fieldset className="grid gap-4 md:grid-cols-2" disabled={submitting}>
              <legend className="label mb-3">Departure <span className="normal-case tracking-normal">({tzName()})</span></legend>
              <div>
                <label htmlFor="dep-date" className="mb-1.5 block text-sm font-semibold">Date</label>
                <input id="dep-date" type="date" className="input" value={date} min={localDate(new Date())} max={maxDate}
                  onChange={(e) => setDate(e.target.value)} aria-invalid={!!errors.date} />
                {errors.date && <p className="mt-1.5 text-[13px] text-[#b02021]">{errors.date}</p>}
              </div>
              <div>
                <label htmlFor="dep-time" className="mb-1.5 block text-sm font-semibold">Time</label>
                <input id="dep-time" type="time" className="input" value={time} step={900}
                  onChange={(e) => setTime(e.target.value)} aria-invalid={!!errors.time} />
                {errors.time && <p className="mt-1.5 text-[13px] text-[#b02021]">{errors.time}</p>}
              </div>
            </fieldset>

            <fieldset className="grid gap-6 md:grid-cols-2" disabled={submitting}>
              <legend className="label mb-3">Truck</legend>
              <div>
                <label htmlFor="load" className="mb-1.5 block text-sm font-semibold">Load weight (lb)</label>
                <div className="relative">
                  <Weight size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-soft" />
                  <input id="load" className="input pl-10 tabular" inputMode="numeric" value={load}
                    onChange={(e) => setLoad(e.target.value.replace(/[^\d]/g, ''))} aria-invalid={!!errors.load} />
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {LOAD_PRESETS.map((p) => (
                    <button key={p.label} type="button" onClick={() => setLoad(String(p.value))}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${loadNum === p.value ? 'border-navy-900 bg-navy-900 text-white' : 'border-line bg-white text-ink-soft hover:text-ink'}`}>{p.label}</button>
                  ))}
                </div>
                {errors.load ? <p className="mt-1.5 text-[13px] text-[#b02021]">{errors.load}</p> : (
                  <p className="mt-1.5 text-[13px] text-ink-soft">
                    {loadNum > 40000 ? 'Over 40,000 lb: wind of 35 mph+ is treated as SEVERE, 45 mph+ as NO TRAVEL.'
                      : loadNum > 30000 ? 'Over 30,000 lb: wind of 45 mph+ is treated as NO TRAVEL.'
                        : 'At this load only the standard wind, rain and snow limits apply.'}
                  </p>
                )}
              </div>
              <div>
                <span className="mb-1.5 block text-sm font-semibold">Checkpoint interval</span>
                <div role="radiogroup" aria-label="Checkpoint interval" className="grid grid-cols-3 gap-2">
                  {([10, 25, 50] as const).map((v) => (
                    <button key={v} type="button" role="radio" aria-checked={interval === v} onClick={() => setInterval_(v)}
                      className={`rounded-xl border px-3 py-2.5 text-sm font-semibold transition ${interval === v ? 'border-navy-900 bg-navy-900 text-white' : 'border-line bg-white hover:border-navy-600'}`}>
                      {v} mi
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-[13px] text-ink-soft">Weather is checked every {interval} miles plus at the destination. Smaller = more detail.</p>
              </div>
            </fieldset>

            {apiError && <ErrorBanner title="We couldn't analyse this trip" message={apiError} />}

            <div className="flex flex-wrap items-center gap-4 border-t border-line pt-6">
              <button type="submit" className="btn-primary min-w-[200px] !py-3 text-[15px]" disabled={submitting}>
                {submitting ? <><Loader2 size={18} className="animate-spin" /> Analysing…</> : <><RouteIcon size={18} /> Analyse routes</>}
              </button>
              {submitting && (
                <motion.div key={stage} initial={{ opacity: 0, x: -4 }} animate={{ opacity: 1, x: 0 }} className="text-sm text-ink-soft" aria-live="polite">
                  {STAGES[stage]}…
                </motion.div>
              )}
            </div>
          </form>
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <h3 className="font-bold">How we decide</h3>
            <ol className="mt-3 space-y-3 text-sm text-ink-soft">
              {[
                [RouteIcon, 'Up to three real route alternatives from the routing service — never invented.'],
                [Gauge, 'A checkpoint every 10, 25 or 50 miles, with your arrival time at each one.'],
                [CloudSun, 'The hourly forecast for that place at that hour: wind, rain and snow.'],
                [ShieldCheck, 'Routes with any NO TRAVEL point are unsafe. The rest are ranked by severe miles, then high-risk miles, average risk, then time.'],
              ].map(([Icon, text], i) => {
                const I = Icon as typeof RouteIcon
                return <li key={i} className="flex gap-3"><I size={18} className="mt-0.5 shrink-0 text-navy-600" />{text as string}</li>
              })}
            </ol>
          </Card>
          <Card className="p-5">
            <div className="flex items-center gap-2 font-bold"><CalendarClock size={17} className="text-navy-600" /> Forecast window</div>
            <p className="mt-2 text-sm text-ink-soft">
              Forecasts reach {horizon ? horizon.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric' }) : '16 days ahead'}.
              Any part of a trip arriving later is marked “no data” — it is never guessed.
            </p>
          </Card>
        </div>
      </div>
    </div>
  )
}
