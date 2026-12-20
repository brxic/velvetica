export type Locale = 'de' | 'en'
export type BikeProfile = 'road' | 'gravel' | 'touring' | 'city' | 'mtb'
export type RouteMode = 'round-trip' | 'one-way'

export type Coordinate = [longitude: number, latitude: number]

export type HomePoint = {
  label: string
  coordinate: Coordinate
}

export type Waypoint = {
  id: string
  coordinate: Coordinate
  label: string
  kind: 'start' | 'end' | 'via' | 'shaping' | 'generated'
}

/** Stations refer to cumulative geometry distance, including repeated traversals. */
export type RouteSection = {
  startKm: number
  endKm: number
  wayId?: number
  edgeId?: number
  surface?: string
  /** Original OSM surface tag. Empty string means the way was found without a tag. */
  osmSurface?: string
  smoothness?: string
  trackType?: string
  mtbScale?: string
  mtbUphillScale?: string
  sacScale?: string
  trailVisibility?: string
  bicycleAccess?: string
  access?: string
  officialNetwork?: 'mtb' | 'velo'
  officialSurface?: 'paved' | 'unpaved'
  officialSingletrail?: boolean
  use?: string
  roadClass?: string
  cycleLane?: string
  bicycleNetwork?: number
  gradePercent?: number
  bridge?: boolean
  tunnel?: boolean
  dismount?: boolean
}

export type RouteSections = {
  source: 'valhalla' | 'ors'
  graphVersion: string
  matchedLengthKm: number
  geometryLengthKm: number
  sections: RouteSection[]
}

export type RouteMetrics = {
  distanceKm: number
  durationMinutes: number
  elevationGainM: number
  elevationLossM: number
  asphaltPercent: number
  cyclewayPercent: number
  surfaceAnalyzed?: boolean
  routeSections?: RouteSections
  elevationAnalyzed?: boolean
  confidence: 'preview' | 'verified'
  elevationProfile: number[]
  elevationSource?: string
  swissNetworkUpdatedAt?: string
  closureCheckedAt?: string
  /** Distance along the geometry for each elevation value; absent on legacy routes. */
  elevationDistancesKm?: number[]
}

export type RoutePreferences = {
  surface: 'mostly-paved' | 'balanced' | 'unpaved-friendly'
  climbing: 'avoid' | 'balanced' | 'challenge'
  safety: 'quiet' | 'balanced' | 'direct'
  mtbLevel?: 'easy' | 'intermediate' | 'advanced'
}

export type RouteProvenance = {
  routingEngine: string
  primaryDataSource: string
  graphVersion: string
  dataUpdatedAt: string | null
  analyzedAt: string
  regionId: string
  confidence: 'low' | 'medium' | 'high'
}

export type PlannedRoute = {
  id: string
  name: string
  description?: string
  createdAt: string
  updatedAt?: string
  profile: BikeProfile
  mode: RouteMode
  preferences?: RoutePreferences
  geometry: GeoJSON.LineString
  waypoints: Waypoint[]
  metrics: RouteMetrics
  warnings: string[]
  provenance: RouteProvenance
  favorite?: boolean
  serverVersion?: number
}

export type RouteVersion = { version: number; savedAt: string; route: PlannedRoute }

export type PlanningRequest = {
  locale: Locale
  profile: BikeProfile
  mode: RouteMode
  targetDistanceKm: number
  waypoints: Waypoint[]
  preferences: RoutePreferences
}

export const SWITZERLAND = {
  id: 'ch',
  name: 'Schweiz',
  center: [8.2275, 46.8182] as Coordinate,
  bounds: [5.8, 45.7, 10.7, 47.9] as [number, number, number, number],
  defaultZoom: 7,
  timezone: 'Europe/Zurich',
  projection: 'EPSG:2056',
  mapStyle: 'https://vectortiles.geo.admin.ch/styles/ch.swisstopo.lightbasemap.vt/style.json',
  attribution: '© Data: swisstopo · © OpenStreetMap contributors',
} as const
