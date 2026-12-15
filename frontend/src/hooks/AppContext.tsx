import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { api } from '../lib/api'
import { auth } from './auth'
import type { AppConfig } from '../lib/types'

export interface Preferences { defaultLoad: number; defaultInterval: 10 | 25 | 50 }
const PREF_KEY = 'weatherroute.prefs'
const LAST_TRIP_KEY = 'weatherroute.lastTrip'
const DEFAULT_PREFS: Preferences = { defaultLoad: 35000, defaultInterval: 25 }

interface Ctx {
  config: AppConfig | null; configError: string | null
  prefs: Preferences; setPrefs: (p: Preferences) => void
  lastTripId: string | null; setLastTripId: (id: string | null) => void
}

const AppCtx = createContext<Ctx | null>(null)

export function AppProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [configError, setConfigError] = useState<string | null>(null)
  const [prefs, setPrefsState] = useState<Preferences>(() => {
    try { return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') } } catch { return DEFAULT_PREFS }
  })
  const [lastTripId, setLast] = useState<string | null>(() => localStorage.getItem(LAST_TRIP_KEY))

  // The remembered trip belongs to whoever was signed in: forget it when the account changes.
  useEffect(() => {
    let uid = auth.get()?.user.id ?? null
    return auth.subscribe(() => {
      const next = auth.get()?.user.id ?? null
      if (next !== uid) { uid = next; setLast(null); localStorage.removeItem(LAST_TRIP_KEY) }
    })
  }, [])
  useEffect(() => { api.config().then(setConfig).catch((e: Error) => setConfigError(e.message)) }, [])

  const setPrefs = (p: Preferences) => { setPrefsState(p); localStorage.setItem(PREF_KEY, JSON.stringify(p)) }
  const setLastTripId = (id: string | null) => {
    setLast(id)
    if (id) localStorage.setItem(LAST_TRIP_KEY, id)
    else localStorage.removeItem(LAST_TRIP_KEY)
  }
  return <AppCtx.Provider value={{ config, configError, prefs, setPrefs, lastTripId, setLastTripId }}>{children}</AppCtx.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useApp() {
  const ctx = useContext(AppCtx)
  if (!ctx) throw new Error('useApp must be used inside AppProvider')
  return ctx
}
