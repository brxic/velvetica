import { describe, expect, it } from 'vitest'
import { accountPreferencesSchema, defaultAccountPreferences } from './account-preferences'

describe('account planning defaults', () => {
  it('rejects implausible speeds, distances and unsupported profiles', () => {
    for (const value of [{ speedKmh: 0 }, { distanceKm: 999 }, { profile: 'downhill' }, { surface: 'unknown' }]) expect(accountPreferencesSchema.safeParse(value).success).toBe(false)
    expect(accountPreferencesSchema.parse({ profile: 'mtb', mtbLevel: 'intermediate' })).toMatchObject({ profile: 'mtb', mtbLevel: 'intermediate' })
    expect(defaultAccountPreferences).toMatchObject({ profile: 'road', speedKmh: 22, distanceKm: 60 })
  })
})
