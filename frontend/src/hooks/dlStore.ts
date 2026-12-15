import { useSyncExternalStore } from 'react'
import { api } from '../lib/api'
import type { DlLab, Place } from '../lib/types'

/** One live deep-learning run shared by all ten DL pages: pick a place once, every page reads the same models. */
interface DlState { place: Place | null; load: number; lab: DlLab | null; loading: boolean; error: string | null; live: boolean }

const KEY = 'weatherroute.dl'
const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') } catch { return null } })()
let state: DlState = { place: saved?.place ?? null, load: saved?.load ?? 0, lab: null, loading: false, error: null, live: saved?.live ?? true }
const subs = new Set<() => void>()
let ctrl: AbortController | null = null

function set(patch: Partial<DlState>) {
  state = { ...state, ...patch }
  localStorage.setItem(KEY, JSON.stringify({ place: state.place, load: state.load, live: state.live }))
  subs.forEach((f) => f())
}

export async function train(refresh = false) {
  const p = state.place
  if (!p) return
  ctrl?.abort()
  const c = (ctrl = new AbortController())
  set({ loading: true, error: null })
  try {
    const lab = await api.dlLab(p.latitude, p.longitude, state.load, refresh, c.signal)
    if (!c.signal.aborted) set({ lab, loading: false })
  } catch (e) {
    if (!c.signal.aborted) set({ error: (e as Error).message, loading: false })
  }
}

export const dl = {
  setPlace: (place: Place | null) => { set({ place, lab: null }); if (place) train() },
  setLoad: (load: number) => { if (load !== state.load) { set({ load, lab: null }); train() } },
  setLive: (live: boolean) => set({ live }),
  train,
}

export function useDl(): DlState {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => state)
}

/** True when the shown result belongs to the current place + load. */
export const labMatches = (s: DlState) => !!s.lab && !!s.place && Math.abs(s.lab.latitude - Math.round(s.place.latitude * 100) / 100) < 0.006
  && Math.abs(s.lab.longitude - Math.round(s.place.longitude * 100) / 100) < 0.006 && s.lab.load_lbs === s.load
