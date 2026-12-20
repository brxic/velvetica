import { DatabaseSync } from 'node:sqlite'
import type { Coordinate, RouteSections } from '../domain'
import { cumulativeDistances } from '../route-analysis'
import { distanceKm } from './round-trip-quality'
import { lv95ToWgs84, wgs84ToLv95 } from './swiss-projection'

type Way = { line: Coordinate[]; surface?: 'paved' | 'unpaved'; singletrail: boolean; network: 'mtb' | 'velo' }

export function swissNetworksReady(directory = process.env.ROUTING_SWISS_DATA_DIR) {
  if (!directory) return false
  return ['mountainbikeland', 'veloland'].every(network => {
    let db: DatabaseSync | undefined
    try {
      db = new DatabaseSync(`${directory}/${network}.gpkg`, { readOnly: true })
      return !!db.prepare('SELECT id FROM rtree_Weg_geom LIMIT 1').get()
    } catch { return false }
    finally { db?.close() }
  })
}

/** GeoPackage LineString with optional Z/M. Bounds and dimensions are verified. */
export function readGeoPackageLine(blob: Uint8Array): Coordinate[] {
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength)
  if (blob[0] !== 71 || blob[1] !== 80) throw new Error('INVALID_GPKG')
  const envelope = (blob[3] >> 1) & 7
  const offset = 8 + ([0, 32, 48, 48, 64][envelope] ?? 0)
  const le = view.getUint8(offset) === 1
  const type = view.getUint32(offset + 1, le)
  if (type % 1000 !== 2) throw new Error('INVALID_GPKG_LINE')
  const dimensions = type >= 3000 ? 4 : type >= 1000 ? 3 : 2
  const count = view.getUint32(offset + 5, le)
  if (count > 500_000 || offset + 9 + count * dimensions * 8 > view.byteLength) throw new Error('INVALID_GPKG_SIZE')
  return Array.from({length: count}, (_, i) => {
    const at = offset + 9 + i * dimensions * 8
    return [view.getFloat64(at, le), view.getFloat64(at + 8, le)] as Coordinate
  })
}

/** The two lines must be close and aligned, to distinguish crossing or parallel ways. */
export function alignedDistance(a: Coordinate, b: Coordinate, point: Coordinate, direction: Coordinate) {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const magnitude = Math.hypot(dx, dy), run = Math.hypot(...direction)
  if (magnitude < .001 || run < .001 || Math.abs((dx * direction[0] + dy * direction[1]) / (magnitude * run)) < .85) return Infinity
  const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (magnitude * magnitude)))
  return Math.hypot(point[0] - (a[0] + t * dx), point[1] - (a[1] + t * dy))
}

export function enrichSwissNetwork(analysis: RouteSections, coordinates: Coordinate[], mtb: boolean, directory = process.env.ROUTING_SWISS_DATA_DIR) {
  if (!directory) return { analysis, updatedAt: undefined }
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(directory + '/' + (mtb ? 'mountainbikeland.gpkg' : 'veloland.gpkg'), { readOnly: true })
    const updatedAt = db.prepare("SELECT last_change FROM gpkg_contents WHERE table_name='Weg'").get()?.last_change
    const query = db.prepare('SELECT w.geom, w.BelagTLM AS surface, w.IsSTrail AS singletrail FROM rtree_Weg_geom r JOIN Weg w ON w.fid=r.id WHERE r.minx<=? AND r.maxx>=? AND r.miny<=? AND r.maxy>=? AND (w.VerkehrM IS NULL OR w.VerkehrM=\'\')')
    const geometry = coordinates.map(wgs84ToLv95)
    const stations = cumulativeDistances(coordinates)
    const cache = new Map<string, Way[]>()
    const network = mtb ? 'mtb' : 'velo'
    let upper = 1
    const matchAt = (middle: number) => {
      while (upper < stations.length - 1 && stations[upper] < middle) upper++
      const a = geometry[upper - 1], b = geometry[upper]
      const fraction = (middle - stations[upper - 1]) / (stations[upper] - stations[upper - 1] || 1)
      const point: Coordinate = [a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction]
      const direction: Coordinate = [b[0] - a[0], b[1] - a[1]]
      const x = Math.floor(point[0] / 100) * 100, y = Math.floor(point[1] / 100) * 100, key = `${x},${y}`
      let ways = cache.get(key)
      if (!ways) {
        ways = query.all(x + 115, x - 15, y + 115, y - 15).flatMap(row => {
          if (!(row.geom instanceof Uint8Array)) return []
          return [{ line: readGeoPackageLine(row.geom), surface: row.surface === 'paved' || row.surface === 'unpaved' ? row.surface : undefined, singletrail: row.singletrail === 1, network }]
        })
        cache.set(key, ways)
      }
      let best: Way | undefined, bestDistance = 8
      for (const way of ways) for (let i = 1; i < way.line.length; i++) {
        const distance = alignedDistance(way.line[i-1], way.line[i], point, direction)
        if (distance < bestDistance) { best = way; bestDistance = distance }
      }
      return best
    }
    const sections = analysis.sections.map(section => {
      const length = section.endKm - section.startKm
      // A long graph edge can cover several official segments or a parallel path.
      // Attribute the whole edge only when all sampled stations support it.
      const count = Math.max(1, Math.min(20, Math.ceil(length / .05)))
      const matches = Array.from({ length: count }, (_, i) => matchAt(section.startKm + length * (i + .5) / count))
      const first = matches[0]
      if (!first || matches.some(match => !match)) return section
      return { ...section, officialNetwork: first.network,
        officialSurface: matches.every(match => match?.surface === first.surface) ? first.surface : undefined,
        officialSingletrail: matches.every(match => match?.singletrail) || undefined }
    })
    return { analysis: { ...analysis, sections }, updatedAt: typeof updatedAt === 'string' ? new Date(updatedAt).toISOString() : undefined }
  } catch { return { analysis, updatedAt: undefined } }
  finally { db?.close() }
}

/** Select plausible automatically generated anchors on published bicycle paths.
 * Routing, access and difficulty checks remain responsible for accepting the complete loop. */
export function officialAnchorSeeds(origin: Coordinate, targetKm: number, mtb: boolean, directory = process.env.ROUTING_SWISS_DATA_DIR) {
  if (!directory) return []
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(directory + '/' + (mtb ? 'mountainbikeland.gpkg' : 'veloland.gpkg'), { readOnly: true })
    const center = wgs84ToLv95(origin)
    const radius = Math.min(60_000, targetKm * 1000 / 3.8)
    const query = db.prepare('SELECT w.geom, w.BelagTLM AS surface FROM rtree_Weg_geom r JOIN Weg w ON w.fid=r.id WHERE r.minx<=? AND r.maxx>=? AND r.miny<=? AND r.maxy>=? AND (w.VerkehrM IS NULL OR w.VerkehrM=\'\')')
    const candidates = query.all(center[0]+radius, center[0]-radius, center[1]+radius, center[1]-radius).flatMap(row => {
      if (!(row.geom instanceof Uint8Array) || (mtb && row.surface !== 'unpaved')) return []
      const line=readGeoPackageLine(row.geom)
      const point=line[Math.floor(line.length/2)]
      return point ? [point] : []
    })
    const anchors = (angle: number, distance: number) => {
      const desired = [center[0]+Math.cos(angle)*distance,center[1]+Math.sin(angle)*distance]
      let best: Coordinate | undefined, error = radius * .6
      for(const point of candidates) {
        const offset=Math.hypot(point[0]-desired[0],point[1]-desired[1])
        if(offset < error){best=point;error=offset}
      }
      return best ? lv95ToWgs84(best) : undefined
    }
    return Array.from({length:6}, (_, i) => {
      const angle = i * Math.PI / 3
      const first=anchors(angle-.45,radius*.75), second=anchors(angle+.45,radius)
      if (!first || !second || distanceKm(first,second) < targetKm*.05) return null
      return {id:`network-${i}-1.00`,locations:[first,second].map(([lon,lat])=>({lon,lat,type:'through' as const}))}
    }).filter(seed=>seed!==null)
  } catch { return [] }
  finally { db?.close() }
}
