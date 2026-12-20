import { expect, it } from 'vitest'
import { readGeoPackageLine, alignedDistance } from './swiss-network'
it('decodes a GeoPackage 3D line and rejects a crossing when matching', () => {
  const bytes = new Uint8Array(8+9+48)
  const view = new DataView(bytes.buffer)
  bytes.set([71,80,0,1])
  view.setUint32(4,2056,true)
  view.setUint8(8,1)
  view.setUint32(9,1002,true)
  view.setUint32(13,2,true)
  for (const [i,value] of [2600000,1200000,500,2600100,1200000,505].entries()) view.setFloat64(17+i*8,value,true)
  expect(readGeoPackageLine(bytes)).toEqual([[2600000,1200000],[2600100,1200000]])
  expect(alignedDistance([0,0],[100,0],[50,2],[1,0])).toBe(2)
  expect(alignedDistance([0,0],[100,0],[50,0],[0,1])).toBe(Infinity)
})
