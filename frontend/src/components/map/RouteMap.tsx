import type * as mapboxgl from 'mapbox-gl'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../../hooks/AppContext'
import { fmtDateTime, fmtMiles, fmtNum } from '../../lib/format'
import { levelToLabel, RISK, riskStyle, routeColor, routeLetter } from '../../lib/risk'
import type { Checkpoint, Route, SeriesPoint } from '../../lib/types'
import { loadMapLib, type MapEngine, type MapLib } from './engine'

export type HeatMetric = 'risk' | 'wind' | 'rain' | 'snow'

interface Props {
  routes: Route[]
  selectedIndex: number
  onSelectRoute?: (index: number) => void
  onSelectCheckpoint?: (cp: Checkpoint) => void
  selectedCheckpointId?: number | null
  origin: { label: string; lat: number; lon: number }
  destination: { label: string; lat: number; lon: number }
  /** When set, the map shows forecast conditions at this hour offset from departure instead of at arrival time. */
  heat?: { hour: number; metric: HeatMetric; departure: string }
  className?: string
}

// Metric scales (value at which the heat weight saturates) tied to the risk thresholds.
const METRIC_MAX: Record<HeatMetric, number> = { risk: 5, wind: 55, rain: 1.0, snow: 3.0 }

function valueAt(cp: Checkpoint, hour: number, metric: HeatMetric): number | null {
  const p: SeriesPoint | undefined = cp.hourly_series[hour]
  if (!p) return null
  if (metric === 'risk') return p.level
  if (metric === 'wind') return p.wind_mph
  if (metric === 'rain') return p.rain_in_hr
  return p.snow_in_hr
}

const OSM_STYLE: mapboxgl.StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster', tileSize: 256, maxzoom: 19,
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    },
  },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#eef2f7' } },
    { id: 'osm', type: 'raster', source: 'osm', paint: { 'raster-saturation': -0.85, 'raster-contrast': -0.1, 'raster-opacity': 0.9 } },
  ],
}

function popupHtml(cp: Checkpoint, routeName: string) {
  const s = riskStyle(cp.risk.overall)
  return `<div style="font-family:Inter Variable,sans-serif;min-width:220px;padding:12px 14px">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
      <strong style="font-size:13px;color:#13203a">Checkpoint ${cp.sequence + 1} · ${fmtMiles(cp.distance_miles, 0)}</strong>
      <span style="background:${s.color};color:${cp.risk.overall === 'MODERATE' ? '#0b0b0b' : '#fff'};border-radius:99px;padding:2px 8px;font-size:11px;font-weight:700">${cp.risk.overall ?? 'NO DATA'}</span>
    </div>
    <div style="font-size:12px;color:#55627a;margin-top:2px">${routeName} · arrive ${fmtDateTime(cp.eta)}</div>
    <div style="display:grid;grid-template-columns:auto auto;gap:2px 14px;margin-top:8px;font-size:12px;color:#13203a">
      <span>Wind</span><b>${fmtNum(cp.wind_mph, 1, 'mph')}</b>
      <span>Gusts</span><b>${fmtNum(cp.gust_mph, 1, 'mph')}</b>
      <span>Rain</span><b>${fmtNum(cp.rain_in_hr, 2, 'in/hr')}</b>
      <span>Snow</span><b>${fmtNum(cp.snow_in_hr, 2, 'in/hr')}</b>
    </div>
    <div style="font-size:11px;color:#55627a;margin-top:8px">Full analysis in the side panel.</div>
  </div>`
}

export default function RouteMap({ routes, selectedIndex, onSelectRoute, onSelectCheckpoint, selectedCheckpointId,
  origin, destination, heat, className = '' }: Props) {
  const { config } = useApp()
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<mapboxgl.Map | null>(null)
  const popupRef = useRef<mapboxgl.Popup | null>(null)
  const markersRef = useRef<mapboxgl.Marker[]>([])
  const truckRef = useRef<mapboxgl.Marker | null>(null)
  const [ready, setReady] = useState(false)
  const libRef = useRef<MapLib | null>(null)
  const [engine, setEngine] = useState<MapEngine | null>(null)
  const [mapError, setMapError] = useState<string | null>(null)
  const callbacks = useRef({ onSelectRoute, onSelectCheckpoint })
  callbacks.current = { onSelectRoute, onSelectCheckpoint }

  const token = config?.map.mapbox_public_token || import.meta.env.VITE_MAPBOX_TOKEN || ''
  const selected = routes[selectedIndex] ?? routes[0]

  // ---- create map once config is known ----
  useEffect(() => {
    if (!container.current || !config) return
    let disposed = false
    let cleanup = () => {}
    loadMapLib(token).then(({ lib, engine: eng }) => {
      if (disposed || !container.current) return
      libRef.current = lib
      setEngine(eng)
      cleanup = createMap(lib)
    }).catch((e: Error) => setMapError(`Map library failed to load: ${e.message}`))
    return () => { disposed = true; cleanup() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, token])

  function createMap(gl: MapLib): () => void {
    let map: mapboxgl.Map
    try {
      map = new gl.Map({
        container: container.current!,
        style: token ? 'mapbox://styles/mapbox/light-v11' : OSM_STYLE,
        bounds: [[Math.min(origin.lon, destination.lon), Math.min(origin.lat, destination.lat)],
          [Math.max(origin.lon, destination.lon), Math.max(origin.lat, destination.lat)]],
        fitBoundsOptions: { padding: 60 },
        attributionControl: true,
        cooperativeGestures: false,
      })
    } catch (e) {
      setMapError((e as Error).message)
      return () => {}
    }
    map.addControl(new gl.NavigationControl({ showCompass: false }), 'top-right')
    map.on('error', (e) => {
      const msg = e.error?.message ?? ''
      // Without a token (demo mode) Mapbox GL logs a token notice but still renders our OSM-based style.
      if (!token && msg.includes('access token')) return
      if (msg.includes('access token') || msg.includes('style')) setMapError(msg)
      else console.warn('map:', msg)
    })
    const setup = () => {
      if (map.getSource('routes')) return
      map.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      map.addSource('checkpoints', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      map.addLayer({ id: 'route-casing', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': ['case', ['get', 'selected'], 9, 6], 'line-opacity': ['case', ['get', 'selected'], 1, 0.7] } })
      map.addLayer({ id: 'route-line', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': ['case', ['get', 'selected'], 5, 3], 'line-opacity': ['case', ['get', 'selected'], 1, 0.45] } })
      map.addLayer({ id: 'route-hit', type: 'line', source: 'routes', paint: { 'line-color': '#000', 'line-width': 18, 'line-opacity': 0 } })
      map.addLayer({ id: 'heat', type: 'heatmap', source: 'checkpoints', layout: { visibility: 'none' },
        paint: {
          'heatmap-weight': ['coalesce', ['get', 'weight'], 0],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 3, 18, 6, 40, 9, 80],
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 3, 0.9, 9, 1.6],
          'heatmap-opacity': 0.75,
          'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'],
            0, 'rgba(255,255,255,0)', 0.15, 'rgba(10,172,35,0.35)', 0.35, '#fbb315', 0.6, '#f18a59', 0.8, '#dc3c3d', 1, '#7a1426'],
        } })
      map.addLayer({ id: 'cp-circles', type: 'circle', source: 'checkpoints',
        paint: {
          'circle-radius': ['case', ['get', 'active'], 9, 6],
          'circle-color': ['get', 'color'],
          'circle-stroke-color': ['case', ['get', 'active'], '#0b1b33', '#ffffff'],
          'circle-stroke-width': ['case', ['get', 'active'], 3, 2],
        } })
      map.on('click', 'cp-circles', (e) => {
        const id = (e.features?.[0] as { properties?: { id?: number } } | undefined)?.properties?.id
        if (id != null) map.fire('wr:checkpoint', { id: Number(id), lngLat: e.lngLat })
      })
      map.on('click', 'route-hit', (e) => {
        if (map.queryRenderedFeatures(e.point, { layers: ['cp-circles'] }).length) return
        const idx = (e.features?.[0] as { properties?: { index?: number } } | undefined)?.properties?.index
        if (idx != null) callbacks.current.onSelectRoute?.(Number(idx))
      })
      for (const layer of ['cp-circles', 'route-hit']) {
        map.on('mouseenter', layer, () => { map.getCanvas().style.cursor = 'pointer' })
        map.on('mouseleave', layer, () => { map.getCanvas().style.cursor = '' })
      }
      setReady(true)
    }
    // Add our layers as soon as the style is parsed; 'load' also waits for basemap tiles, which may never arrive.
    map.on('style.load', setup)
    if (map.isStyleLoaded()) setup()
    mapRef.current = map
    if (import.meta.env.DEV) (window as unknown as { __wrMap?: mapboxgl.Map }).__wrMap = map
    const ro = new ResizeObserver(() => map.resize())
    ro.observe(container.current!)
    return () => { ro.disconnect(); map.remove(); mapRef.current = null; setReady(false) }
  }

  // ---- route lines ----
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    const src = map.getSource('routes') as mapboxgl.GeoJSONSource
    // draw selected last so it sits on top
    const ordered = [...routes].sort((a, b) => Number(a.index === selected?.index) - Number(b.index === selected?.index))
    src.setData({ type: 'FeatureCollection', features: ordered.map((r) => ({
      type: 'Feature', properties: { index: r.index, color: routeColor(r.index), selected: r.index === selected?.index },
      geometry: { type: 'LineString', coordinates: r.geometry } })) })
  }, [ready, routes, selected])

  // ---- fit bounds when the trip changes ----
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready || !routes.length) return
    const b = new libRef.current!.LngLatBounds()
    routes.forEach((r) => r.geometry.forEach((c) => b.extend(c as [number, number])))
    map.fitBounds(b, { padding: { top: 70, bottom: 150, left: 120, right: 130 }, duration: 600 })
  }, [ready, routes])

  // ---- origin / destination markers ----
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    markersRef.current.forEach((m) => m.remove())
    const mk = (kind: 'A' | 'B', label: string, lon: number, lat: number) => {
      const el = document.createElement('div')
      el.className = 'flex items-center gap-1.5'
      const start = kind === 'A'
      el.innerHTML = `<div style="width:18px;height:18px;border-radius:99px;background:${start ? '#0b1b33' : '#fff'};border:4px solid ${start ? '#fff' : '#0b1b33'};box-shadow:0 4px 14px rgba(11,27,51,.35)"></div><div style="background:rgba(255,255,255,.94);padding:2px 8px;border-radius:8px;font:600 12px Inter Variable,sans-serif;color:#13203a;box-shadow:0 2px 8px rgba(11,27,51,.12)"><span style="color:#55627a;font-weight:500">${start ? 'From' : 'To'}</span> ${label.split(',')[0]}</div>`
      el.setAttribute('aria-label', `${kind === 'A' ? 'Origin' : 'Destination'}: ${label}`)
      return new libRef.current!.Marker({ element: el, anchor: 'left', offset: [-9, 0] }).setLngLat([lon, lat]).addTo(map)
    }
    markersRef.current = [mk('A', origin.label, origin.lon, origin.lat), mk('B', destination.label, destination.lon, destination.lat)]
  }, [ready, origin.label, origin.lat, origin.lon, destination.label, destination.lat, destination.lon])

  // ---- checkpoints (selected route), coloured by risk at arrival or by the heat metric at the chosen hour ----
  const cpFeatures = useMemo(() => {
    if (!selected) return []
    return selected.checkpoints.map((cp) => {
      let color = riskStyle(cp.risk.overall).color
      let weight = 0
      if (heat) {
        const h = Math.floor(heat.hour)
        const v = valueAt(cp, h, heat.metric)
        const lvl = cp.hourly_series[h]?.level ?? null
        color = RISK[levelToLabel(lvl)].color
        weight = v == null ? 0 : heat.metric === 'risk' ? Math.max(0, (v - 1) / 4) : Math.min(1, v / METRIC_MAX[heat.metric])
      }
      return { type: 'Feature' as const, properties: { id: cp.id, color, weight, active: cp.id === selectedCheckpointId },
        geometry: { type: 'Point' as const, coordinates: [cp.longitude, cp.latitude] } }
    })
  }, [selected, heat, selectedCheckpointId])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    ;(map.getSource('checkpoints') as mapboxgl.GeoJSONSource).setData({ type: 'FeatureCollection', features: cpFeatures })
    map.setLayoutProperty('heat', 'visibility', heat ? 'visible' : 'none')
  }, [ready, cpFeatures, heat])

  // ---- checkpoint click → popup + side panel ----
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready || !selected) return
    const handler = (e: { id: number; lngLat: mapboxgl.LngLat }) => {
      const cp = selected.checkpoints.find((c) => c.id === e.id)
      if (!cp) return
      popupRef.current?.remove()
      popupRef.current = new libRef.current!.Popup({ offset: 12, maxWidth: '280px' }).setLngLat([cp.longitude, cp.latitude])
        .setHTML(popupHtml(cp, `Route ${routeLetter(selected.index)}`)).addTo(map)
      callbacks.current.onSelectCheckpoint?.(cp)
    }
    // mapbox's typed events don't know our custom event, so cast
    map.on('wr:checkpoint' as 'click', handler as unknown as (e: mapboxgl.MapMouseEvent) => void)
    return () => { map.off('wr:checkpoint' as 'click', handler as unknown as (e: mapboxgl.MapMouseEvent) => void) }
  }, [ready, selected])

  // ---- truck position at the heat hour: glides along the road geometry, by the checkpoint ETAs ----
  const roadMiles = useMemo(() => {
    const g = selected?.geometry ?? []
    const out = [0]
    for (let i = 1; i < g.length; i++) {
      const [lo1, la1] = g[i - 1], [lo2, la2] = g[i]
      const k = Math.cos(((la1 + la2) / 2) * Math.PI / 180)
      out.push(out[i - 1] + Math.hypot((lo2 - lo1) * k, la2 - la1) * 69.09)
    }
    return out
  }, [selected])

  const truckAt = useMemo((): [number, number] | null => {
    if (!heat || !selected || !selected.checkpoints.length || selected.geometry.length < 2) return null
    const cps = selected.checkpoints
    const t = new Date(heat.departure).getTime() + heat.hour * 3600_000
    let mile: number
    if (t >= new Date(cps[cps.length - 1].eta).getTime()) mile = cps[cps.length - 1].distance_miles
    else {
      let i = cps.findIndex((c) => new Date(c.eta).getTime() >= t)
      if (i <= 0) i = 1
      const a = cps[i - 1], b = cps[i]
      const ta = new Date(a.eta).getTime(), tb = new Date(b.eta).getTime()
      const f = tb > ta ? Math.min(1, Math.max(0, (t - ta) / (tb - ta))) : 0
      mile = a.distance_miles + (b.distance_miles - a.distance_miles) * f
    }
    // checkpoint miles and drawn-line miles can differ slightly: place by share of the whole route
    const total = cps[cps.length - 1].distance_miles || 1
    const target = (mile / total) * roadMiles[roadMiles.length - 1]
    let j = roadMiles.findIndex((m) => m >= target)
    if (j <= 0) return selected.geometry[j === 0 ? 0 : selected.geometry.length - 1] as [number, number]
    const m0 = roadMiles[j - 1], m1 = roadMiles[j]
    const f = m1 > m0 ? (target - m0) / (m1 - m0) : 0
    const [lo1, la1] = selected.geometry[j - 1], [lo2, la2] = selected.geometry[j]
    return [lo1 + (lo2 - lo1) * f, la1 + (la2 - la1) * f]
  }, [heat, selected, roadMiles])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready || !truckAt) {
      truckRef.current?.remove()
      truckRef.current = null
      return
    }
    if (!truckRef.current) {
      const el = document.createElement('div')
      el.innerHTML = `<div title="Expected truck position" style="position:relative;width:34px;height:34px"><span class="animate-ping" style="position:absolute;inset:0;border-radius:10px;background:rgba(14,165,233,.45)"></span><div style="position:absolute;inset:0;border-radius:10px;background:#0b1b33;border:3px solid #fff;box-shadow:0 6px 18px rgba(11,27,51,.45);display:grid;place-items:center"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4"><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7z"/><circle cx="7" cy="17.5" r="1.6"/><circle cx="17" cy="17.5" r="1.6"/></svg></div></div>`
      truckRef.current = new libRef.current!.Marker({ element: el }).setLngLat(truckAt).addTo(map)
    } else truckRef.current.setLngLat(truckAt)
  }, [ready, truckAt])

  useEffect(() => () => { truckRef.current?.remove(); truckRef.current = null }, [])

  return (
    <div className={`relative overflow-hidden rounded-2xl border border-line bg-[#eef2f7] ${className}`}>
      <div ref={container} style={{ position: "absolute", inset: 0 }} role="region" aria-label="Route map" />
      {!config && <div className="absolute inset-0 grid place-items-center text-sm text-ink-soft">Loading map…</div>}
      {mapError && (
        <div className="absolute inset-x-4 top-4 rounded-xl bg-white/95 p-3 text-sm text-[#8f1b1c] shadow">
          Map could not load: {mapError}
        </div>
      )}
      <div className="pointer-events-none absolute bottom-3 left-3 flex max-w-[55%] flex-col items-start gap-1.5">
        <div className="glass pointer-events-auto rounded-xl border border-white/60 px-3 py-2 shadow">
          <div className="label mb-1">Routes</div>
          {[...routes].sort((a, b) => a.index - b.index).map((r) => (
            <button key={r.id} onClick={() => onSelectRoute?.(r.index)}
              className={`flex items-center gap-2 py-0.5 text-xs ${r.index === selected?.index ? 'font-bold text-ink' : 'text-ink-soft'}`}>
              <span className="inline-block h-1 w-5 rounded-full" style={{ background: routeColor(r.index) }} />
              Route {routeLetter(r.index)}{r.is_recommended ? ' · recommended' : ''}
            </button>
          ))}
        </div>
        {engine === 'maplibre' && (
          <div title="Set MAPBOX_PUBLIC_TOKEN to use Mapbox GL" className="glass pointer-events-auto rounded-lg px-2.5 py-1 text-[11px] text-ink-soft">
            Demo basemap · MapLibre + OSM
          </div>
        )}
      </div>
    </div>
  )
}
