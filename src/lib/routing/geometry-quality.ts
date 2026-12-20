import type { Coordinate, PlanningRequest } from '@/lib/domain'
import { distanceKm } from './round-trip-quality'

/** Reject broken provider output, never "repair" a road route by cutting it
 * into straight lines. User-selected via points are intentionally preserved. */
export function validateRoutedGeometry(coordinates: Coordinate[], reportedKm: number, request: PlanningRequest, endpointRadiusKm = .5) {
  if (coordinates.length < 2 || coordinates.length > 20_000 || !Number.isFinite(reportedKm) || reportedKm <= 0 || !coordinates.every((point) => point.every(Number.isFinite) && Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90)) throw new Error('ROUTE_INVALID_GEOMETRY')
  const start = request.waypoints.find((point) => point.kind === 'start')!
  const end = request.mode === 'round-trip' ? start : request.waypoints.find((point) => point.kind === 'end')!
  if (distanceKm(start.coordinate, coordinates[0]) > endpointRadiusKm || distanceKm(end.coordinate, coordinates.at(-1)!) > endpointRadiusKm) throw new Error('ROUTE_ENDPOINT_MISMATCH')
  validateIntermediateWaypoints(coordinates, request)
  let length = 0, maximumSegment = 0
  for (let index = 1; index < coordinates.length; index++) {
    const segment = distanceKm(coordinates[index - 1], coordinates[index])
    length += segment; maximumSegment = Math.max(maximumSegment, segment)
  }
  if (length < .01 || length > reportedKm * 4 || reportedKm > length * 4 || (coordinates.length >= 20 && maximumSegment > Math.max(5, length * .4))) throw new Error('ROUTE_GEOMETRY_DISCONTINUITY')
}

/** Check requested intermediate points against route segments in visit order. */
export function validateIntermediateWaypoints(coordinates: Coordinate[], request: PlanningRequest) {
  let previousSegment = 1
  for (const waypoint of request.waypoints) {
    if (waypoint.kind !== 'via' && waypoint.kind !== 'shaping') continue
    const sx = 111_195 * Math.cos(waypoint.coordinate[1] * Math.PI / 180)
    let closestSegment = -1, closestDistance = 500
    for (let index = previousSegment; index < coordinates.length; index++) {
      const a = coordinates[index - 1], b = coordinates[index]
      const x = (a[0] - waypoint.coordinate[0]) * sx, y = (a[1] - waypoint.coordinate[1]) * 111_195
      const dx = (b[0] - a[0]) * sx, dy = (b[1] - a[1]) * 111_195
      const fraction = Math.max(0, Math.min(1, -(x * dx + y * dy) / (dx * dx + dy * dy || 1)))
      const offset = Math.hypot(x + dx * fraction, y + dy * fraction)
      if (offset < closestDistance) { closestDistance = offset; closestSegment = index }
    }
    if (closestSegment < 0) throw new Error('ROUTE_ENDPOINT_MISMATCH')
    previousSegment = closestSegment
  }
}
