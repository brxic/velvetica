import { expect, it } from 'vitest'
import { calibratedElevation } from './elevation-quality'
it('filters isolated terrain noise and preserves endpoint gain', () => {
  expect(calibratedElevation([100,101,100,101,100,110,111], [0,.04,.08,.12,.16,.2,.24])).toMatchObject({ gain: 11, loss: 0 })
})
