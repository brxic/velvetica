import { expect, it } from 'vitest'
import { closedWays, closureIntersections } from './swiss-closures'
import type { Coordinate } from '../domain'
const coordinates: Coordinate[] = [[7.44,46.95],[7.45,46.95]]
const feature = { geometry: { type: 'LineString', coordinates }, properties: { id: 7, title_de: 'Test', type: 'closed_way', date_start_de: '01.12.2026', date_end_de: '31.12.2026' } }
it('matches current closed lines and excludes expired reports and detour geometry', () => {
  const closures = closedWays([feature,{...feature,properties:{...feature.properties,type:'detour'}},{...feature,properties:{...feature.properties,date_end_de:'30.11.2026'}}], '2026-12-20')
  expect(closures).toHaveLength(1)
  expect(closureIntersections(coordinates, closures)).toHaveLength(1)
  expect(closureIntersections([[7.445,46.949],[7.445,46.951]],closures)).toHaveLength(0)
})
