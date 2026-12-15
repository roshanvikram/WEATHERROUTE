import { useEffect, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { auth, useAuth } from '../hooks/auth'
import { api } from '../lib/api'

let verified: string | null = null

/** Sends signed-out visitors to /login and back to where they were going afterwards. */
export default function RequireAuth({ children }: { children: ReactNode }) {
  const session = useAuth()
  const loc = useLocation()
  useEffect(() => {
    // Check a stored token once per load; a revoked token clears the session (api.ts) and redirects here.
    if (session && verified !== session.token) {
      verified = session.token
      api.me().then(({ user }) => auth.setUser(user)).catch(() => { /* 401 handled in api.ts; offline keeps the session */ })
    }
  }, [session])
  if (!session) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />
  return <>{children}</>
}
