/** Human label for where a trip's routes came from. */
export function routingLabel(source: string, long = false): string {
  if (source === 'demo') return long ? 'DEMO (synthetic corridors)' : 'Demo routes'
  if (source === 'osrm') return long ? 'OSRM road routes (OpenStreetMap)' : 'Road routes · OSRM'
  return long ? 'Mapbox road routes' : 'Mapbox routes'
}
