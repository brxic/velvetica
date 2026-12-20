import type { Coordinate } from '../domain'
import { cumulativeDistances } from '../route-analysis'

/** Cancel immediately reversed road edges at identical vertices. Retained edges
 * are original router geometry; no new connection or straight-line shortcut is made. */
export function removeRoundTripSpurs(coordinates: Coordinate[]) {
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
  const stations = cumulativeDistances(coordinates)
  const retained = vertices.map(index => coordinates[index])
  const lengthKm = cumulativeDistances(retained).at(-1) ?? 0
  const originalKm = stations.at(-1) ?? 0
  // A complete out-and-back is still a valid fallback. Preserve it when
  // cancellation would erase most of the actual tour.
  if (vertices.length < 4 || lengthKm < Math.max(1, originalKm * .4) || originalKm - lengthKm < .05) return undefined
  return { vertices, edges, lengthKm, originalKm, coordinates: retained }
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
