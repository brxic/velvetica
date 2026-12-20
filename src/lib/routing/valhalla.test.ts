import { afterEach, describe, expect, it, vi } from 'vitest'
import { ValhallaProvider } from './valhalla'
import { sectionBreakdown, sectionWarnings } from './section-analysis'
import { cumulativeDistances } from '../route-analysis'
import { plannedRouteSchema } from '../route-schema'

afterEach(() => vi.unstubAllGlobals())

describe('Valhalla route attributes', () => {
  it.each([['road', 'road', 1], ['gravel', 'cross', .35], ['touring', 'hybrid', .85], ['city', 'city', .85], ['mtb', 'mountain', .25]] as const)('passes the %s profile to the real engine contract', async (profile, type, avoidance) => {
    let options: unknown
    vi.stubGlobal('fetch', vi.fn(async (_input: string, init?: RequestInit) => {
      options = JSON.parse(init!.body as string).costing_options.bicycle
      return Response.json({ error_code: 171 }, { status: 400 })
    }))
    await expect(new ValhallaProvider('http://valhalla.test').plan({ locale: 'de', profile, mode: 'one-way', targetDistanceKm: 10, waypoints: [{ id: 'start', kind: 'start', label: 'Start', coordinate: [7.44, 46.95] }, { id: 'end', kind: 'end', label: 'End', coordinate: [7.46, 46.95] }], preferences: { safety: 'quiet', surface: 'balanced', climbing: 'balanced' } })).rejects.toMatchObject({ code: 'NO_ROUTE' })
    expect(options).toMatchObject({ bicycle_type: type, avoid_bad_surfaces: avoidance })
  })
  it('preserves the upstream outage when every round-trip candidate fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('connection refused')))
    await expect(new ValhallaProvider('http://valhalla.test').plan({ locale: 'de', profile: 'road', mode: 'round-trip', targetDistanceKm: 60, waypoints: [{ id: 'start', kind: 'start', label: 'Start', coordinate: [7.44, 46.95] }], preferences: { safety: 'quiet', surface: 'balanced', climbing: 'balanced' } })).rejects.toThrow('connection refused')
  })
  it('rejects severely retraced automatic loops before requesting extra attributes', async () => {
    const start: [number, number] = [7.4474, 46.948]
    const far: [number, number] = [7.6, 46.948]
    const fetchMock = vi.fn(async () => Response.json({ trip: { summary: { length: 60, time: 6000 }, legs: [{ shape: { type: 'LineString', coordinates: [start, far, start, far, start, far, start] } }] } }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(new ValhallaProvider('http://valhalla.test').plan({ locale: 'de', mode: 'round-trip', profile: 'road', targetDistanceKm: 60, waypoints: [{ id: 'start', kind: 'start', label: 'Bern', coordinate: start }], preferences: { safety: 'quiet', climbing: 'balanced', surface: 'balanced' } })).rejects.toThrow('ROUTE_QUALITY_FAILED')
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(56)
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(12)
  })
  it('retains regularly spaced elevation distances and the final point', async () => {
    const coordinates = Array.from({ length: 243 }, (_, index) => [7 + index * .0001, 47] as [number, number])
    vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
      const endpoint = new URL(input).pathname
      if (endpoint === '/route') return Response.json({ trip: { summary: { length: 2, time: 600 }, legs: [{ shape: { type: 'LineString', coordinates } }] } })
      if (endpoint === '/height') {
        const shape = JSON.parse(init!.body as string).shape as unknown[]
        return Response.json({ height: shape.map((_, index) => 500 + index) })
      }
      return Response.json(endpoint === '/status' ? { version: 'test' } : { edges: [] })
    }))
    const planned = await new ValhallaProvider('http://valhalla.test').plan({ locale: 'de', mode: 'one-way', profile: 'road', targetDistanceKm: 2, waypoints: [{ id: 'start', label: 'Start', kind: 'start', coordinate: coordinates[0] }, { id: 'end', label: 'End', kind: 'end', coordinate: coordinates.at(-1)! }], preferences: { surface: 'balanced', climbing: 'balanced', safety: 'quiet' } })
    const distances = cumulativeDistances(coordinates)
    expect(planned.metrics.elevationDistancesKm).toHaveLength(planned.metrics.elevationProfile.length)
    expect(planned.metrics.elevationDistancesKm![0]).toBe(0)
    expect(planned.metrics.elevationDistancesKm![1]).toBeLessThanOrEqual(.04)
    expect(planned.metrics.elevationDistancesKm!.at(-1)).toBe(distances.at(-1))
    expect(plannedRouteSchema.safeParse(planned).success).toBe(true)
    expect(plannedRouteSchema.safeParse({ ...planned, metrics: { ...planned.metrics, elevationDistancesKm: [1, 0] } }).success).toBe(false)
  })
  it('weights surface and cycleway percentages by section length', () => {
    const sections = [
      { startKm: 0, endKm: 8, surface: 'paved_smooth', use: 'road', cycleLane: 'none' },
      { startKm: 8, endKm: 10, surface: 'gravel', use: 'cycleway', cycleLane: 'dedicated' },
    ]
    const summary = sectionBreakdown(sections)
    expect(summary.asphaltPercent).toBe(80)
    expect(summary.cyclewayPercent).toBe(20)
    expect(sectionWarnings(sections, 'de')[0]).toContain('2.0 km')
  })

  it('reports tunnel and dismount evidence without claiming objective safety', () => {
    const sections = [
      { startKm: 0, endKm: .5, surface: 'paved', use: 'road', tunnel: true },
      { startKm: .5, endKm: .6, surface: 'paved', use: 'steps', dismount: true },
    ]
    const warnings = sectionWarnings(sections, 'de')
    expect(warnings).toEqual(expect.arrayContaining([expect.stringContaining('Tunnel'), expect.stringContaining('Schiebe-')]))
    expect(warnings.join(' ')).not.toContain('sicher')
  })

  it('localizes dynamic warnings to English', () => {
    const warnings = sectionWarnings([{ startKm: 0, endKm: 1, surface: 'gravel', use: 'road' }], 'en')
    expect(warnings[0]).toBe('1.0 km of unpaved surface according to the routing graph (partly inferred).')
  })
})
