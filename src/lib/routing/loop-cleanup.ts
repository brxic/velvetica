import type { Coordinate } from '../domain'
import { cumulativeDistances } from '../route-analysis'

/** Cancel reversed edges and subordinate loops that revisit an identical directed
 * edge. The repeated edge supplies the same approach and exit to the junction.
 * Retained edges are original router geometry. */
export function removeRoundTripSpurs(coordinates: Coordinate[], minimumRetainedKm = 1) {
  const stations = cumulativeDistances(coordinates)
  const originalKm = stations.at(-1) ?? 0
  const vertices = [0]
  const edges: number[] = []
  const same = (a: number, b: number) => coordinates[a][0] === coordinates[b][0] && coordinates[a][1] === coordinates[b][1]
  for (let i = 1; i < coordinates.length; i++) {
    if (same(vertices.at(-1)!, i)) continue
    if (vertices.length > 1 && same(vertices[vertices.length - 2], i)) {
      vertices.pop()
      edges.pop()
    } else {
      vertices.push(i)
      edges.push(i - 1)
    }
  }
  // Revisit of the same directed edge proves that a side loop has returned to
  // the same road in the same direction. Preserve a figure-eight whose lobes
  // share only a crossing, and allow a long main loop to remain intact.
  const maximumLoopKm = Math.min(20, originalKm * .25)
  const directedEdges = new Map<string, number>()
  const edgeKey = (index: number) => `${coordinates[index].join(',')}>${coordinates[index + 1].join(',')}`
  for (let index = 0; index < edges.length; index++) {
    const key = edgeKey(edges[index])
    const previous = directedEdges.get(key)
    if (previous !== undefined) {
      const loopKm = stations[edges[index]] - stations[edges[previous]]
      if (loopKm > .05 && loopKm <= maximumLoopKm) {
        // Keep the first incoming edge and proceed down the later exit.
        edges.splice(previous + 1, index - previous)
        vertices.splice(previous + 2, index - previous)
        directedEdges.clear()
        index = -1
        continue
      }
    }
    directedEdges.set(key, index)
  }
  const retained = vertices.map(index => coordinates[index])
  const lengthKm = cumulativeDistances(retained).at(-1) ?? 0
  // A complete out-and-back is still a valid fallback. Preserve it when
  // cancellation would erase most of the actual tour.
  if (vertices.length < 2 || lengthKm < Math.max(minimumRetainedKm, originalKm * .4) || originalKm - lengthKm < .05) return undefined
  return { vertices, edges, lengthKm, originalKm, coordinates: retained }
}

/** Clean separately between explicitly routed waypoints so no requested stop
 * can be lost, including an intentional out-and-back to a waypoint. */
export function removeLegSpurs(coordinates: Coordinate[], waypointIndices: number[]) {
  if (waypointIndices.length < 2 || waypointIndices[0] !== 0 || waypointIndices.at(-1) !== coordinates.length - 1 || waypointIndices.some((index,i) => !Number.isInteger(index) || i > 0 && index <= waypointIndices[i - 1])) return undefined
  const vertices = [0], edges: number[] = []
  let changed = false
  for (let i = 1; i < waypointIndices.length; i++) {
    const from = waypointIndices[i-1], to = waypointIndices[i]
    const leg = coordinates.slice(from,to+1)
    const cleaned = removeRoundTripSpurs(leg, .05)
    if (cleaned) {
      changed = true
      vertices.push(...cleaned.vertices.slice(1).map(index => index + from))
      edges.push(...cleaned.edges.map(index => index + from))
    } else {
      vertices.push(...Array.from({length: to-from}, (_,index)=>from+index+1))
      edges.push(...Array.from({length: to-from}, (_,index)=>from+index))
    }
  }
  if (!changed) return undefined
  const retained = vertices.map(index => coordinates[index])
  return { vertices, edges, coordinates: retained, lengthKm: cumulativeDistances(retained).at(-1)!, originalKm: cumulativeDistances(coordinates).at(-1)! }
}

/** Project disjoint provider attribute ranges onto the retained route edges. */
export function retainExtraRanges(extras: Record<string, { values?: number[][] } | undefined>, edges: number[], originalCount: number) {
  const result: Record<string, { values: number[][] }> = {}
  for (const [key, extra] of Object.entries(extras)) {
    const ranges = extra?.values
    if (!Array.isArray(ranges) || !ranges.length) continue
    let previous = 0
    if (ranges.some(range => {
      if (!Array.isArray(range) || range.length !== 3 || !range.every(Number.isInteger) || range[0] !== previous || range[1] < range[0] || range[1] >= originalCount) return true
      previous = range[1]
      return false
    }) || previous !== originalCount - 1) continue
    let index = 0
    const values: number[][] = []
    edges.forEach((edge, i) => {
      while (index < ranges.length && ranges[index][1] <= edge) index++
      const value = ranges[index]?.[2]
      const last = values.at(-1)
      if (last && last[2] === value) last[1] = i + 1
      else values.push([i, i + 1, value])
    })
    result[key] = { values }
  }
  return result
}
