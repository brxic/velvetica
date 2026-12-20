import { Pool } from 'pg'
import { createClient } from 'redis'
import { isOsmIndexCurrent } from './routing/osm-way-index'
import { loadSwissClosures } from './routing/swiss-closures'
import { swissNetworksReady } from './routing/swiss-network'
import { ORS_URL } from './routing/ors'

export type HealthState = 'up' | 'down' | 'disabled'

export type HealthCheck = {
  status: HealthState
  latencyMs: number
  version?: string
}

export type HealthChecks = {
  routing: HealthCheck
  database: HealthCheck
  cache: HealthCheck
}

const TIMEOUT_MS = 2_500

function elapsed(startedAt: number) {
  return Math.max(0, Math.round(performance.now() - startedAt))
}

function unavailable(startedAt: number): HealthCheck {
  return { status: 'down', latencyMs: elapsed(startedAt) }
}

export function summarizeHealth(checks: HealthChecks) {
  return Object.values(checks).some((check) => check.status === 'down') ? 'degraded' : 'healthy'
}

export async function checkRouting(): Promise<HealthCheck> {
  const startedAt = performance.now()

  if (process.env.ROUTING_PROVIDER === 'ors') {
    if (!process.env.ORS_API_KEY) return unavailable(startedAt)
    try {
      const response = await fetch(`${ORS_URL}/v2/directions/cycling-regular?start=7.5886,47.5596&end=7.592,47.562`, { headers: { Authorization: process.env.ORS_API_KEY }, next: { revalidate: 300 }, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) })
      if (!response.ok) return unavailable(startedAt)
      const body = await response.json()
      return body.features?.[0]?.geometry?.coordinates?.length > 1 ? { status: 'up', latencyMs: elapsed(startedAt), version: 'openrouteservice (HeiGIT)' } : unavailable(startedAt)
    } catch { return unavailable(startedAt) }
  }

  if (process.env.ROUTING_PROVIDER === 'remote') {
    if (!process.env.ROUTING_REMOTE_URL || !process.env.ROUTING_REMOTE_TOKEN) return unavailable(startedAt)
    try {
      const response = await fetch(`${process.env.ROUTING_REMOTE_URL.replace(/\/$/, '')}/api/health`, { headers: { Authorization: `Bearer ${process.env.ROUTING_REMOTE_TOKEN}` }, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error', cache: 'no-store' })
      const data = await response.json()
      return response.ok && data.checks?.routing?.status === 'up' ? { status: 'up', latencyMs: elapsed(startedAt), version: data.checks.routing.version ?? 'remote' } : unavailable(startedAt)
    } catch { return unavailable(startedAt) }
  }

  if (process.env.ROUTING_PROVIDER === 'fossgis') {
    try {
      const base = (process.env.FOSSGIS_URL ?? 'https://routing.openstreetmap.de/routed-bike').replace(/\/$/, '')
      const response = await fetch(`${base}/nearest/v1/driving/7.5886,47.5596?number=1`, { next: { revalidate: 60 }, signal: AbortSignal.timeout(TIMEOUT_MS) })
      if (!response.ok) return unavailable(startedAt)
      const data = await response.json() as { code?: string; waypoints?: unknown[] }
      return data.code === 'Ok' && data.waypoints?.length ? { status: 'up', latencyMs: elapsed(startedAt), version: 'FOSSGIS public OSM bike' } : unavailable(startedAt)
    } catch { return unavailable(startedAt) }
  }

  if (process.env.ROUTING_PROVIDER !== 'valhalla') {
    return !process.env.ROUTING_PROVIDER || process.env.ROUTING_PROVIDER === 'preview' ? { status: 'disabled', latencyMs: elapsed(startedAt) } : unavailable(startedAt)
  }

  if (!process.env.VALHALLA_URL) return unavailable(startedAt)

  try {
    const response = await fetch(`${process.env.VALHALLA_URL.replace(/\/$/, '')}/status`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })

    if (!response.ok) return unavailable(startedAt)
    const payload = (await response.json()) as { version?: string; tileset_last_modified?: number }
    if (process.env.ROUTING_SERVICE_TOKEN && (!loadSwissClosures() || !swissNetworksReady() || !isOsmIndexCurrent(String(payload.tileset_last_modified ?? 'unknown')))) return unavailable(startedAt)
    return { status: 'up', latencyMs: elapsed(startedAt), version: payload.version }
  } catch {
    return unavailable(startedAt)
  }
}

export async function checkDatabase(): Promise<HealthCheck> {
  const startedAt = performance.now()
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) return { status: 'disabled', latencyMs: elapsed(startedAt) }

  const pool = new Pool({ connectionString, options: '-c search_path=public,extensions', connectionTimeoutMillis: TIMEOUT_MS, max: 1 })
  try {
    const result = await pool.query<{ version: string }>('SELECT PostGIS_Version() AS version')
    return { status: 'up', latencyMs: elapsed(startedAt), version: result.rows[0]?.version }
  } catch {
    return unavailable(startedAt)
  } finally {
    await pool.end().catch(() => undefined)
  }
}

export async function checkCache(): Promise<HealthCheck> {
  const startedAt = performance.now()
  const url = process.env.REDIS_URL
  if (!url) return { status: 'disabled', latencyMs: elapsed(startedAt) }

  const client = createClient({
    url,
    socket: { connectTimeout: TIMEOUT_MS, reconnectStrategy: false },
  })
  client.on('error', () => undefined)

  try {
    await client.connect()
    const pong = await client.ping()
    return pong === 'PONG' ? { status: 'up', latencyMs: elapsed(startedAt) } : unavailable(startedAt)
  } catch {
    return unavailable(startedAt)
  } finally {
    if (client.isOpen) await client.quit().catch(() => undefined)
  }
}

export async function getHealthChecks(): Promise<HealthChecks> {
  const [routing, database, cache] = await Promise.all([checkRouting(), checkDatabase(), checkCache()])
  return { routing, database, cache }
}
