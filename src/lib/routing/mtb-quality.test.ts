import { describe, expect, it } from 'vitest'
import { trailDifficulty, mtbScale } from './mtb-quality'
import type { RouteSections } from '../domain'

const analysis: RouteSections = { source: 'valhalla', graphVersion: 'test', geometryLengthKm: 3, matchedLengthKm: 3, sections: [
  { startKm: 0, endKm: 1, use: 'path', mtbScale: '2', gradePercent: 4 },
  { startKm: 1, endKm: 2, use: 'track', bicycleAccess: 'no' },
  { startKm: 2, endKm: 3, use: 'path', officialSingletrail: true },
] }

describe('MTB trail quality', () => {
  it('retains unknown difficulty and respects the selected tagged difficulty limit', () => {
    expect(trailDifficulty(analysis, 'easy')).toMatchObject({ knownKm: 1, unknownTrailKm: 2, tooHardKm: 1, blockedKm: 1, singletrailKm: 1, maxScale: 2 })
    expect(trailDifficulty(analysis, 'intermediate').tooHardKm).toBe(0)
    expect(mtbScale('1+')).toBe(1.5)
    expect(mtbScale('unknown')).toBeUndefined()
  })
})
