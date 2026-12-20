import type { BikeProfile, Coordinate, PlannedRoute, PlanningRequest, RouteSection, RouteSections, Waypoint } from '../domain'
import { cumulativeDistances } from '../route-analysis'
import { createRouteName } from '../route-name'
import { RoutingError, routingErrorCode } from './errors'
import { routingSignal } from './transport'
import { validateRoutedGeometry } from './geometry-quality'
import { createRoundTripSeeds, distanceKm, evaluateRoundTrip, type RouteQuality } from './round-trip-quality'
import { sectionBreakdown, sectionWarnings } from './section-analysis'
import { trailDifficulty, trailWarnings } from './mtb-quality'
import { fetchElevationProfile } from './swiss-elevation'
import { calibratedElevation } from './elevation-quality'
import { closureExclusionPoints, closureIntersections, fetchSwissClosures } from './swiss-closures'
import { enrichSwissNetwork, officialAnchorSeeds } from './swiss-network'
import { removeLegSpurs, removeRoundTripSpurs, retainExtraRanges } from './loop-cleanup'
import type { RoutingProvider } from './provider'

export const ORS_URL = 'https://api.heigit.org/openrouteservice'
const mountain = 'cycling-mountain'
const road = 'cycling-road'
const regular = 'cycling-regular'

function orsProfile(request: PlanningRequest) {
  const profiles: Record<BikeProfile, string> = { road, mtb: mountain, gravel: mountain, touring: regular, city: regular }
  if (request.profile !== 'mtb' && request.preferences.surface === 'mostly-paved') return road
  return profiles[request.profile]
}

type Extra = { values?: number[][] }
type Extras = Record<string, Extra | undefined>
type OrsPayload = {
  features?: { geometry?: { type?: string; coordinates?: number[][] }; properties?: { summary?: { distance?: number; duration?: number }; extras?: Extras; way_points?: number[] } }[]
  metadata?: { engine?: { version?: string; graph_date?: string; osm_date?: string } }
  error?: { code?: number; message?: string } | string
}

const surfaceCodes: Record<number, string> = { 1: 'paved', 2: 'path', 3: 'paved_smooth', 4: 'paved', 5: 'paved_rough', 8: 'compacted', 9: 'compacted', 10: 'gravel', 11: 'dirt', 12: 'dirt', 13: 'path', 14: 'paved_rough', 17: 'path', 18: 'paved_rough' }
const wayCodes: Record<number, string> = { 1: 'road', 2: 'road', 3: 'street', 4: 'path', 5: 'track', 6: 'cycleway', 7: 'footway', 8: 'steps', 9: 'ferry', 10: 'construction' }
const grades: Record<number, number> = { '-5': -16, '-4': -13, '-3': -8.5, '-2': -5.5, '-1': -2.5, 0: 0, 1: 2.5, 2: 5.5, 3: 8.5, 4: 13, 5: 16 }

/** The ranges use geometry vertex indices; merge their boundaries in route order. */
export function orsSections(coordinates: Coordinate[], extras: Extras, graphVersion: string): RouteSections | undefined {
  const distances = cumulativeDistances(coordinates)
  const total = distances.at(-1) ?? 0
  const data = new Map<string, number[][]>()
  const bounds = new Set([0, coordinates.length - 1])
  for (const [key, extra] of Object.entries(extras)) {
    if (!Array.isArray(extra?.values)) continue
    const ranges = extra.values
    let previous = 0
    if (ranges.some(range => {
      if (!Array.isArray(range) || range.length !== 3 || !range.every(Number.isInteger) || range[0] !== previous || range[1] < range[0] || range[1] >= coordinates.length) return true
      previous = range[1]
      return false
    }) || previous !== coordinates.length - 1) continue
    data.set(key, ranges)
    for (const [from, to] of ranges) { bounds.add(from); bounds.add(to) }
  }
  if (!total || !data.size) return undefined
  const stations = [...bounds].sort((a,b) => a-b)
  const positions = new Map<string, number>()
  const sections: RouteSection[] = []
  const at = (key: string, index: number) => {
    const ranges = data.get(key)
    if (!ranges) return undefined
    let position = positions.get(key) ?? 0
    while (position < ranges.length && ranges[position][1] <= index) position++
    positions.set(key, position)
    return ranges[position]?.[2]
  }
  for (let i = 1; i < stations.length; i++) {
    const from = stations[i-1], to = stations[i]
    if (distances[to] <= distances[from]) continue
    const surface = at('surface', from), way = at('waytype', from), difficulty = at('traildifficulty', from), grade = at('steepness', from), category = at('waycategory', from) ?? 0
    sections.push({ startKm: distances[from], endKm: distances[to], surface: surfaceCodes[surface ?? 0], use: category & 8 ? 'ferry' : category & 4 ? 'steps' : wayCodes[way ?? 0], dismount: !!(category & 4) || way === 8, mtbScale: difficulty !== undefined && difficulty >= 1 && difficulty <= 7 ? String(difficulty - 1) : undefined, gradePercent: grades[grade ?? 99] })
  }
  return sections.length ? { source: 'ors', graphVersion, geometryLengthKm: total, matchedLengthKm: total, sections } : undefined
}

function validIso(value?: string) {
  return value && Number.isFinite(Date.parse(value)) && Date.parse(value) > Date.UTC(2000,0,1) ? new Date(value).toISOString() : null
}

function avoidClosedAreas(points: Coordinate[]): GeoJSON.MultiPolygon {
  return { type: 'MultiPolygon', coordinates: points.map(([lon, lat]) => {
    const dy = 18 / 111_195, dx = dy / Math.cos(lat * Math.PI / 180)
    return [[[lon - dx, lat - dy], [lon + dx, lat - dy], [lon + dx, lat + dy], [lon - dx, lat + dy], [lon - dx, lat - dy]]]
  }) }
}

export class OrsRoutingProvider implements RoutingProvider {
  readonly id = 'ors' as const
  constructor(private readonly key: string, private readonly baseUrl = ORS_URL) {}

  async plan(request: PlanningRequest, signal?: AbortSignal): Promise<PlannedRoute> {
    const profile = orsProfile(request), mtb = request.profile === 'mtb', de = request.locale === 'de'
    const startedAt = Date.now()
    const origin = request.waypoints[0].coordinate
    const autoRound = request.mode === 'round-trip' && request.waypoints.length === 1
    const closures = await fetchSwissClosures(signal)
    const explicit = request.waypoints.map(point => point.coordinate)
    const candidates: { coordinates: Coordinate[]; heights: number[]; km: number; seconds: number; sections: RouteSections; networkUpdatedAt?: string; graphVersion: string; osmDate: string | null; version: string; anchors: Waypoint[]; quality?: RouteQuality; score: number }[] = []
    let failure: unknown
    const technicalProfile = profile === mountain
    const level = mtb ? request.preferences.mtbLevel ?? 'easy' : 'easy'
    // Reserve the final attempt for a simple return route when the loop search
    // has produced no useful alternative. Good loops stop the search early.
    const maxAttempts = autoRound ? 6 : 3
    let nativeLength = request.targetDistanceKm
    let nativeSeed = technicalProfile ? 2 : 1
    let lastNativeDistance = 0
    let closedAreas: GeoJSON.MultiPolygon | undefined
    const swissDirectory = process.env.ROUTING_SWISS_DATA_DIR || `${process.cwd()}/routing-assets`
    const officialSeeds = autoRound && technicalProfile ? officialAnchorSeeds(origin, request.targetDistanceKm, true, swissDirectory) : []
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      signal?.throwIfAborted()
      // Reserve time for delivering a previously calculated candidate and its elevation profile.
      if (Date.now() - startedAt > 33_000 || (candidates.length && Date.now() - startedAt > 24_000)) break
      const allowShortSteps = !autoRound && attempt > 0 && (routingErrorCode(failure) === 'NO_ROUTE' || attempt === 2)
      const adjustEndpoint = !autoRound && attempt === 1 && routingErrorCode(failure) === 'POINT_OFF_NETWORK'
      if (!autoRound && attempt > 0 && !allowShortSteps && !closedAreas && !adjustEndpoint) break
      if (!autoRound && attempt === 2 && !closedAreas) break
      const hasGoodLoop = candidates.some(candidate => candidate.quality?.acceptable && candidate.quality.longestRepeatedKm <= .25 && candidate.quality.repeatedShare <= .025)
      if (attempt === 5 && hasGoodLoop) break
      const alternateNative = !hasGoodLoop && (attempt === 2 || attempt === 4 || attempt === 3 && candidates.length > 0)
      const nativeRound = autoRound && request.targetDistanceKm <= 100 && (attempt < 2 || alternateNative)
      if (attempt === 1 && nativeRound) {
        if (lastNativeDistance > 0 && Math.abs(lastNativeDistance / request.targetDistanceKm - 1) > .10) nativeLength = Math.min(100, Math.max(2, request.targetDistanceKm * Math.max(.60, Math.min(1.45, request.targetDistanceKm / lastNativeDistance))))
        else nativeSeed++
      }
      if (attempt === 2 && nativeRound) { nativeLength = technicalProfile || request.profile === 'road' ? request.targetDistanceKm : request.targetDistanceKm * .8; nativeSeed = request.profile === 'road' ? 3 : 4 }
      if (attempt === 3 && nativeRound) { nativeLength = request.targetDistanceKm; nativeSeed = 5 }
      if (attempt === 4 && nativeRound) { nativeLength = candidates.length ? request.targetDistanceKm : request.targetDistanceKm * .65; nativeSeed = candidates.length ? 6 : 1 }
      const scale = lastNativeDistance > request.targetDistanceKm * 1.4 ? Math.max(.35, request.targetDistanceKm / lastNativeDistance) : 1
      const simpleReturn = autoRound && attempt === 5
      const seed = autoRound && !nativeRound ? (officialSeeds[attempt - 2] ?? createRoundTripSeeds(origin, request.targetDistanceKm, simpleReturn ? .4 : scale, simpleReturn ? 'corridor' : attempt === 2 ? 'petal' : 'triangle')[simpleReturn ? 2 : attempt]) : undefined
      const anchors = seed?.locations.map(point => [point.lon, point.lat] as Coordinate) ?? []
      const coordinates = nativeRound ? [origin] : seed ? [origin, ...(simpleReturn ? anchors.slice(0, 1) : anchors), origin] : request.mode === 'round-trip' ? [...explicit, origin] : explicit
      const steepness = request.preferences.climbing === 'avoid' || technicalProfile && level === 'easy' ? 0 : request.preferences.climbing === 'challenge' ? 3 : 1
      try {
        const response = await fetch(`${this.baseUrl.replace(/\/$/, '')}/v2/directions/${profile}/geojson`, {
          method: 'POST', headers: { Authorization: this.key, 'Content-Type': 'application/json', Accept: 'application/geo+json, application/json' },
          body: JSON.stringify({ coordinates, radiuses: coordinates.map((_,index) => adjustEndpoint && (index === 0 || index === coordinates.length - 1) ? 750 : 500), elevation: true, instructions: false, units: 'm', preference: request.preferences.safety === 'direct' ? 'shortest' : 'recommended', extra_info: ['surface', 'waytype', 'waycategory', 'steepness', ...(technicalProfile ? ['traildifficulty'] : [])], options: { avoid_features: allowShortSteps ? ['ferries', 'fords'] : ['steps', 'ferries', 'fords'], profile_params: { weightings: { steepness_difficulty: steepness } }, ...(closedAreas && !nativeRound && request.targetDistanceKm <= 150 ? { avoid_polygons: closedAreas } : {}), ...(nativeRound ? { round_trip: { length: nativeLength * 1000, points: technicalProfile || request.profile === 'road' || attempt >= 2 ? 2 : 3, seed: nativeSeed } } : {}) } }),
          signal: routingSignal(Math.max(1_000, Math.min(12_000, 35_000 - (Date.now() - startedAt))), signal), redirect: 'error', cache: 'no-store',
        })
        const payload = await response.json().catch(() => ({})) as OrsPayload
        if (!response.ok) {
          const error = typeof payload.error === 'object' ? payload.error : undefined
          if (error?.code === 2009) throw new RoutingError('NO_ROUTE')
          if (error?.code === 2010) throw new RoutingError('POINT_OFF_NETWORK')
          if (response.status === 429 || (response.status === 403 && /limit|quota/i.test(typeof payload.error === 'string' ? payload.error : error?.message ?? ''))) throw new RoutingError('ROUTER_LIMIT')
          if (response.status === 401 || response.status === 403) throw new RoutingError('ROUTER_CONFIG')
          throw new RoutingError(response.status === 504 || response.status === 408 ? 'ROUTER_TIMEOUT' : 'ROUTER_UNAVAILABLE')
        }
        const feature = payload.features?.[0], props = feature?.properties
        let shape = feature?.geometry?.coordinates
        if (feature?.geometry?.type !== 'LineString' || !Array.isArray(shape) || shape.some(point => !Array.isArray(point) || point.length < 2 || !point.slice(0,2).every(Number.isFinite))) throw new RoutingError('ROUTE_QUALITY_FAILED')
        let points = shape.map(point => [point[0],point[1]] as Coordinate)
        let km = (props?.summary?.distance ?? 0) / 1000, seconds = props?.summary?.duration ?? 0
        let extras = props?.extras ?? {}
        if (nativeRound && Number.isFinite(km) && km > 0) lastNativeDistance = km
        if (!Number.isFinite(seconds) || seconds <= 0) throw new RoutingError('ROUTE_QUALITY_FAILED')
        validateRoutedGeometry(points, km, request, adjustEndpoint ? .75 : .5)
        if (autoRound || props?.way_points?.length === coordinates.length) {
          const cleaned = autoRound ? removeRoundTripSpurs(points) : removeLegSpurs(points, props!.way_points!)
          if (cleaned) {
            extras = retainExtraRanges(extras, cleaned.edges, points.length)
            const ratio = cleaned.lengthKm / cleaned.originalKm
            shape = cleaned.vertices.map(index => shape![index])
            points = cleaned.coordinates
            km *= ratio
            seconds *= ratio
            validateRoutedGeometry(points, km, request, adjustEndpoint ? .75 : .5)
          }
        }
        if (nativeRound) lastNativeDistance = km
        const affected = closures ? closureIntersections(points, closures.closures) : []
        if (affected.length) {
          if (km <= 150) closedAreas = avoidClosedAreas(closureExclusionPoints(affected))
          throw new RoutingError('ROUTE_CLOSED')
        }
        const engine = payload.metadata?.engine
        const graphVersion = validIso(engine?.graph_date) ?? 'unknown'
        const version = typeof engine?.version === 'string' ? engine.version.slice(0, 50) : ''
        const rawSections = orsSections(points, extras, graphVersion)
        if (!rawSections) throw new RoutingError(mtb ? 'MTB_UNAVAILABLE' : 'ROUTE_QUALITY_FAILED')
        const swiss = enrichSwissNetwork(rawSections, points, mtb, swissDirectory)
        const sections = swiss.analysis
        const trailChecked = !!orsSections(points, { traildifficulty: extras.traildifficulty }, graphVersion)
        const wayTypesChecked = !!orsSections(points, { waytype: extras.waytype }, graphVersion)
        const summary = sectionBreakdown(sections.sections)
        if (allowShortSteps && (summary.stepsKm > .05 || summary.ferryKm > .001 || !orsSections(points, { waycategory: props?.extras?.waycategory, waytype: props?.extras?.waytype }, graphVersion))) throw new RoutingError('NO_ROUTE')
        const difficulty = trailDifficulty(sections, level)
        if (technicalProfile && (!trailChecked || !wayTypesChecked)) throw new RoutingError('MTB_UNAVAILABLE')
        if (technicalProfile && (difficulty.tooHardKm > .001 || difficulty.blockedKm > .001)) throw new RoutingError('TRAIL_DIFFICULTY')
        const quality = autoRound ? evaluateRoundTrip(points, origin, km, request.targetDistanceKm) : undefined
        // Distance and repeated paths are preferences. A complete route that
        // passes geometry, closures and difficulty checks remains a candidate.
        if (quality && (!quality.closed || !Number.isFinite(quality.score))) throw new RoutingError('ROUTE_QUALITY_FAILED')
        const officialKm = sections.sections.reduce((sum, section) => sum + (section.officialNetwork ? section.endKm - section.startKm : 0), 0)
        const score = (quality?.score ?? 0) + (quality ? quality.distanceDeviation * 10 + quality.repeatedShare * 160 + Math.min(100, quality.longestRepeatedKm * 18) : 0) + Math.min(50, summary.stepsKm * 100) + (mtb && request.preferences.surface !== 'mostly-paved' ? 45 * summary.pavedKm / km : 0) + (request.profile === 'road' || request.preferences.surface === 'mostly-paved' ? 120 * summary.unpavedKm / km : 0) - (mtb ? 12 * officialKm / km : 0)
        const distances = cumulativeDistances(points)
        const generated: Waypoint[] = autoRound ? [.25,.5,.75].map((fraction,index) => ({ id: `generated-ors-${index}`, kind: 'generated', label: `Generated anchor ${index + 1}`, coordinate: points[distances.findIndex(distance => distance >= distances.at(-1)! * fraction)] })) : []
        candidates.push({ coordinates: points, heights: shape.map(point => point[2]), km, seconds, sections, networkUpdatedAt: swiss.updatedAt, graphVersion, osmDate: validIso(engine?.osm_date), version, anchors: generated, quality, score })
        if (!autoRound || (quality?.acceptable && quality.repeatedShare <= .025 && quality.longestRepeatedKm <= .25 && (!mtb || summary.unpavedKm / km >= .35) && (request.profile !== 'road' || summary.unpavedKm / km < .02))) break
      } catch (error) {
        signal?.throwIfAborted()
        failure = error
        if (['ROUTER_LIMIT','ROUTER_CONFIG'].includes(routingErrorCode(error))) break
        if (['ROUTER_UNAVAILABLE','ROUTER_TIMEOUT'].includes(routingErrorCode(error)) && (!autoRound || candidates.length || Date.now() - startedAt > 26_000)) break
      }
    }
    const best = candidates.sort((a,b) => a.score - b.score)[0]
    if (!best) throw failure ?? new RoutingError('NO_ROUTE')
    const analysis = best.sections
    const summary = sectionBreakdown(analysis.sections)
    const elevationBudget = 45_000 - (Date.now() - startedAt)
    const official = elevationBudget > 1_000 ? await fetchElevationProfile(best.coordinates, routingSignal(elevationBudget, signal), true) : { profile: [], distances: [] }
    signal?.throwIfAborted()
    const fallbackAvailable = best.heights.length === best.coordinates.length && best.heights.every(height => Number.isFinite(height) && height >= -1000 && height <= 10000)
    const heights = official.profile.length > 1 ? official.profile : fallbackAvailable ? best.heights : []
    const distances = official.profile.length > 1 ? official.distances : fallbackAvailable ? cumulativeDistances(best.coordinates) : []
    const elevation = calibratedElevation(heights, distances, analysis)
    const warnings = sectionWarnings(analysis.sections, request.locale)
    const startOffset = distanceKm(origin, best.coordinates[0])
    const requestedEnd = request.mode === 'round-trip' ? origin : explicit.at(-1)!
    const endOffset = distanceKm(requestedEnd, best.coordinates.at(-1)!)
    if (startOffset > .05) warnings.push(de ? `Routenstart liegt ${Math.round(startOffset * 1000)} m vom gewählten Start entfernt auf dem erreichbaren Wegenetz.` : `The route starts ${Math.round(startOffset * 1000)} m from the selected start on the reachable network.`)
    if (request.mode === 'one-way' && endOffset > .05) warnings.push(de ? `Routenziel liegt ${Math.round(endOffset * 1000)} m vom gewählten Ziel entfernt auf dem erreichbaren Wegenetz.` : `The route ends ${Math.round(endOffset * 1000)} m from the selected destination on the reachable network.`)
    if (summary.stepsKm > .001 && summary.stepsKm < .02) warnings.push(de ? `${Math.round(summary.stepsKm * 1000)} m Schiebe- oder Treppenabschnitte.` : `${Math.round(summary.stepsKm * 1000)} m of dismount or stair sections.`)
    if (technicalProfile) warnings.push(...trailWarnings(analysis, request.locale, level))
    if (!closures) warnings.push(de ? 'Aktuelle amtliche Sperrungsmeldungen nicht verfügbar.' : 'Current official closure data unavailable.')
    if (!best.networkUpdatedAt) warnings.push(de ? 'Amtlicher Veloland-/Mountainbikeland-Netzabgleich nicht verfügbar.' : 'Official Veloland/Mountainbikeland network matching unavailable.')
    if (best.quality && best.quality.distanceDeviation > .10) warnings.push(de ? `Wunschdistanz: ${request.targetDistanceKm} km, berechnet: ${best.km.toFixed(1)} km.` : `Requested distance: ${request.targetDistanceKm} km, calculated: ${best.km.toFixed(1)} km.`)
    if (best.quality && best.quality.repeatedShare > .075) warnings.push(de ? `Etwa ${Math.round(best.quality.repeatedShare * 100)} % der Strecke werden erneut befahren.` : `About ${Math.round(best.quality.repeatedShare * 100)}% of the route is ridden again.`)
    if (best.quality && best.quality.excursionKm > .4) warnings.push(de ? `Die Runde enthält etwa ${best.quality.excursionKm.toFixed(1)} km mögliche zusätzliche Schleifen.` : `The route contains approximately ${best.quality.excursionKm.toFixed(1)} km of possible additional loops.`)
    if (best.quality && best.quality.repeatedShare > .25) warnings.push(de ? 'Diese Tour enthält längere Hin- und Rückwege, weil keine kürzere Rundverbindung gefunden wurde.' : 'This tour includes longer out-and-back segments because a shorter loop connection could not be found.')
    if (request.profile === 'gravel' && profile === mountain) warnings.push(de ? 'Gravel verwendet das MTB-Netz von openrouteservice; Naturwege vor Ort beurteilen.' : 'Gravel uses the openrouteservice mountain bike network; assess unpaved paths locally.')
    if (request.preferences.safety === 'quiet') warnings.push(de ? 'Strassenwahl nach dem empfohlenen Fahrradprofil; Verkehrsdaten sind nicht verfügbar.' : 'Road choice uses the recommended bicycle profile; traffic data is unavailable.')
    if (request.preferences.surface === 'mostly-paved' && summary.unpavedKm > .1) warnings.push(de ? 'Der Wunsch nach befestigten Wegen konnte nicht vollständig erfüllt werden.' : 'The preference for paved roads could not be fully met.')
    const now = new Date().toISOString()
    return { id: crypto.randomUUID(), name: createRouteName(request.locale, request.profile, request.mode, request.waypoints), createdAt: now, updatedAt: now, profile: request.profile, mode: request.mode, preferences: request.preferences, geometry: { type: 'LineString', coordinates: best.coordinates }, waypoints: [...request.waypoints, ...best.anchors], metrics: { distanceKm: Math.round(best.km * 10) / 10, durationMinutes: Math.max(1, Math.round(best.seconds / 60)), elevationGainM: elevation.gain, elevationLossM: elevation.loss, asphaltPercent: summary.asphaltPercent, cyclewayPercent: summary.cyclewayPercent, surfaceAnalyzed: summary.pavedKm + summary.unpavedKm > 0, routeSections: analysis, swissNetworkUpdatedAt: best.networkUpdatedAt, closureCheckedAt: closures?.checkedAt, elevationSource: official.profile.length > 1 ? 'swisstopo COMB' : fallbackAvailable ? 'openrouteservice elevation' : undefined, elevationAnalyzed: heights.length > 1, elevationProfile: elevation.profile, elevationDistancesKm: distances, confidence: 'verified' }, warnings, provenance: { routingEngine: `openrouteservice ${best.version}`.trim(), primaryDataSource: '© openrouteservice by HeiGIT · © OpenStreetMap contributors', graphVersion: best.graphVersion, dataUpdatedAt: best.osmDate, analyzedAt: now, regionId: 'ch', confidence: 'medium' } }
  }
}
