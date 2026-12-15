import type mapboxgl from 'mapbox-gl'

export type MapLib = typeof mapboxgl
export type MapEngine = 'mapbox' | 'maplibre'

/**
 * Mapbox GL JS is the production renderer. Since v2 it refuses to draw anything without a valid access token,
 * so in tokenless demo mode we load MapLibre GL — the open-source, API-compatible fork of Mapbox GL — with an
 * OpenStreetMap basemap. Both are loaded lazily so only one engine is downloaded.
 */
export async function loadMapLib(token: string): Promise<{ lib: MapLib; engine: MapEngine }> {
  if (token) {
    const [m] = await Promise.all([import('mapbox-gl'), import('mapbox-gl/dist/mapbox-gl.css')])
    m.default.accessToken = token
    return { lib: m.default, engine: 'mapbox' }
  }
  const [m, worker] = await Promise.all([
    import('maplibre-gl'),
    // Bundle MapLibre's worker ourselves: its default relative worker URL does not survive bundling.
    import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'),
    import('maplibre-gl/dist/maplibre-gl.css'),
  ])
  const mod = m as unknown as { default?: MapLib } & MapLib & { setWorkerUrl?: (u: string) => void }
  ;(mod.setWorkerUrl ?? (mod.default as unknown as { setWorkerUrl: (u: string) => void }).setWorkerUrl)(worker.default)
  return { lib: mod.default ?? mod, engine: 'maplibre' }
}
