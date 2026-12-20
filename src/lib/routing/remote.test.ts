import { afterEach, expect, it, vi } from 'vitest'
import { RemoteRoutingProvider } from './remote'
import type { PlanningRequest } from '../domain'
const request: PlanningRequest = { locale: 'de', profile: 'mtb', mode: 'round-trip', targetDistanceKm: 30, waypoints: [{ id:'a', kind:'start', label:'Start', coordinate:[8.5,47.4] }], preferences: { safety:'quiet', climbing:'balanced', surface:'balanced', mtbLevel:'easy' } }
afterEach(()=>vi.unstubAllGlobals())
it('authenticates the server call and preserves structured routing failures', async()=>{
  const fetchMock=vi.fn(async ()=>Response.json({code:'TRAIL_DIFFICULTY'},{status:422}))
  vi.stubGlobal('fetch',fetchMock)
  await expect(new RemoteRoutingProvider('https://router.example.test','test-token').plan(request)).rejects.toMatchObject({code:'TRAIL_DIFFICULTY'})
  expect(fetchMock).toHaveBeenCalledWith('https://router.example.test/api/routes/plan',expect.objectContaining({headers:{Authorization:'Bearer test-token','Content-Type':'application/json'},body:JSON.stringify(request),redirect:'error'}))
})
