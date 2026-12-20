import { expect, it } from 'vitest'
import { readStoredRoutes, writeStoredRoutes } from './local-route-storage'
import { rideTestRoute } from '../../test-fixtures/ride-route'

it('reads legacy saved routes and losslessly compresses route metadata', () => {
  const route = { ...rideTestRoute, metrics: { ...rideTestRoute.metrics, routeSections: { source: 'valhalla' as const, graphVersion: '42', geometryLengthKm: 1, matchedLengthKm: 1, sections: [{ startKm: 0, endKm: 1, surface: 'paved', osmSurface: 'asphalt', wayId: 42 }] } } }
  const original = JSON.stringify([route])
  localStorage.setItem('routing-test', original)
  expect(readStoredRoutes(localStorage, 'routing-test')).toEqual([route])
  expect(writeStoredRoutes(localStorage, 'routing-test', [route])).toBe(true)
  expect(localStorage.getItem('routing-test')!.length).toBeLessThan(original.length)
  expect(readStoredRoutes(localStorage, 'routing-test')).toEqual([route])
  localStorage.removeItem('routing-test')
})
