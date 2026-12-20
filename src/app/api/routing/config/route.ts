import { getRoutingProvider } from '@/lib/routing'

export const dynamic = 'force-dynamic'

export function GET() {
  try {
    const provider = getRoutingProvider().id
    return Response.json({ provider, profileRouting: provider === 'valhalla' || provider === 'remote' || provider === 'ors', mtbRouting: provider === 'preview' || provider === 'remote' || provider === 'ors' || (provider === 'valhalla' && Boolean(process.env.ROUTING_OSM_WAY_INDEX)), preview: provider === 'preview' }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return Response.json({ provider: 'unavailable', profileRouting: false, mtbRouting: false, preview: false }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}
