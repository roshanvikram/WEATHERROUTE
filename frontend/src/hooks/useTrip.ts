import { useEffect, useState } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import type { Trip } from '../lib/types'
import { useApp } from './AppContext'

/** Loads the trip from the URL (or the last analysed trip), reusing the analyse response when we just navigated here. */
export function useTrip() {
  const { tripId } = useParams()
  const { lastTripId, setLastTripId } = useApp()
  const loc = useLocation()
  const id = tripId ?? lastTripId ?? null
  const passed = (loc.state as { trip?: Trip } | null)?.trip
  const [trip, setTrip] = useState<Trip | null>(passed && passed.id === id ? passed : null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(!trip && !!id)
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    if (!id) { setLoading(false); return }
    if (trip?.id === id) { setLoading(false); return }
    let alive = true
    setLoading(true)
    setError(null)
    api.trip(id).then((t) => { if (alive) { setTrip(t); setLastTripId(t.id) } })
      .catch((e) => {
        if (!alive) return
        if (e.status === 404 && id === lastTripId && !tripId) setLastTripId(null)
        setError(e.status === 404 ? 'This analysis no longer exists. It may have been deleted.' : e.message)
      })
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, nonce])

  return { id, trip, error, loading, reload: () => { setTrip(null); setNonce((n) => n + 1) } }
}
