import { readFileSync, statSync } from 'node:fs'
import type { Coordinate } from '../domain'
import { wgs84ToLv95 } from './swiss-projection'
import { alignedDistance } from './swiss-network'
import { routingSignal } from './transport'

type Report = { geometry: { type: string; coordinates: unknown }; properties: Record<string, unknown> }
export type ClosedWay = { id: string; title: string; coordinates: Coordinate[]; original: Coordinate[]; bounds: [number, number, number, number] }
function dateKey(value: unknown) {
  if (typeof value !== 'string') return undefined
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value)
  return match ? `${match[3]}-${match[2]}-${match[1]}` : undefined
}

export function closedWays(features: Report[], today: string): ClosedWay[] {
  return features.flatMap(feature => {
    const p = feature.properties
    if (p.type !== 'closed_way' || feature.geometry.type !== 'LineString' || !Array.isArray(feature.geometry.coordinates)) return []
    const from = dateKey(p.date_start_de), to = dateKey(p.date_end_de)
    if ((from && from > today) || (to && to < today)) return []
    const original = feature.geometry.coordinates.filter((p): p is Coordinate => Array.isArray(p) && p.length >= 2 && p.slice(0, 2).every(Number.isFinite))
    const coordinates = original.map(wgs84ToLv95)
    if (coordinates.length < 2) return []
    const xs = coordinates.map(p => p[0]), ys = coordinates.map(p => p[1])
    return [{ id: String(p.id), title: String(p.title_de ?? ''), coordinates, original, bounds: [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)] }]
  })
}

export function closureIntersections(route: Coordinate[], closures: ClosedWay[]) {
  const points = route.map(wgs84ToLv95)
  const xs = points.map(p => p[0]), ys = points.map(p => p[1])
  const bounds = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  return closures.filter(closure => {
    const [minX, minY, maxX, maxY] = closure.bounds
    if (minX > bounds[2] + 12 || maxX < bounds[0] - 12 || minY > bounds[3] + 12 || maxY < bounds[1] - 12) return false
    let overlap = 0
    for (let i=1; i<points.length;i++) {
      const a=points[i-1], b=points[i], direction: Coordinate=[b[0]-a[0],b[1]-a[1]]
      const distance = Math.hypot(...direction)
      if (!distance || Math.min(a[0],b[0])>maxX+12 || Math.max(a[0],b[0])<minX-12 || Math.min(a[1],b[1])>maxY+12 || Math.max(a[1],b[1])<minY-12) continue
      const steps = Math.ceil(distance / 10)
      for (let j=0;j<steps;j++){
        const fraction=(j+.5)/steps, midpoint: Coordinate=[a[0]+direction[0]*fraction,a[1]+direction[1]*fraction]
        if (closure.coordinates.some((end,k)=>k>0 && alignedDistance(closure.coordinates[k-1],end,midpoint,direction)<8)) overlap+=distance/steps
      }
      if(overlap>=25) return true
    }
    return false
  })
}

export function loadSwissClosures(directory = process.env.ROUTING_SWISS_DATA_DIR) {
  if (!directory) return undefined
  try {
    const paths = ['veloland','mountainbikeland'].map(kind => directory + '/' + kind + '-closures.json')
    const updated = Math.min(...paths.map(path => statSync(/* turbopackIgnore: true */ path).mtimeMs))
    if (Date.now() - updated > 48 * 60 * 60 * 1000) return undefined
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich', year:'numeric',month:'2-digit',day:'2-digit' }).format(new Date())
    const reports = paths.flatMap(path => {
      const body = JSON.parse(readFileSync(/* turbopackIgnore: true */ path, 'utf8'))
      if (body.type !== 'FeatureCollection' || !Array.isArray(body.features)) throw new Error('INVALID_CLOSURE_FEED')
      return body.features as Report[]
    })
    return { closures: closedWays(reports, today), checkedAt: new Date(updated).toISOString() }
  } catch { return undefined }
}

/** The hosted router can use the official feeds without a persistent filesystem. */
let liveSnapshot: ReturnType<typeof loadSwissClosures>
export async function fetchSwissClosures(signal?: AbortSignal) {
  if (liveSnapshot && Date.now() - Date.parse(liveSnapshot.checkedAt) < 15 * 60 * 1000) return liveSnapshot
  try {
    const reports = await Promise.all(['veloland', 'mountainbikeland'].map(async kind => {
      const layer = `ch.astra.${kind}-sperrungen_umleitungen`
      const response = await fetch(`https://data.geo.admin.ch/${layer}/json/4326/${layer}.json`, { signal: routingSignal(6_000, signal), cache: 'no-store' })
      if (!response.ok) throw new Error('CLOSURE_FEED_UNAVAILABLE')
      const body = await response.json()
      if (body.type !== 'FeatureCollection' || !Array.isArray(body.features) || body.features.some((feature: Report) => !feature?.geometry || !feature.properties)) throw new Error('INVALID_CLOSURE_FEED')
      return body.features as Report[]
    }))
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
    liveSnapshot = { closures: closedWays(reports.flat(), today), checkedAt: new Date().toISOString() }
    return liveSnapshot
  } catch {
    signal?.throwIfAborted()
    return loadSwissClosures()
  }
}

/** Exclude the affected closed edges, with a bounded request budget. */
export function closureExclusionPoints(closures: ClosedWay[]): Coordinate[] {
  const points: Coordinate[] = []
  for (const closure of closures) {
    let last: Coordinate | undefined
    for (let i = 1; i < closure.coordinates.length; i++) {
      const a = closure.coordinates[i - 1], b = closure.coordinates[i]
      const length = Math.hypot(b[0]-a[0],b[1]-a[1])
      const steps = Math.max(1, Math.ceil(length / 40))
      for (let j = 0; j < steps; j++) {
        const t = (j + .5)/steps, point: Coordinate = [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]
        if (last && Math.hypot(point[0]-last[0],point[1]-last[1])<40) continue
        const x=closure.original[i-1],y=closure.original[i]
        points.push([x[0]+(y[0]-x[0])*t,x[1]+(y[1]-x[1])*t])
        last=point
      }
    }
  }
  return points.length <= 40 ? points : Array.from({ length: 40 }, (_, i) => points[Math.round(i*(points.length-1)/39)])
}
