import { describe, expect, it } from 'vitest'
import type { Coordinate } from '../domain'
import { removeLegSpurs, removeRoundTripSpurs, retainExtraRanges } from './loop-cleanup'
import { orsSections } from './ors'
import { evaluateRoundTrip } from './round-trip-quality'

const a: Coordinate = [7.64,47.52], b: Coordinate = [7.66,47.52], c: Coordinate = [7.66,47.54], d: Coordinate = [7.64,47.54]
const x: Coordinate = [7.67,47.52], y: Coordinate = [7.69,47.52]
describe('automatic round trip cleanup', () => {
  it('removes a long reversed spur and retains the original road edges and their attributes', () => {
    const path = [a,b,x,y,x,b,c,d,a]
    const cleaned = removeRoundTripSpurs(path)!
    expect(cleaned.coordinates).toEqual([a,b,c,d,a])
    expect(cleaned.edges).toEqual([0,5,6,7])
    const extras = retainExtraRanges({surface:{values:[[0,1,3],[1,5,10],[5,8,3]]}, waytype:{values:[[0,8,6]]}}, cleaned.edges, path.length)
    expect(extras.surface.values).toEqual([[0,4,3]])
    const sections = orsSections(cleaned.coordinates, extras, 'test')!
    expect(sections.sections).toHaveLength(1)
    expect(sections.sections[0].endKm).toBeCloseTo(cleaned.lengthKm)
    expect(evaluateRoundTrip(cleaned.coordinates,a,cleaned.lengthKm,cleaned.lengthKm).repeatedShare).toBeLessThan(.01)
  })
  it('preserves a pure out-and-back fallback and a non-reversed loop', () => {
    expect(removeRoundTripSpurs([a,b,x,b,a])).toBeUndefined()
    expect(removeRoundTripSpurs([a,b,c,d,a])).toBeUndefined()
  })
})

it('removes a side loop that rejoins the same directed road, even without reversed edges', () => {
  const approach: Coordinate = [7.655,47.52]
  const e: Coordinate = [7.665,47.525], f: Coordinate = [7.665,47.52]
  const outer: Coordinate[] = [[7.70,47.52],[7.70,47.58],[7.64,47.58]]
  const path = [a,approach,b,f,e,approach,b,...outer,a]
  const cleaned = removeRoundTripSpurs(path)!
  expect(cleaned.coordinates).toEqual([a,approach,b,...outer,a])
  expect(cleaned.edges).toEqual([0,1,6,7,8,9])
})

it('preserves a figure-eight crossing that has no repeated directed edge', () => {
  const cross: Coordinate = [7.65,47.525]
  const path: Coordinate[] = [a,cross,[7.66,47.53],[7.66,47.52],cross,[7.64,47.53],a]
  expect(removeRoundTripSpurs(path)).toBeUndefined()
})


it('cleans individual routed legs while retaining the selected stop and intentional return path', () => {
  const path = [a,b,x,b,c,b,a]
  const cleaned = removeLegSpurs(path,[0,4,6])!
  expect(cleaned.coordinates).toEqual([a,b,c,b,a])
  expect(cleaned.edges).toEqual([0,3,4,5])
  expect(removeLegSpurs(path,[0,2,4,6])).toBeUndefined()
})
