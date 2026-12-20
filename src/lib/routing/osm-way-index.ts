import { DatabaseSync } from 'node:sqlite'
import type { RouteSections } from '../domain'

export function isOsmIndexCurrent(graphVersion: string, path = process.env.ROUTING_OSM_WAY_INDEX) {
  if (!path || graphVersion === 'unknown') return false
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(path, { readOnly: true })
    return db.prepare('SELECT graph_version FROM metadata').get()?.graph_version === graphVersion && !!db.prepare('SELECT id FROM ways LIMIT 1').get()
  } catch { return false }
  finally { db?.close() }
}

/** The index is optional and must originate from the exact same routing graph.
 * Failure or version mismatch leaves the original routing classification intact. */
export function enrichWithOsmTags(analysis: RouteSections, path = process.env.ROUTING_OSM_WAY_INDEX): RouteSections {
  if (!path || analysis.graphVersion === 'unknown') return analysis
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(path, { readOnly: true })
    const metadata = db.prepare('SELECT graph_version FROM metadata').get()
    if (metadata?.graph_version !== analysis.graphVersion) return analysis
    const statement = db.prepare('SELECT tags FROM ways WHERE id = ?')
    const cached = new Map<number, Record<string, string> | null>()
    const sections = analysis.sections.map(section => {
      if (section.wayId === undefined) return section
      if (!cached.has(section.wayId)) {
        const row = statement.get(section.wayId)
        cached.set(section.wayId, typeof row?.tags === 'string' ? JSON.parse(row.tags) : null)
      }
      const tags = cached.get(section.wayId)
      if (!tags) return section
      return { ...section, osmSurface: tags.surface?.slice(0, 100) ?? '', smoothness: tags.smoothness?.slice(0, 100), trackType: tags.tracktype?.slice(0, 100), mtbScale: tags['mtb:scale']?.slice(0, 100), mtbUphillScale: tags['mtb:scale:uphill']?.slice(0, 100), sacScale: tags.sac_scale?.slice(0, 100), trailVisibility: tags.trail_visibility?.slice(0, 100), bicycleAccess: tags.bicycle?.slice(0, 100), access: tags.access?.slice(0, 100) }
    })
    return { ...analysis, sections }
  } catch {
    return analysis
  } finally { db?.close() }
}

export function lookupWayTags(wayIds: number[], graphVersion: string, path = process.env.ROUTING_OSM_WAY_INDEX) {
  const result = new Map<number, Record<string, string>>()
  if (!path || graphVersion === 'unknown') return result
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(path, { readOnly: true })
    if (db.prepare('SELECT graph_version FROM metadata').get()?.graph_version !== graphVersion) return result
    const query = db.prepare('SELECT tags FROM ways WHERE id=?')
    for (const id of new Set(wayIds)) {
      const row = query.get(id)
      if (typeof row?.tags === 'string') result.set(id, JSON.parse(row.tags))
    }
  } catch { return new Map<number, Record<string, string>>() }
  finally { db?.close() }
  return result
}
