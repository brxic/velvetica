import { z } from 'zod'

const coordinate = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])
const waypoint = z.object({ id: z.string().min(1).max(100), coordinate, label: z.string().max(200), kind: z.enum(['start', 'end', 'via', 'shaping', 'generated']) })

const routeSectionsSchema = z.object({
  source: z.enum(['valhalla', 'ors']), graphVersion: z.string().max(100),
  matchedLengthKm: z.number().positive().max(50_000), geometryLengthKm: z.number().positive().max(50_000),
  sections: z.array(z.object({
    startKm: z.number().nonnegative().max(50_000), endKm: z.number().positive().max(50_000),
    wayId: z.number().int().nonnegative().optional(), edgeId: z.number().int().nonnegative().optional(),
    surface: z.string().max(50).optional(), osmSurface: z.string().max(100).optional(), smoothness: z.string().max(100).optional(), trackType: z.string().max(100).optional(), use: z.string().max(50).optional(), roadClass: z.string().max(50).optional(),
    mtbScale: z.string().max(100).optional(), mtbUphillScale: z.string().max(100).optional(), sacScale: z.string().max(100).optional(), trailVisibility: z.string().max(100).optional(), bicycleAccess: z.string().max(100).optional(), access: z.string().max(100).optional(),
    officialNetwork: z.enum(['mtb', 'velo']).optional(), officialSurface: z.enum(['paved', 'unpaved']).optional(), officialSingletrail: z.boolean().optional(),
    cycleLane: z.string().max(50).optional(), bicycleNetwork: z.number().int().nonnegative().optional(),
    gradePercent: z.number().min(-100).max(100).optional(), bridge: z.boolean().optional(),
    tunnel: z.boolean().optional(), dismount: z.boolean().optional(),
  })).min(1).max(20_000),
}).superRefine((analysis, context) => {
  let end = 0
  for (const section of analysis.sections) {
    if (Math.abs(section.startKm - end) > .00001 || section.endKm <= section.startKm) {
      context.addIssue({ code: 'custom', message: 'Route sections must be consecutive, ordered and non-empty.' })
      return
    }
    end = section.endKm
  }
  if (Math.abs(end - analysis.geometryLengthKm) > .00001) context.addIssue({ code: 'custom', message: 'Sections must cover the complete geometry.' })
})

export const homePointSchema = z.object({
  label: z.string().trim().min(1).max(200),
  coordinate,
})

export const plannedRouteSchema = z.object({
  id: z.string().uuid(), name: z.string().trim().min(1).max(80), description: z.string().max(300).optional(),
  createdAt: z.string().datetime(), updatedAt: z.string().datetime().optional(), profile: z.enum(['road', 'gravel', 'touring', 'city', 'mtb']), mode: z.enum(['round-trip', 'one-way']),
  preferences: z.object({ surface: z.enum(['mostly-paved', 'balanced', 'unpaved-friendly']), climbing: z.enum(['avoid', 'balanced', 'challenge']), safety: z.enum(['quiet', 'balanced', 'direct']), mtbLevel: z.enum(['easy', 'intermediate', 'advanced']).optional() }).optional(),
  geometry: z.object({ type: z.literal('LineString'), coordinates: z.array(coordinate).min(2).max(20_000) }),
  waypoints: z.array(waypoint).max(100),
  metrics: z.object({ distanceKm: z.number().min(0).max(10_000), durationMinutes: z.number().int().min(0).max(100_000), elevationGainM: z.number().min(0).max(100_000), elevationLossM: z.number().min(0).max(100_000), asphaltPercent: z.number().min(0).max(100), cyclewayPercent: z.number().min(0).max(100), surfaceAnalyzed: z.boolean().optional(), routeSections: routeSectionsSchema.optional(), elevationAnalyzed: z.boolean().optional(), elevationSource: z.string().max(100).optional(), swissNetworkUpdatedAt: z.string().datetime().optional(), closureCheckedAt: z.string().datetime().optional(), confidence: z.enum(['preview', 'verified']), elevationProfile: z.array(z.number().min(-1_000).max(10_000)).max(20_000), elevationDistancesKm: z.array(z.number().min(0).max(50_000)).max(20_000).optional() }).superRefine((metrics, context) => {
    const distances = metrics.elevationDistancesKm
    if (distances && (distances.length !== metrics.elevationProfile.length || distances.some((distance, index) => index > 0 && distance < distances[index - 1]))) context.addIssue({ code: 'custom', path: ['elevationDistancesKm'], message: 'Elevation distances must be ordered and match the elevation values.' })
  }),
  warnings: z.array(z.string().max(500)).max(50),
  provenance: z.object({ routingEngine: z.string().max(100), primaryDataSource: z.string().max(200), graphVersion: z.string().max(100), dataUpdatedAt: z.string().datetime().nullable(), analyzedAt: z.string().datetime(), regionId: z.string().max(30), confidence: z.enum(['low', 'medium', 'high']) }),
  favorite: z.boolean().optional(), serverVersion: z.number().int().positive().optional(),
})
