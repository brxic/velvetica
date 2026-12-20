import type { PlannedRoute, PlanningRequest } from '../domain'
import type { RoutingProvider } from './provider'
import { RoutingError, type RoutingErrorCode } from './errors'
import { routingSignal } from './transport'

/** Server-to-server transport for a dedicated routing process holding the graph and geodata. */
export class RemoteRoutingProvider implements RoutingProvider {
  readonly id = 'remote' as const
  constructor(private readonly baseUrl: string, private readonly token: string) {}
  async plan(request: PlanningRequest, signal?: AbortSignal): Promise<PlannedRoute> {
    const response = await fetch(`${this.baseUrl.replace(/\/$/, '')}/api/routes/plan`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(request), signal: routingSignal(48_000, signal), redirect: 'error', cache: 'no-store',
    })
    if (!response.ok) {
      const error = await response.json().catch(() => null) as { code?: string } | null
      const code = error?.code
      if (code && ['NO_ROUTE','POINT_OFF_NETWORK','ROUTE_QUALITY_FAILED','TRAIL_DIFFICULTY','ROUTE_CLOSED','MTB_UNAVAILABLE','ROUTER_TIMEOUT','ROUTER_UNAVAILABLE','ROUTER_LIMIT','ROUTER_CONFIG','INVALID_REQUEST'].includes(code)) throw new RoutingError(code as RoutingErrorCode)
      throw new RoutingError(response.status === 504 ? 'ROUTER_TIMEOUT' : 'ROUTER_UNAVAILABLE')
    }
    return await response.json() as PlannedRoute
  }
}
