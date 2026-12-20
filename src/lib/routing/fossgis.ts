import type { Coordinate, PlannedRoute, PlanningRequest } from '@/lib/domain'
import { createRouteName } from '@/lib/route-name'
import type { RoutingProvider } from './provider'
import { compareRouteQuality, createRoundTripSeeds, evaluateRoundTrip, usableRoundTrip } from './round-trip-quality'
import { validateRoutedGeometry } from './geometry-quality'
import { RoutingError } from './errors'
import { wgs84ToLv95 } from './swiss-projection'
import { fetchElevationProfile } from './swiss-elevation'
import { routerResponse, routingSignal } from './transport'

type OsrmRoute = { distance: number; duration: number; geometry: GeoJSON.LineString }
type OsrmResponse = { code?: string; routes?: OsrmRoute[]; message?: string }

let nextRequestAt = 0

async function respectPublicRateLimit() {
  const wait = Math.max(0, nextRequestAt - Date.now())
  nextRequestAt = Math.max(Date.now(), nextRequestAt) + 1_050
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait))
}

export { wgs84ToLv95 }


export class FossgisBikeProvider implements RoutingProvider {
  readonly id = 'fossgis' as const
  constructor(private readonly baseUrl = 'https://routing.openstreetmap.de/routed-bike') {}

  private async route(coordinates: Coordinate[], signal?: AbortSignal, continueStraight = false) {
    signal?.throwIfAborted()
    await respectPublicRateLimit()
    signal?.throwIfAborted()
    const locations = coordinates.map(([longitude, latitude]) => `${longitude.toFixed(6)},${latitude.toFixed(6)}`).join(';')
    const url = `${this.baseUrl.replace(/\/$/, '')}/route/v1/driving/${locations}?overview=full&geometries=geojson&steps=false&continue_straight=${continueStraight}`
    const response = await fetch(url, { headers: { 'User-Agent': 'Velvetia/0.1 (https://github.com/brxic/velvetica)', 'Accept': 'application/json' }, signal: routingSignal(12_000, signal) })
    await routerResponse(response, 'fossgis')
    const result = await response.json() as OsrmResponse
    const route = result.routes?.[0]
    if (result.code === 'NoRoute' || result.code === 'NoSegment') throw new RoutingError('NO_ROUTE')
    if (result.code !== 'Ok' || !route?.geometry.coordinates?.length) throw new RoutingError('ROUTE_QUALITY_FAILED')
    return route
  }

  async plan(request: PlanningRequest, signal?: AbortSignal): Promise<PlannedRoute> {
    if (request.profile === 'mtb') throw new RoutingError('MTB_UNAVAILABLE')
    const explicit = request.waypoints.map((point) => point.coordinate)
    let routed: OsrmRoute
    let generatedWaypoints: PlanningRequest['waypoints'] = []
    let qualityWarning: string[] = []
    if (request.mode === 'round-trip' && explicit.length === 1) {
      const routeSeed = async (scale: number, direction = 0) => {
        const seed = createRoundTripSeeds(explicit[0], request.targetDistanceKm, scale)[direction]
        const anchors = seed.locations.map((location) => [location.lon, location.lat] as Coordinate)
        return { anchors, route: await this.route([explicit[0], ...anchors, explicit[0]], signal) }
      }
      let selected = await routeSeed(1)
      const qualityOf = (candidate: typeof selected) => evaluateRoundTrip(candidate.route.geometry.coordinates as Coordinate[], explicit[0], candidate.route.distance / 1000, request.targetDistanceKm)
      const firstDistanceKm = selected.route.distance / 1000
      if (Math.abs(firstDistanceKm - request.targetDistanceKm) / request.targetDistanceKm > .15) {
        const correction = Math.max(.65, Math.min(1.35, request.targetDistanceKm / Math.max(1, firstDistanceKm)))
        try {
          const corrected = await routeSeed(correction)
          if (compareRouteQuality(qualityOf(corrected), qualityOf(selected)) < 0) selected = corrected
        } catch { /* A failed refinement must not discard a complete candidate. */ }
      }
      // Choose another road-following candidate rather than clipping the geometry.
      // At most three router requests keep the public provider load and duration bounded.
      if (!qualityOf(selected).acceptable || qualityOf(selected).repeatedShare > .055) {
        try {
          const alternative = await routeSeed(1, 1)
          if (compareRouteQuality(qualityOf(alternative), qualityOf(selected)) < 0) selected = alternative
        } catch { /* Keep the last complete candidate and its explicit warning. */ }
      }
      const anchors = selected.anchors
      routed = selected.route
      const quality = evaluateRoundTrip(routed.geometry.coordinates as Coordinate[], explicit[0], routed.distance / 1000, request.targetDistanceKm)
      if (!usableRoundTrip(quality)) throw new Error('ROUTE_QUALITY_FAILED')
      if (!quality.acceptable) qualityWarning = [request.locale === 'de' ? 'Die Rundtour erreicht die gewünschte Distanz oder Schleifenqualität nicht vollständig. Prüfe den Verlauf und passe ihn mit einem Via-Punkt an.' : 'The round trip does not fully meet the requested distance or loop quality. Review its shape and adjust it with a via point.']
      generatedWaypoints = anchors.map((coordinate, index) => ({ id: `generated-fossgis-${index}`, coordinate, label: `Generated anchor ${index + 1}`, kind: 'generated' }))
    } else {
      const locations = request.mode === 'round-trip' ? [...explicit, explicit[0]] : explicit
      routed = await this.route(locations, signal, request.mode === 'round-trip')
    }
    const coordinates = routed.geometry.coordinates as Coordinate[]
    validateRoutedGeometry(coordinates, routed.distance / 1000, request)
    signal?.throwIfAborted()
    const elevation = await fetchElevationProfile(coordinates, signal)
    signal?.throwIfAborted()
    const now = new Date().toISOString()
    const de = request.locale === 'de'
    return {
      id: crypto.randomUUID(), name: createRouteName(request.locale, request.profile, request.mode, request.waypoints), createdAt: now, updatedAt: now,
      profile: request.profile, mode: request.mode, preferences: request.preferences, geometry: routed.geometry, waypoints: [...request.waypoints, ...generatedWaypoints],
      metrics: { distanceKm: Math.round(routed.distance / 100) / 10, durationMinutes: Math.max(1, Math.round(routed.duration / 60)), elevationGainM: elevation.gain, elevationLossM: elevation.loss, asphaltPercent: 0, cyclewayPercent: 0, surfaceAnalyzed: false, elevationAnalyzed: elevation.profile.length > 1, confidence: 'verified', elevationProfile: elevation.profile, elevationDistancesKm: elevation.distances },
      warnings: [...qualityWarning, de ? 'Untergrund und Radweganteil sind bei diesem Router nicht analysiert.' : 'Surface and cycleway share are not analysed by this router.', de ? 'Dieser Router verwendet ein allgemeines Fahrradprofil. Fahrradtyp und zusätzliche Wünsche werden hier nicht getrennt berücksichtigt.' : 'This router uses a general bicycle profile. Bike types and additional preferences are not handled separately.'],
      provenance: { routingEngine: 'FOSSGIS OSRM Bike', primaryDataSource: 'OpenStreetMap · swisstopo elevation', graphVersion: 'FOSSGIS rolling OSM graph', dataUpdatedAt: null, analyzedAt: now, regionId: 'ch', confidence: elevation.profile.length ? 'medium' : 'low' },
    }
  }
}
