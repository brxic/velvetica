import type { PlannedRoute, PlanningRequest } from '@/lib/domain'

export interface RoutingProvider {
  readonly id: 'preview' | 'valhalla' | 'fossgis' | 'remote' | 'ors'
  plan(request: PlanningRequest, signal?: AbortSignal): Promise<PlannedRoute>
}
