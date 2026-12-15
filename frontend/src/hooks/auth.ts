import { useSyncExternalStore } from 'react'
import type { AuthSession, AuthUser } from '../lib/types'

/** The signed-in session, kept in localStorage and shared across components and tabs. */
const KEY = 'weatherroute.auth'
const listeners = new Set<() => void>()

function read(): AuthSession | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as AuthSession | null
    return s && typeof s.token === 'string' && s.user ? s : null
  } catch { return null }
}

let current = read()
const emit = () => listeners.forEach((l) => l())

window.addEventListener('storage', (e) => { if (e.key === KEY) { current = read(); emit() } })

export const auth = {
  get: () => current,
  token: () => current?.token ?? null,
  set(s: AuthSession | null) {
    current = s
    if (s) localStorage.setItem(KEY, JSON.stringify(s))
    else localStorage.removeItem(KEY)
    emit()
  },
  setUser(user: AuthUser) { if (current) auth.set({ ...current, user }) },
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } },
}

export function useAuth() {
  return useSyncExternalStore(auth.subscribe, auth.get)
}
