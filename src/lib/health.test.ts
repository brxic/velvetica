import { afterEach, describe, expect, it, vi } from 'vitest'

import { checkRouting, summarizeHealth, type HealthChecks } from './health'
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

const healthyChecks: HealthChecks = {
  routing: { status: 'up', latencyMs: 12 },
  database: { status: 'up', latencyMs: 4 },
  cache: { status: 'up', latencyMs: 2 },
}

describe('summarizeHealth', () => {
  it('reports healthy when every configured dependency is available', () => {
    expect(summarizeHealth(healthyChecks)).toBe('healthy')
  })

  it('accepts intentionally disabled optional dependencies', () => {
    expect(summarizeHealth({ ...healthyChecks, routing: { status: 'disabled', latencyMs: 0 } })).toBe(
      'healthy',
    )
  })

  it('reports degraded when one dependency is unavailable', () => {
    expect(summarizeHealth({ ...healthyChecks, cache: { status: 'down', latencyMs: 2_500 } })).toBe(
      'degraded',
    )
  })
  it('does not report a configured but unreachable public router as up', async () => {
    vi.stubEnv('ROUTING_PROVIDER', 'fossgis')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    expect((await checkRouting()).status).toBe('down')
  })
  it('reports unknown providers and missing Valhalla URLs as down', async () => {
    vi.stubEnv('ROUTING_PROVIDER', 'typo')
    expect((await checkRouting()).status).toBe('down')
    vi.stubEnv('ROUTING_PROVIDER', 'valhalla'); vi.stubEnv('VALHALLA_URL', '')
    expect((await checkRouting()).status).toBe('down')
  })
  it('reports a dedicated router with missing Swiss data as down even if Valhalla responds', async () => {
    vi.stubEnv('ROUTING_PROVIDER', 'valhalla')
    vi.stubEnv('VALHALLA_URL', 'http://router:8002')
    vi.stubEnv('ROUTING_SERVICE_TOKEN', 'test-token')
    vi.stubEnv('ROUTING_SWISS_DATA_DIR', '')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ version: '3.9.1', tileset_last_modified: 123 })))
    expect((await checkRouting()).status).toBe('down')
  })
})
