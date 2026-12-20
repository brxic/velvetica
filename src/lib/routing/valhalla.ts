import type { BikeProfile, Coordinate, Locale, PlannedRoute, PlanningRequest, RouteSections, RoutePreferences } from '@/lib/domain'
import type { RoutingProvider } from './provider'
import { decodePolyline } from './polyline'
import { distanceKm as coordinateDistanceKm, compareRouteQuality, createRoundTripSeeds, evaluateRoundTrip, usableRoundTrip, type RouteQuality } from './round-trip-quality'
import { validateRoutedGeometry } from './geometry-quality'
import { createRouteName } from '@/lib/route-name'
import { matchedSections, sampleGeometry, sectionBreakdown, sectionWarnings, type TraceResponse } from './section-analysis'
import { RoutingError } from './errors'
import { calibratedElevation } from './elevation-quality'
import { fetchElevationProfile } from './swiss-elevation'
import { enrichWithOsmTags, isOsmIndexCurrent, lookupWayTags } from './osm-way-index'
import { enrichSwissNetwork, officialAnchorSeeds, swissNetworksReady } from './swiss-network'
import { closureExclusionPoints, closureIntersections, loadSwissClosures } from './swiss-closures'
import { trailDifficulty, trailSectionBlocked, trailWarnings } from './mtb-quality'
import { routerResponse, routingSignal } from './transport'

type ValhallaLeg = { shape: string | GeoJSON.LineString }
type ValhallaResponse = { trip?: { summary?: { length?: number; time?: number }; legs?: ValhallaLeg[]; status_message?: string } }

const bicycleType: Record<BikeProfile, 'road' | 'cross' | 'hybrid' | 'city' | 'mountain'> = {
  road: 'road', gravel: 'cross', touring: 'hybrid', city: 'city', mtb: 'mountain',
}

function collectCoordinates(legs: ValhallaLeg[]): Coordinate[] {
  return legs.flatMap((leg, index) => {
    const coordinates = typeof leg.shape === 'string' ? decodePolyline(leg.shape) : leg.shape.coordinates as Coordinate[]
    return index === 0 ? coordinates : coordinates.slice(1)
  })
}

async function fetchElevation(baseUrl: string, coordinates: Coordinate[], signal?: AbortSignal) {
  if (process.env.ROUTING_ELEVATION_SOURCE === 'swisstopo') {
    const result = await fetchElevationProfile(coordinates, signal, true)
    if (result.profile.length > 1) return { profile: result.profile, distances: result.distances, source: 'swisstopo COMB' }
  }
  const samples = sampleGeometry(coordinates, .04)
  const sampled = samples.map((sample) => sample.coordinate)
  const sampledDistances = samples.map((sample) => sample.distance)
  try {
    const response = await fetch(`${baseUrl.replace(/\/$/, '')}/height`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: routingSignal(5_000, signal),
      body: JSON.stringify({ shape: sampled.map(([lon, lat]) => ({ lat, lon })) }),
    })
    if (!response.ok) throw new Error('VALHALLA_HEIGHT_FAILED')
    const data = await response.json() as { height?: Array<number | null> }
    const valid = (data.height ?? []).flatMap((height, index) => typeof height === 'number' && Number.isFinite(height) && height >= -1000 && height <= 10000 && index < sampled.length ? [{ height, distance: sampledDistances[index] }] : [])
    if (valid.length < samples.length * .98 || valid[0]?.distance !== 0 || valid.at(-1)?.distance !== sampledDistances.at(-1)) throw new Error('INCOMPLETE_ELEVATION')
    const profile = valid.map(sample => sample.height)
    return { profile, distances: valid.map(sample => sample.distance), source: 'Valhalla elevation model' }
  } catch { return { profile: [], distances: [], source: undefined } }
}

async function fetchRouteAttributes(baseUrl: string, coordinates: Coordinate[], bicycleOptions: object, locale: Locale, signal?: AbortSignal) {
  try {
    const response = await fetch(`${baseUrl.replace(/\/$/, '')}/trace_attributes`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: routingSignal(12_000, signal),
      body: JSON.stringify({
        shape: coordinates.map(([lon, lat]) => ({ lat, lon })), costing: 'bicycle', shape_match: 'walk_or_snap',
        costing_options: { bicycle: bicycleOptions },
        filters: { action: 'include', attributes: ['shape', 'edge.length', 'edge.surface', 'edge.use', 'edge.cycle_lane', 'edge.tunnel', 'edge.dismount', 'edge.bridge', 'edge.id', 'edge.way_id', 'edge.road_class', 'edge.bicycle_network', 'edge.weighted_grade', 'edge.begin_shape_index', 'edge.end_shape_index'] },
      }),
    })
    if (!response.ok) throw new Error('VALHALLA_ATTRIBUTES_FAILED')
    const analysis = matchedSections(coordinates, await response.json() as TraceResponse)
    return { ...sectionBreakdown(analysis.sections), analysis, analyzed: true, warnings: sectionWarnings(analysis.sections, locale) }
  } catch { return { asphaltPercent: 0, cyclewayPercent: 0, analysis: undefined, analyzed: false, warnings: [locale === 'de' ? 'Oberflächen- und Wegattribute konnten für diese Route nicht zuverlässig ausgewertet werden.' : 'Surface and path attributes could not be reliably analyzed for this route.'] } }
}

async function fetchGraphMetadata(baseUrl: string, signal?: AbortSignal) {
  try {
    const response = await fetch(`${baseUrl.replace(/\/$/, '')}/status`, { signal: routingSignal(3_000, signal) })
    if (!response.ok) throw new Error('VALHALLA_STATUS_FAILED')
    const status = await response.json() as { version?: string; tileset_last_modified?: number }
    return {
      engineVersion: status.version ?? 'unknown',
      graphVersion: status.tileset_last_modified ? String(status.tileset_last_modified) : 'unknown',
      dataUpdatedAt: status.tileset_last_modified && Number.isFinite(status.tileset_last_modified) && status.tileset_last_modified > 0 ? new Date(status.tileset_last_modified * 1000).toISOString() : null,
    }
  } catch { return { engineVersion: 'unknown', graphVersion: 'unknown', dataUpdatedAt: null } }
}

function trailExclusions(coordinates: Coordinate[], analysis: RouteSections, level: RoutePreferences['mtbLevel']) {
  const samples = sampleGeometry(coordinates, .02)
  const blocked = analysis.sections.filter(section => {
    const status = trailSectionBlocked(section, level)
    return status.blocked || status.tooHard
  })
  return blocked.slice(0, 40).map(section => {
    const target = (section.startKm + section.endKm) / 2
    return samples.reduce((best, sample) => Math.abs(sample.distance - target) < Math.abs(best.distance - target) ? sample : best).coordinate
  })
}

export class ValhallaProvider implements RoutingProvider {
  readonly id = 'valhalla' as const
  constructor(private readonly baseUrl: string) {}

  async plan(request: PlanningRequest, signal?: AbortSignal): Promise<PlannedRoute> {
    const mtb = request.profile === 'mtb'
    const closureSnapshot = loadSwissClosures()
    const dedicatedService = !!process.env.ROUTING_SERVICE_TOKEN
    let graphPromise: ReturnType<typeof fetchGraphMetadata> | undefined
    if (dedicatedService) {
      if (!closureSnapshot || !swissNetworksReady()) throw new RoutingError('ROUTER_UNAVAILABLE')
      graphPromise = fetchGraphMetadata(this.baseUrl, signal)
      if (!isOsmIndexCurrent((await graphPromise).graphVersion)) throw new RoutingError('ROUTER_UNAVAILABLE')
    }
    const bicycleOptions = {
      bicycle_type: bicycleType[request.profile],
      cycling_speed: request.profile === 'road' ? 25 : request.profile === 'gravel' ? 20 : request.profile === 'city' || request.profile === 'mtb' ? 16 : 18,
      use_roads: request.preferences.safety === 'quiet' ? .04 : request.preferences.safety === 'direct' ? .6 : request.profile === 'city' || request.profile === 'mtb' ? .12 : .3,
      use_hills: request.preferences.climbing === 'avoid' ? .05 : request.preferences.climbing === 'challenge' ? .8 : request.profile === 'city' ? .12 : request.profile === 'touring' ? .22 : request.profile === 'mtb' ? .65 : .4,
      avoid_bad_surfaces: request.preferences.surface === 'mostly-paved' ? 1 : request.preferences.surface === 'unpaved-friendly' ? (request.profile === 'road' ? .85 : .1) : request.profile === 'road' ? 1 : request.profile === 'gravel' ? .35 : request.profile === 'mtb' ? .25 : .85,
      steps_factor: request.profile === 'mtb' ? 150 : 80, use_ferry: .05,
    }
    const routeCandidate = async (locations: Array<{ lat: number; lon: number; type: 'break' | 'through' | 'via' }>, exclusions: Coordinate[] = [], alternateCosting?: typeof bicycleOptions) => {
      const response = await fetch(`${this.baseUrl.replace(/\/$/, '')}/route`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: routingSignal(20_000, signal),
        body: JSON.stringify({
          locations: locations.map((location, index) => ({ ...location, search_cutoff: request.mode === 'round-trip' && request.waypoints.length === 1 && location.type === 'through' && index > 0 ? 1800 : 500 })), costing: 'bicycle', units: 'kilometers', language: request.locale === 'de' ? 'de-DE' : 'en-US',
          costing_options: { bicycle: alternateCosting ?? bicycleOptions },
          ...(exclusions.length ? { exclude_locations: exclusions.slice(0, 50).map(([lon, lat]) => ({ lon, lat })) } : {}),
        }),
      })
      await routerResponse(response, 'valhalla')
      const result = await response.json() as ValhallaResponse
      const coordinates = collectCoordinates(result.trip?.legs ?? [])
      if (coordinates.length < 2) throw new RoutingError('NO_ROUTE')
      return { coordinates, distanceKm: result.trip?.summary?.length ?? 0, durationSeconds: result.trip?.summary?.time ?? 0 }
    }

    const routeAvoidingClosures = async (locations: Parameters<typeof routeCandidate>[0], exclusions: Coordinate[] = [], costing?: typeof bicycleOptions) => {
      let route = await routeCandidate(locations, exclusions, costing)
      if (!closureSnapshot) return route
      let affected = closureIntersections(route.coordinates, closureSnapshot.closures)
      if (!affected.length) return route
      route = await routeCandidate(locations, [...closureExclusionPoints(affected), ...exclusions], costing)
      affected = closureIntersections(route.coordinates, closureSnapshot.closures)
      if (affected.length) throw new RoutingError('ROUTE_CLOSED')
      return route
    }

    let explicitLocations = request.waypoints.map((point) => ({ lat: point.coordinate[1], lon: point.coordinate[0], type: point.kind === 'via' ? 'via' as const : point.kind === 'shaping' || point.kind === 'generated' ? 'through' as const : 'break' as const }))
    if (mtb && process.env.ROUTING_OSM_WAY_INDEX) {
      graphPromise ??= fetchGraphMetadata(this.baseUrl, signal)
      const graph = await graphPromise
      try {
        const response = await fetch(`${this.baseUrl.replace(/\/$/, '')}/locate`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: routingSignal(5_000, signal),
          body: JSON.stringify({ locations: explicitLocations.map(point => ({ ...point, radius: 150, search_cutoff: 300 })), costing: 'bicycle', costing_options: { bicycle: bicycleOptions }, verbose: true }),
        })
        if (response.ok) {
          const results = await response.json() as Array<{ edges?: Array<{ correlated_lon: number; correlated_lat: number; distance: number; inbound_reach: number; outbound_reach: number; edge_info?: { way_id?: number }; edge?: { classification?: { use?: string } } }> }>
          const tags = lookupWayTags(results.flatMap(item => item.edges?.map(edge => edge.edge_info?.way_id ?? 0) ?? []), graph.graphVersion)
          explicitLocations = explicitLocations.map((point, i) => {
            const edge = results[i]?.edges?.find(edge => {
              const tag = tags.get(edge.edge_info?.way_id ?? 0)
              if (!tag || edge.distance > 250 || !edge.inbound_reach || !edge.outbound_reach || edge.edge?.classification?.use === 'ferry') return false
              const status = trailSectionBlocked({ startKm: 0, endKm: 1, bicycleAccess: tag.bicycle, access: tag.access, mtbScale: tag['mtb:scale'], sacScale: tag.sac_scale }, request.preferences.mtbLevel)
              return !status.blocked && !status.tooHard
            })
            return edge ? { ...point, lon: edge.correlated_lon, lat: edge.correlated_lat } : point
          })
        }
      } catch { signal?.throwIfAborted() }
    }
    let selected: Awaited<ReturnType<typeof routeCandidate>>
    let selectedQuality: RouteQuality | undefined
    let selectedAttributes: Awaited<ReturnType<typeof fetchRouteAttributes>> | undefined
    let selectedSwiss: ReturnType<typeof enrichSwissNetwork> | undefined
    let generatedWaypoints: PlanningRequest['waypoints'] = []

    if (request.mode === 'round-trip' && explicitLocations.length === 1) {
      const origin = request.waypoints[0].coordinate
      const originLocation = explicitLocations[0]
      type Seed = ReturnType<typeof createRoundTripSeeds>[number]
      type Candidate = { candidate: Awaited<ReturnType<typeof routeCandidate>>; seed: Seed; quality: RouteQuality }
      const runSeeds = async (seeds: Seed[]) => {
        const complete: Candidate[] = []
        let failure: unknown
        for (let offset = 0; offset < seeds.length; offset += 4) {
          signal?.throwIfAborted()
          const settled = await Promise.allSettled(seeds.slice(offset, offset + 4).map(async (seed) => {
            const candidate = await routeAvoidingClosures([originLocation, ...seed.locations, originLocation])
            validateRoutedGeometry(candidate.coordinates, candidate.distanceKm, request)
            return { candidate, seed, quality: evaluateRoundTrip(candidate.coordinates, origin, candidate.distanceKm, request.targetDistanceKm) }
          }))
          for (const result of settled) {
            if (result.status === 'fulfilled') complete.push(result.value)
            else failure ??= result.reason
          }
        }
        signal?.throwIfAborted()
        if (!complete.length && failure) throw failure
        return complete
      }

      const initial = [
        ...createRoundTripSeeds(origin, request.targetDistanceKm),
        ...createRoundTripSeeds(origin, request.targetDistanceKm, 1, 'petal'),
        ...createRoundTripSeeds(origin, request.targetDistanceKm, .65, 'petal'),
      ]
      let candidates: Candidate[]
      try { candidates = await runSeeds(initial) }
      catch (error) {
        if (!(error instanceof RoutingError) || !['NO_ROUTE','ROUTE_CLOSED'].includes(error.code)) throw error
        candidates = await runSeeds([...createRoundTripSeeds(origin, request.targetDistanceKm, .7, 'corridor'), ...officialAnchorSeeds(origin, request.targetDistanceKm, mtb)])
      }
      const sort = () => candidates.sort((a, b) => Number(usableRoundTrip(b.quality)) - Number(usableRoundTrip(a.quality)) || compareRouteQuality(a.quality, b.quality))
      sort()
      if (!candidates.length) throw new RoutingError('NO_ROUTE')
      // Each direction has very different network detours (lakes, mountains, rivers).
      // Calibrate that direction independently, including substantial contractions.
      const seen = new Set(initial.map((seed) => seed.id))
      if (!candidates[0].quality.acceptable || candidates[0].quality.repeatedShare > .075) {
        try {
          const corridor = createRoundTripSeeds(origin, request.targetDistanceKm, .9, 'corridor')
          corridor.forEach(seed => seen.add(seed.id))
          candidates = [...candidates, ...await runSeeds(corridor)]
          sort()
        } catch { signal?.throwIfAborted() }
      }
      for (let round = 0; round < 2; round++) {
        const best = candidates[0].quality
        if (best.acceptable && best.distanceDeviation <= .035 && best.repeatedShare <= .035) break
        const refinements: Seed[] = []
        for (const entry of candidates.slice(0, 8)) {
          const [family, index, scale] = entry.seed.id.split('-')
          if (family === 'network') continue
          const correction = Math.max(.28, Math.min(1.8, Number(scale) * request.targetDistanceKm / entry.candidate.distanceKm))
          for (const factor of round ? [.8, 1.15] : [1, .8]) {
            const seed = createRoundTripSeeds(origin, request.targetDistanceKm, correction * factor, family === 'corridor' ? 'corridor' : family === 'petal' ? 'petal' : 'triangle')[Number(index)]
            if (!seen.has(seed.id)) { seen.add(seed.id); refinements.push(seed) }
          }
        }
        if (!refinements.length) break
        try {
          candidates = [...candidates, ...await runSeeds(refinements)]
          sort()
        } catch { signal?.throwIfAborted(); break }
      }

      if (!candidates.some(entry => usableRoundTrip(entry.quality))) {
        try { candidates = [...candidates, ...await runSeeds(officialAnchorSeeds(origin, request.targetDistanceKm, mtb))]; sort() }
        catch { signal?.throwIfAborted() }
      }
      const usable = candidates.filter(({ quality }) => usableRoundTrip(quality))
      const finalists = usable.slice(0, mtb ? 10 : 5)
      if (!finalists.length) throw new Error('ROUTE_QUALITY_FAILED')
      // Geometry alone cannot tell whether a nice-looking loop uses stairs or
      // rough surfaces. Inspect a bounded set of viable candidates using the graph.
      graphPromise ??= fetchGraphMetadata(this.baseUrl, signal)
      const graph = await graphPromise
      const inspect = async (entry: Candidate) => {
        const attributes = await fetchRouteAttributes(this.baseUrl, entry.candidate.coordinates, bicycleOptions, request.locale, signal)
        const enriched = attributes.analysis ? enrichWithOsmTags({ ...attributes.analysis, graphVersion: graph.graphVersion }) : undefined
        const swiss = enriched ? enrichSwissNetwork(enriched, entry.candidate.coordinates, mtb) : undefined
        const summary = swiss ? sectionBreakdown(swiss.analysis.sections) : undefined
        const trail = mtb && swiss ? trailDifficulty(swiss.analysis, request.preferences.mtbLevel) : undefined
        const blocked = mtb && (!trail || !summary || summary.osmMatchedKm < entry.candidate.distanceKm * .93 || trail.tooHardKm > .001 || trail.blockedKm > .001)
        const surfaceWeight = request.preferences.surface === 'mostly-paved' || request.profile === 'road' ? 180 : request.preferences.surface === 'unpaved-friendly' || request.profile === 'gravel' || request.profile === 'mtb' ? 0 : 65
        const penalty = summary ? surfaceWeight * summary.unpavedKm / entry.candidate.distanceKm + Math.min(45, summary.stepsKm * 100) + 20 * summary.unknownKm / entry.candidate.distanceKm + (request.profile === 'road' ? 70 * summary.roughPavedKm / entry.candidate.distanceKm : 0) + Math.min(30, summary.ferryKm * 15) : 35
        const officialKm = swiss?.analysis.sections.reduce((sum, section) => sum + (section.officialNetwork ? section.endKm - section.startKm : 0), 0) ?? 0
        const mtbPenalty = mtb && summary && trail ? (request.preferences.surface === 'mostly-paved' ? 0 : 50 * summary.pavedKm / entry.candidate.distanceKm) + 15 * trail.unknownTrailKm / entry.candidate.distanceKm : 0
        return { ...entry, attributes, swiss, blocked, score: entry.quality.score + penalty + mtbPenalty - 12 * officialKm / entry.candidate.distanceKm + (entry.quality.repeatedShare > .10 ? 45 : 0) + (entry.quality.distanceDeviation > .10 ? 3 : 0) }
      }
      let inspected = await Promise.all(finalists.map(inspect))
      if (mtb && !inspected.some(candidate => !candidate.blocked)) {
        const retry = await Promise.allSettled(inspected.slice(0, 5).map(async entry => {
          const sections = entry.swiss?.analysis
          if (!sections) throw new RoutingError('MTB_UNAVAILABLE')
          const exclusions = trailExclusions(entry.candidate.coordinates, sections, request.preferences.mtbLevel)
          const candidate = await routeAvoidingClosures([originLocation, ...entry.seed.locations, originLocation], exclusions, { ...bicycleOptions, avoid_bad_surfaces: .9 })
          validateRoutedGeometry(candidate.coordinates, candidate.distanceKm, request)
          const quality = evaluateRoundTrip(candidate.coordinates, origin, candidate.distanceKm, request.targetDistanceKm)
          if (!usableRoundTrip(quality)) throw new RoutingError('ROUTE_QUALITY_FAILED')
          return inspect({ candidate, seed: entry.seed, quality })
        }))
        inspected = [...inspected, ...retry.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])]
      }
      if (mtb) {
        try {
          const networkSeeds = officialAnchorSeeds(origin, request.targetDistanceKm, true)
          const networkCandidates = await runSeeds(networkSeeds)
          const usableNetwork = networkCandidates.filter(entry => usableRoundTrip(entry.quality)).sort((a, b) => compareRouteQuality(a.quality, b.quality)).slice(0, 4)
          inspected = [...inspected, ...await Promise.all(usableNetwork.map(inspect))]
        } catch { signal?.throwIfAborted() }
      }
      signal?.throwIfAborted()
      inspected.sort((a, b) => Number(a.quality.repeatedShare > .10) - Number(b.quality.repeatedShare > .10) || a.score - b.score)
      const best = inspected.find(candidate => !candidate.blocked)
      if (!best) throw new RoutingError('TRAIL_DIFFICULTY')
      selected = best.candidate
      selectedQuality = best.quality
      selectedAttributes = best.attributes
      selectedSwiss = best.swiss
      generatedWaypoints = best.seed.locations.map((location, index) => ({
        id: `generated-${best.seed.id}-${index}`,
        coordinate: selected.coordinates.reduce((nearest, coordinate) => coordinateDistanceKm(coordinate, [location.lon, location.lat]) < coordinateDistanceKm(nearest, [location.lon, location.lat]) ? coordinate : nearest, selected.coordinates[0]),
        label: `Generated anchor ${index + 1}`,
        kind: 'generated',
      }))
    } else {
      const locations = request.mode === 'round-trip' ? [...explicitLocations, explicitLocations[0]] : explicitLocations
      selected = await routeAvoidingClosures(locations)
      if (mtb) {
        graphPromise ??= fetchGraphMetadata(this.baseUrl, signal)
        const graph = await graphPromise
        let exclusions: Coordinate[] = []
        for (let attempt = 0; attempt < 3; attempt++) {
          const attributes = await fetchRouteAttributes(this.baseUrl, selected.coordinates, bicycleOptions, request.locale, signal)
          if (!attributes.analysis) throw new RoutingError('MTB_UNAVAILABLE')
          const enriched = enrichWithOsmTags({ ...attributes.analysis, graphVersion: graph.graphVersion })
          const swiss = enrichSwissNetwork(enriched, selected.coordinates, true)
          const difficulty = trailDifficulty(swiss.analysis, request.preferences.mtbLevel)
          selectedAttributes = attributes
          selectedSwiss = swiss
          if (difficulty.tooHardKm <= .001 && difficulty.blockedKm <= .001) break
          if (attempt === 2) throw new RoutingError('TRAIL_DIFFICULTY')
          exclusions = [...exclusions, ...trailExclusions(selected.coordinates, swiss.analysis, request.preferences.mtbLevel)].slice(0, 45)
          selected = await routeAvoidingClosures(locations, exclusions, { ...bicycleOptions, avoid_bad_surfaces: .9 })
        }
      }
    }

    const { coordinates, distanceKm, durationSeconds } = selected
    if (closureSnapshot && closureIntersections(coordinates, closureSnapshot.closures).length) throw new RoutingError('ROUTE_CLOSED')
    validateRoutedGeometry(coordinates, distanceKm, request)
    const [elevation, attributes, graph] = await Promise.all([fetchElevation(this.baseUrl, coordinates, signal), selectedAttributes ?? fetchRouteAttributes(this.baseUrl, coordinates, bicycleOptions, request.locale, signal), graphPromise ?? fetchGraphMetadata(this.baseUrl, signal)])
    signal?.throwIfAborted()
    const createdAt = new Date().toISOString()
    const qualityWarning: string[] = []
    if (selectedQuality && selectedQuality.distanceDeviation > .10) qualityWarning.push(request.locale === 'de' ? `Wunschdistanz: ${request.targetDistanceKm} km, berechnet: ${distanceKm.toFixed(1)} km.` : `Requested distance: ${request.targetDistanceKm} km, calculated: ${distanceKm.toFixed(1)} km.`)
    if (selectedQuality && selectedQuality.repeatedShare > .075) qualityWarning.push(request.locale === 'de' ? `Etwa ${Math.round(selectedQuality.repeatedShare * 100)} % der Strecke werden erneut befahren. Prüfe die Streckenführung.` : `About ${Math.round(selectedQuality.repeatedShare * 100)}% of the route is ridden again. Review the route.`)
    const routeSectionsRaw = !selectedSwiss && attributes.analysis ? enrichWithOsmTags({ ...attributes.analysis, graphVersion: graph.graphVersion }) : undefined
    const swiss = selectedSwiss ?? (routeSectionsRaw ? enrichSwissNetwork(routeSectionsRaw, coordinates, mtb) : undefined)
    const routeSections = swiss?.analysis ?? routeSectionsRaw
    if (mtb) {
      if (!routeSections || sectionBreakdown(routeSections.sections).osmMatchedKm < routeSections.geometryLengthKm * .93) throw new RoutingError('MTB_UNAVAILABLE')
      const trail = trailDifficulty(routeSections, request.preferences.mtbLevel)
      if (trail.tooHardKm > .001 || trail.blockedKm > .001) throw new RoutingError('TRAIL_DIFFICULTY')
      qualityWarning.push(...trailWarnings(routeSections, request.locale, request.preferences.mtbLevel))
    }
    if (!closureSnapshot) qualityWarning.push(request.locale === 'de' ? 'Aktuelle amtliche Sperrungsmeldungen nicht verfügbar.' : 'Current official closure data unavailable.')
    const calibrated = calibratedElevation(elevation.profile, elevation.distances, routeSections)
    const rough = routeSections ? sectionBreakdown(routeSections.sections).roughPavedKm : 0
    if (request.profile === 'road' && rough >= .3) qualityWarning.push(request.locale === 'de' ? `${rough.toFixed(1)} km mit grobem Belag oder schlechter Oberflächenqualität erfasst.` : `${rough.toFixed(1)} km classified as rough pavement or poor surface quality.`)
    return {
      id: crypto.randomUUID(), name: createRouteName(request.locale, request.profile, request.mode, request.waypoints), createdAt, updatedAt: createdAt,
      profile: request.profile, mode: request.mode, preferences: request.preferences, geometry: { type: 'LineString', coordinates }, waypoints: [...request.waypoints, ...generatedWaypoints],
      metrics: { distanceKm: Math.round(distanceKm * 10) / 10, durationMinutes: Math.round(durationSeconds / 60), elevationGainM: calibrated.gain, elevationLossM: calibrated.loss, asphaltPercent: attributes.asphaltPercent, cyclewayPercent: attributes.cyclewayPercent, surfaceAnalyzed: attributes.analyzed, routeSections, swissNetworkUpdatedAt: swiss?.updatedAt, closureCheckedAt: closureSnapshot?.checkedAt, elevationSource: elevation.source, elevationAnalyzed: elevation.profile.length > 1, confidence: 'verified', elevationProfile: calibrated.profile, elevationDistancesKm: elevation.distances },
      warnings: [...qualityWarning, ...attributes.warnings],
      provenance: { routingEngine: `Valhalla ${graph.engineVersion}`, primaryDataSource: request.locale === 'de' ? 'OpenStreetMap / Geofabrik Schweiz' : 'OpenStreetMap / Geofabrik Switzerland', graphVersion: graph.graphVersion, dataUpdatedAt: graph.dataUpdatedAt, analyzedAt: createdAt, regionId: 'ch', confidence: attributes.analyzed && elevation.profile.length ? 'high' : 'medium' },
    }
  }
}
