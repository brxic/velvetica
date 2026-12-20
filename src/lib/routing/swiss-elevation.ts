import type { Coordinate } from '../domain'
import { cumulativeDistances } from '../route-analysis'
import { wgs84ToLv95 } from './swiss-projection'
import { routingSignal } from './transport'

type ProfilePoint = { dist?: number; alts?: { COMB?: number; DTM2?: number; DTM25?: number } }

export async function fetchElevationProfile(coordinates: Coordinate[], signal?: AbortSignal, detailed = false) {
  const stride = Math.max(1, Math.ceil(coordinates.length / (detailed ? 4900 : 400)))
  const sampled = coordinates.filter((_, index) => index % stride === 0)
  if (sampled.at(-1) !== coordinates.at(-1)) sampled.push(coordinates.at(-1)!)
  const geometry: GeoJSON.LineString = { type: 'LineString', coordinates: sampled.map(wgs84ToLv95) }
  const originalDistances = cumulativeDistances(coordinates)
  const sampledDistances = originalDistances.filter((_, index) => index % stride === 0)
  if ((coordinates.length - 1) % stride !== 0) sampledDistances.push(originalDistances.at(-1)!)
  const serviceDistances = [0]
  for (let index = 1; index < geometry.coordinates.length; index++) serviceDistances.push(serviceDistances[index - 1] + Math.hypot(geometry.coordinates[index][0] - geometry.coordinates[index - 1][0], geometry.coordinates[index][1] - geometry.coordinates[index - 1][1]))
  try {
    const body = new URLSearchParams({ geom: JSON.stringify(geometry), sr: '2056', nb_points: detailed ? String(Math.min(4000, Math.max(50, Math.ceil((originalDistances.at(-1) ?? 0) / .04)))) : '240', offset: detailed ? '0' : '2', distinct_points: detailed ? 'False' : 'True' })
    const response = await fetch('https://api3.geo.admin.ch/rest/services/profile.json', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Velvetia/0.1 (https://github.com/brxic/velvetica)' }, body, signal: routingSignal(12_000, signal) })
    if (!response.ok) throw new Error(`SWISSTOPO_PROFILE_${response.status}`)
    const points = await response.json() as ProfilePoint[]
    const serviceTotal = serviceDistances.at(-1) ?? 0
    const reportedTotal = points.at(-1)?.dist ?? 0
    let upper = 0
    const valid = points.flatMap((point, index) => {
      const height = point.alts?.COMB ?? point.alts?.DTM2 ?? point.alts?.DTM25
      if (typeof height !== 'number' || !Number.isFinite(height) || height < -1000 || height > 10000) return []
      const distance = Math.max(0, Math.min(serviceTotal, typeof point.dist === 'number' && Number.isFinite(point.dist) && reportedTotal > 0 ? point.dist / reportedTotal * serviceTotal : index / Math.max(1, points.length - 1) * serviceTotal))
      while (upper < serviceDistances.length - 1 && serviceDistances[upper] < distance) upper++
      const lower = Math.max(0, upper - 1)
      const span = serviceDistances[upper] - serviceDistances[lower]
      const fraction = span > 0 ? (distance - serviceDistances[lower]) / span : 0
      return [{ height, distance: sampledDistances[lower] + (sampledDistances[upper] - sampledDistances[lower]) * fraction }]
    })
    if (detailed && (valid.length < points.length * .98 || valid.length < 2 || reportedTotal < serviceTotal * .97 || reportedTotal > serviceTotal * 1.03)) throw new Error('INCOMPLETE_ELEVATION')
    const profile = valid.map((sample) => sample.height)
    let gain = 0; let loss = 0
    for (let index = 1; index < profile.length; index++) {
      const delta = profile[index] - profile[index - 1]
      if (Math.abs(delta) > Math.max(5, (valid[index].distance - valid[index - 1].distance) * 1000 * .4)) continue
      if (delta > 0) gain += delta; else loss -= delta
    }
    return { profile, distances: valid.map((sample) => sample.distance), gain: Math.round(gain), loss: Math.round(loss) }
  } catch { return { profile: [], distances: [], gain: 0, loss: 0 } }
}
