import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Coordinate, PlanningRequest } from '../domain'
import { plannedRouteSchema } from '../route-schema'
import { cumulativeDistances } from '../route-analysis'
import { OrsRoutingProvider, orsSections } from './ors'
import { getRoutingProvider } from './index'
import { sectionBreakdown } from './section-analysis'

vi.mock('./swiss-closures', async (importOriginal) => ({ ...await importOriginal<typeof import('./swiss-closures')>(), fetchSwissClosures: vi.fn(async () => ({ closures: [], checkedAt: '2026-12-20T10:00:00.000Z' })) }))
vi.mock('./swiss-elevation', () => ({ fetchElevationProfile: vi.fn(async () => ({ profile: [], distances: [], gain: 0, loss: 0 })) }))

const points: Coordinate[] = [[7.44,46.95],[7.445,46.95],[7.45,46.95],[7.46,46.95]]
const extras = { surface: { values: [[0,1,3],[1,3,10]] }, waytype: { values: [[0,2,6],[2,3,5]] }, traildifficulty: { values: [[0,2,0],[2,3,2]] }, steepness: { values: [[0,3,1]] } }
const request: PlanningRequest = { locale: 'de', mode: 'one-way', profile: 'mtb', targetDistanceKm: 3, waypoints: [{ id: 'start', coordinate: points[0], label: 'Bern', kind: 'start' }, { id: 'end', coordinate: points[3], label: 'Ziel', kind: 'end' }], preferences: { surface: 'balanced', climbing: 'avoid', safety: 'quiet', mtbLevel: 'easy' } }
function response(coordinates = points, extra = extras) {
  const length = cumulativeDistances(coordinates).at(-1)!
  return Response.json({ type: 'FeatureCollection', features: [{ geometry: { type: 'LineString', coordinates: coordinates.map((point,i) => [...point, 500 + i*5]) }, properties: { summary: { distance: length*1000, duration: 600 }, extras: extra } }], metadata: { engine: { version: '10.2.0', graph_date: '2026-12-10T00:00:00Z', osm_date: '2026-12-01T00:00:00Z' } } })
}
beforeEach(() => vi.stubEnv('ROUTING_SWISS_DATA_DIR', ''))
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe('hosted openrouteservice', () => {
  it('combines different ranges into consecutive route sections', () => {
    const analysis = orsSections(points, extras, '2026-12-10')!
    expect(analysis.sections).toHaveLength(3)
    expect(analysis.sections[0]).toMatchObject({ surface: 'paved_smooth', use: 'cycleway' })
    expect(analysis.sections[2]).toMatchObject({ surface: 'gravel', mtbScale: '1', use: 'track' })
    expect(analysis.sections[1].startKm).toBe(analysis.sections[0].endKm)
    expect(sectionBreakdown(analysis.sections).asphaltPercent).toBe(25)
    expect(orsSections(points,{surface:{values:[[1,3,3]]}},'unknown')).toBeUndefined()
  })
  it('uses a server-only key, real mountain profile, preserves metadata and profile on save', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response()); vi.stubGlobal('fetch', fetchMock)
    const route = await new OrsRoutingProvider('test-key').plan(request)
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.heigit.org/openrouteservice/v2/directions/cycling-mountain/geojson')
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('test-key')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).options.profile_params.weightings.steepness_difficulty).toBe(0)
    expect(route.metrics.routeSections?.source).toBe('ors')
    expect(route.metrics.elevationAnalyzed).toBe(true)
    expect(route.metrics.asphaltPercent).toBe(25)
    expect(route.provenance.dataUpdatedAt).toBe('2026-12-01T00:00:00.000Z')
    expect(plannedRouteSchema.parse(route).preferences?.mtbLevel).toBe('easy')
    expect(JSON.stringify(route)).not.toContain('test-key')
  })
  it('rejects recorded MTB difficulty above the requested level', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(points,{...extras,traildifficulty:{values:[[0,3,5]]}})))
    await expect(new OrsRoutingProvider('test-key').plan(request)).rejects.toMatchObject({ code: 'TRAIL_DIFFICULTY' })
  })
  it('rejects missing MTB trail data instead of claiming it was checked', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(points,{...extras,traildifficulty:{values:[]}})))
    await expect(new OrsRoutingProvider('test-key').plan(request)).rejects.toMatchObject({ code: 'MTB_UNAVAILABLE' })
  })
  it('recovers a short mandatory dismount segment and reports it', async () => {
    const short: Coordinate[] = [points[0], [7.4402, 46.95], points[3]]
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({error:{code:2009}},{status:404})).mockResolvedValueOnce(response(short, {surface:{values:[[0,2,3]]},waytype:{values:[[0,1,8],[1,2,3]]},traildifficulty:{values:[[0,2,0]]},steepness:{values:[[0,2,1]]}}))
    vi.stubGlobal('fetch', fetchMock)
    const route = await new OrsRoutingProvider('test-key').plan(request)
    expect(route.warnings.join(' ')).toContain('Treppenabschnitte')
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).options.avoid_features).not.toContain('steps')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
  it('reports a reachable road endpoint offset rather than drawing a fictitious connection', async () => {
    const shifted: Coordinate[] = [points[0], points[1], points[2], [7.464, 46.95]]
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(shifted)))
    const route = await new OrsRoutingProvider('test-key').plan(request)
    expect(route.geometry.coordinates.at(-1)).toEqual(shifted.at(-1))
    expect(route.warnings.join(' ')).toContain('Routenziel liegt')
  })
  it('stops on quota exhaustion', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({error:'Quota exceeded'},{status:429})); vi.stubGlobal('fetch',fetchMock)
    await expect(new OrsRoutingProvider('test-key').plan({...request,mode:'round-trip',waypoints:[request.waypoints[0]]})).rejects.toMatchObject({code:'ROUTER_LIMIT'})
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  it('uses native loop planning and preserves generated anchors on returned geometry', async () => {
    const loop: Coordinate[] = [points[0],[7.46,46.95],[7.46,46.96],[7.44,46.96],points[0]]
    const total = cumulativeDistances(loop).at(-1)!
    const fetchMock = vi.fn().mockResolvedValue(response(loop,{surface:{values:[[0,4,10]]},waytype:{values:[[0,4,5]]},traildifficulty:{values:[[0,4,2]]},steepness:{values:[[0,4,1]]}})); vi.stubGlobal('fetch',fetchMock)
    const planned = await new OrsRoutingProvider('test-key').plan({...request,mode:'round-trip',targetDistanceKm:total,waypoints:[request.waypoints[0]]})
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).options.round_trip.length).toBeCloseTo(total*1000)
    expect(planned.waypoints.filter(point=>point.kind==='generated')).toHaveLength(3)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  it('keeps a fully routed out-and-back when no better loop exists', async () => {
    const loop: Coordinate[] = [points[0], points[3], points[0]]
    const total = cumulativeDistances(loop).at(-1)!
    const fetchMock = vi.fn().mockImplementation(async () => response(loop, {surface:{values:[[0,2,10]]},waytype:{values:[[0,2,5]]},traildifficulty:{values:[[0,2,2]]},steepness:{values:[[0,2,1]]}}))
    vi.stubGlobal('fetch', fetchMock)
    const planned = await new OrsRoutingProvider('test-key').plan({...request,mode:'round-trip',targetDistanceKm:total*3,waypoints:[request.waypoints[0]]})
    expect(planned.geometry.coordinates).toEqual(loop)
    expect(planned.warnings.join(' ')).toContain('Wunschdistanz')
    expect(planned.warnings.join(' ')).toContain('Hin- und Rückwege')
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(6)
  })
  it('selects the provider only when a key is configured', () => {
    vi.stubEnv('ROUTING_PROVIDER','ors'); vi.stubEnv('ORS_API_KEY','')
    expect(()=>getRoutingProvider()).toThrow('ROUTER_CONFIG')
    vi.stubEnv('ORS_API_KEY','test-key')
    expect(getRoutingProvider().id).toBe('ors')
  })
})
