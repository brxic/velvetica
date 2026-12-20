import type { Coordinate, Locale, RouteSection, RouteSections } from '../domain'
import { cumulativeDistances } from '../route-analysis'
import { decodePolyline } from './polyline'
import { distanceKm } from './round-trip-quality'

export type TraceEdge = {
  length?: number; surface?: string; use?: string; cycle_lane?: string; tunnel?: boolean; dismount?: boolean
  bridge?: boolean; way_id?: number; id?: number; road_class?: string; bicycle_network?: number; weighted_grade?: number
  begin_shape_index?: number; end_shape_index?: number
}
export type TraceResponse = { shape?: string; edges?: TraceEdge[] }

export function sampleGeometry(coordinates: Coordinate[], intervalKm: number, maximumSamples = 4000, exactCount?: number) {
  const original = cumulativeDistances(coordinates)
  const total = original.at(-1) ?? 0
  const count = exactCount ?? Math.max(2, Math.min(maximumSamples, Math.ceil(total / intervalKm) + 1))
  let upper = 1
  return Array.from({ length: count }, (_, index) => {
    const station = total * index / (count - 1)
    while (upper < original.length - 1 && original[upper] < station) upper++
    const lower = upper - 1
    const span = original[upper] - original[lower]
    const fraction = span ? (station - original[lower]) / span : 0
    const a = coordinates[lower], b = coordinates[upper]
    return { distance: station, coordinate: [a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction] as Coordinate }
  })
}

export function matchedSections(coordinates: Coordinate[], trace: TraceResponse): Omit<RouteSections, 'graphVersion'> {
  const shape = trace.shape ? decodePolyline(trace.shape) : []
  const edges = trace.edges ?? []
  if (shape.length < 2 || !edges.length) throw new Error('EMPTY_MATCH')
  const distances = cumulativeDistances(shape)
  const geometryLengthKm = cumulativeDistances(coordinates).at(-1)!
  const matchedGeometryKm = distances.at(-1)!
  const matchedLengthKm = edges.reduce((sum, edge) => sum + (edge.length ?? 0), 0)
  if (![matchedLengthKm, matchedGeometryKm].every((length) => Number.isFinite(length) && Math.abs(length / geometryLengthKm - 1) <= .025)) throw new Error('MATCH_LENGTH_MISMATCH')
  // Compare along the entire ordered path, so a nearby shortcut or an omitted
  // out-and-back cannot masquerade as coverage simply by matching total length.
  const count = Math.max(2, Math.min(1000, Math.ceil(geometryLengthKm / .1) + 1))
  const original = sampleGeometry(coordinates, geometryLengthKm / (count - 1), count, count)
  const matched = sampleGeometry(shape, matchedGeometryKm / (count - 1), count, count)
  if (original.some((point, i) => !matched[i] || distanceKm(point.coordinate, matched[i].coordinate) > .075)) throw new Error('MATCH_GEOMETRY_MISMATCH')
  const sections: RouteSection[] = []
  for (const edge of edges) {
    const from = distances[edge.begin_shape_index ?? -1]
    const to = distances[edge.end_shape_index ?? -1]
    if (from === undefined || to === undefined || to < from) throw new Error('INVALID_EDGE_STATIONS')
    if (to === from) continue
    let startKm = from / matchedGeometryKm * geometryLengthKm
    const endKm = to / matchedGeometryKm * geometryLengthKm
    const previousEnd = sections.at(-1)?.endKm ?? 0
    // Map matching sometimes leaves an extra vertex at a leg boundary.
    // Record any actual uncovered distance explicitly.
    if (startKm < previousEnd - .00001 || startKm - previousEnd > .05) throw new Error('EDGE_COVERAGE_GAP')
    if (startKm - previousEnd > .00001) sections.push({ startKm: previousEnd, endKm: startKm })
    else startKm = previousEnd
    sections.push({ startKm, endKm, wayId: edge.way_id, edgeId: edge.id, surface: edge.surface, use: edge.use, roadClass: edge.road_class, cycleLane: edge.cycle_lane, bicycleNetwork: edge.bicycle_network, gradePercent: edge.weighted_grade, bridge: edge.bridge, tunnel: edge.tunnel, dismount: edge.dismount || edge.use === 'steps' })
  }
  if (!sections.length || Math.abs(sections.at(-1)!.endKm - geometryLengthKm) > .00001) throw new Error('EDGE_COVERAGE_GAP')
  return { source: 'valhalla', matchedLengthKm, geometryLengthKm, sections }
}

export function surfaceCategory(section: RouteSection): 'paved' | 'unpaved' | 'unknown' {
  if (['paved', 'paved_smooth', 'paved_rough'].includes(section.surface ?? '')) return 'paved'
  if (['compacted', 'dirt', 'gravel', 'path', 'impassable'].includes(section.surface ?? '')) return 'unpaved'
  return section.officialSurface ?? 'unknown'
}

export const surfaceColors = { paved: '#18834a', unpaved: '#b76b21', unknown: '#777b82' } as const

export function sectionBreakdown(sections: RouteSection[]) {
  let officialSurfaceKm = 0, surfaceConflictKm = 0
  let total = 0, pavedKm = 0, unpavedKm = 0, unknownKm = 0, cycleKm = 0, stepsKm = 0, osmMatchedKm = 0, osmTaggedKm = 0, roughPavedKm = 0, ferryKm = 0
  for (const section of sections) {
    const length = section.endKm - section.startKm
    total += length
    if (section.osmSurface !== undefined) osmMatchedKm += length
    if (section.osmSurface) osmTaggedKm += length
    if (section.use === 'ferry') ferryKm += length
    if (section.surface === 'paved_rough' || ['sett', 'cobblestone', 'unhewn_cobblestone', 'paving_stones'].includes(section.osmSurface ?? '') || ['bad', 'very_bad', 'horrible', 'very_horrible', 'impassable'].includes(section.smoothness ?? '')) roughPavedKm += length
    const category = surfaceCategory(section)
    if (section.officialSurface) { officialSurfaceKm += length; if (category !== 'unknown' && category !== section.officialSurface) surfaceConflictKm += length }
    if (category === 'paved') pavedKm += length
    else if (category === 'unpaved') unpavedKm += length
    else unknownKm += length
    if (section.use === 'cycleway' || (section.cycleLane && section.cycleLane !== 'none')) cycleKm += length
    if (section.dismount || section.use === 'steps') stepsKm += length
  }
  const percent = (length: number) => total ? Math.round(length / total * 100) : 0
  return { officialSurfaceKm, surfaceConflictKm, pavedKm, unpavedKm, unknownKm, cycleKm, stepsKm, osmMatchedKm, osmTaggedKm, roughPavedKm, ferryKm, asphaltPercent: percent(pavedKm), cyclewayPercent: percent(cycleKm) }
}

export function sectionWarnings(sections: RouteSection[], locale: Locale) {
  const { unpavedKm, unknownKm, stepsKm, ferryKm } = sectionBreakdown(sections)
  const de = locale === 'de'
  const warnings: string[] = []
  if (unpavedKm >= .1) warnings.push(de ? `${unpavedKm.toFixed(1)} km unbefestigter Untergrund gemäss Routinggraph (teilweise geschätzt).` : `${unpavedKm.toFixed(1)} km of unpaved surface according to the routing graph (partly inferred).`)
  if (unknownKm >= .1) warnings.push(de ? `Für ${unknownKm.toFixed(1)} km ist keine Belagsklasse verfügbar.` : `No surface classification is available for ${unknownKm.toFixed(1)} km.`)
  const tunnelKm = sections.reduce((sum, section) => sum + (section.tunnel ? section.endKm - section.startKm : 0), 0)
  if (tunnelKm >= .1) warnings.push(de ? `${tunnelKm.toFixed(1)} km verlaufen durch Tunnel. Beleuchtung und aktuelle Befahrbarkeit vor Ort prüfen.` : `${tunnelKm.toFixed(1)} km run through tunnels. Check lighting and current access locally.`)
  if (ferryKm >= .02) warnings.push(de ? `${ferryKm.toFixed(1)} km Fährverbindung. Fahrplan und Fahrradmitnahme prüfen.` : `${ferryKm.toFixed(1)} km by ferry. Check timetable and bicycle carriage.`)
  if (stepsKm >= .02) warnings.push(de ? `${Math.round(stepsKm * 1000)} m Schiebe- oder Treppenabschnitte.` : `${Math.round(stepsKm * 1000)} m of dismount or stair sections.`)
  return warnings
}
