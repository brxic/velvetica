'use client'

import { ArrowLeft, Copy, Pencil, Plus, Droplets, AlertTriangle } from 'lucide-react'
import { Bike, Bookmark, Check, ChevronDown, CircleHelp, FileUp, History, Home, Languages, MapPin, Mountain, SlidersHorizontal, Moon, Navigation, Redo2, RotateCcw, Route as RouteIcon, Search, Star, Sun, Trash2, Undo2, X } from 'lucide-react'
import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { BrandLogo } from './brand-logo'
import type { BikeProfile, HomePoint, Locale, PlannedRoute, RouteMode, RoutePreferences, RouteVersion, Waypoint } from '@/lib/domain'
import { AUTH_STATE_EVENT, authenticatedFetch } from '@/lib/auth-client'
import { GpxImportError, MAX_GPX_FILE_BYTES, parseGpx } from '@/lib/gpx-import'
import { t } from '@/lib/i18n'
import { MapCanvas } from './map-canvas'
import { Onboarding } from './onboarding'
import { RouteDetails } from './route-details'
import { Button } from './ui/button'
import { useConfirmation } from './ui/confirmation'
import { PlaceSearch } from './place-search'
import { initialWaypointHistory, waypointHistoryReducer } from '@/lib/waypoint-history'
import { AccountMenu } from './account-menu'
import { defaultAccountPreferences, type AccountPreferences } from '@/lib/account-preferences'
import { PREFERENCES_EVENT } from './account-settings'
import { RouteActions } from './route-actions'
import { AppDialog } from './ui/dialog'
import { plannedRouteSchema } from '@/lib/route-schema'
import { readStoredRoutes as readLocalRoutes, writeStoredRoutes as writeLocalRoutes } from '@/lib/local-route-storage'
import { RouteThumbnail } from './route-thumbnail'
import { acknowledgeSavedDraft, routeSignature, type RouteSyncState } from '@/lib/route-draft'
import { PWA_UPDATE_CHECK } from '@/lib/pwa'
import { useRideSession } from './use-ride-session'
import { RidePanel } from './ride-panel'
import { routingErrorMessage } from '@/lib/routing/errors'
import { useWorkspaceRecovery } from './use-workspace-recovery'
import { resolveWorkspaceIdentity } from '@/lib/workspace-identity-client'
import { WaypointEditor } from './waypoint-editor'
import { usePanelBack } from './use-panel-back'
import { useVisualViewport } from './use-visual-viewport'
import { projectOnRoute } from '@/lib/supply'
import { useSupply } from './use-supply'
import { SupplyPanel } from './supply-panel'
import { PlannerPanel } from './planner-panel'
import { SupplyCategoryPicker } from './supply-category-picker'
import { MapSheetHeader, useMapSheet } from './map-sheet'

const LEGACY_STORAGE_KEY = 'velvetia.saved-routes.v1'
const STORAGE_KEY_PREFIX = 'velvetia.saved-routes.v2'
const GUIDE_KEY = 'velvetia.guide-seen.v1'
const THEME_KEY = 'velvetia.theme.v1'

const profiles: Array<{ id: BikeProfile; icon: typeof Bike }> = [
  { id: 'road', icon: Bike }, { id: 'gravel', icon: RouteIcon }, { id: 'touring', icon: Navigation }, { id: 'city', icon: MapPin }, { id: 'mtb', icon: Mountain },
]

function formatDelta(value: number) { const rounded = Math.round(value * 10) / 10; return `${rounded > 0 ? '+' : ''}${rounded}` }
function formatDuration(minutes: number) { const h = Math.floor(minutes / 60); const m = minutes % 60; return `${h}:${String(m).padStart(2, '0')} h` }
function readStoredRoutes(key: string) { try { return readLocalRoutes(localStorage, key) } catch { return [] } }
function writeStoredRoutes(key: string, routes: PlannedRoute[]) { try { return writeLocalRoutes(localStorage, key, routes) } catch { return false } }
function storedPreference(key: string) { try { return localStorage.getItem(key) } catch { return null } }
function mergeSavedRoutes(local: PlannedRoute[], remote: PlannedRoute[]) {
  const routes = new Map<string, PlannedRoute>()
  for (const route of [...local, ...remote]) {
    const current = routes.get(route.id)
    if (!current || new Date(route.updatedAt ?? route.createdAt).getTime() >= new Date(current.updatedAt ?? current.createdAt).getTime()) routes.set(route.id, route)
  }
  return [...routes.values()].sort((a, b) => new Date(b.updatedAt ?? b.createdAt).getTime() - new Date(a.updatedAt ?? a.createdAt).getTime()).slice(0, 100)
}

function ensureEditableAnchors(route: PlannedRoute) {
  if (route.mode !== 'round-trip' || route.waypoints.length !== 1 || route.geometry.coordinates.length < 4) return route
  const coordinates = route.geometry.coordinates
  const generated: Waypoint[] = [.25, .5, .75].map((ratio, index) => ({
    id: `generated-legacy-${route.id}-${index}`,
    coordinate: coordinates[Math.round((coordinates.length - 1) * ratio)] as [number, number],
    label: `Generated anchor ${index + 1}`,
    kind: 'generated',
  }))
  return { ...route, waypoints: [...route.waypoints, ...generated] }
}

export function PlannerApp() {
  useVisualViewport()
  const ride = useRideSession()
  const stopRide = ride.stop
  const [rideSetup, setRideSetup] = useState(false)
  const [locale, setLocale] = useState<Locale>('de'); const copy = t(locale)
  const localeRef = useRef(locale)
  useEffect(() => { localeRef.current = locale }, [locale])
  const { confirm: askConfirmation, confirmation } = useConfirmation(locale)
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  const [mode, setMode] = useState<RouteMode>('round-trip'); const [profile, setProfile] = useState<BikeProfile>('road')
  const [distance, setDistance] = useState(60); const [waypointHistory, dispatchWaypoints] = useReducer(waypointHistoryReducer, initialWaypointHistory)
  const waypoints = waypointHistory.present
  const [preferences, setPreferences] = useState<RoutePreferences>({ surface: 'balanced', climbing: 'balanced', safety: 'quiet' })
  const [route, setRoute] = useState<PlannedRoute | null>(null); const [savedRoutes, setSavedRoutes] = useState<PlannedRoute[]>([])
  const activeRouteRef = useRef<PlannedRoute | null>(null)
  useEffect(() => { activeRouteRef.current = route }, [route])
  const [isPlanning, setIsPlanning] = useState(false); const [notice, setNotice] = useState<string | null>(null)
  const [showGuide, setShowGuide] = useState(false); const [showSaved, setShowSaved] = useState(false); const [plannerOpen, setPlannerOpen] = useState(true)
  const [stopDraft, setStopDraft] = useState<{ source: PlannedRoute; step: 'search' | 'map' | 'preview'; candidate?: PlannedRoute; busy?: boolean; error?: string } | null>(null)
  const stopRequest = useRef<AbortController | null>(null)
  const [mapPick, setMapPick] = useState<'start' | 'end' | null>(null)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [genericRouter, setGenericRouter] = useState(false)
  const [mtbAvailable, setMtbAvailable] = useState(true)
  useEffect(() => {
    const controller = new AbortController()
    void fetch('/api/routing/config', { signal: controller.signal, cache: 'no-store' }).then(async (response) => {
      if (!response.ok) return
      const config = await response.json() as { provider: string; mtbRouting?: boolean }
      if (!controller.signal.aborted) { setGenericRouter(config.provider === 'fossgis'); setMtbAvailable(config.mtbRouting ?? config.provider !== 'fossgis') }
    }).catch(() => undefined)
    return () => controller.abort()
  }, [])
  const [compactViewport, setCompactViewport] = useState(false)
  useEffect(() => {
    const query = window.matchMedia('(max-width: 900px)')
    const update = () => { setCompactViewport(query.matches); if (!query.matches) { stopRide(); setRideSetup(false) } }
    update(); query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [stopRide])
  const [savedSearch, setSavedSearch] = useState('')
  const [savedProfile, setSavedProfile] = useState('all')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [maxSavedDistance, setMaxSavedDistance] = useState(500)
  const [saving, setSaving] = useState(false)
  const [syncConflict, setSyncConflict] = useState(false)
  const [routeSyncStates, setRouteSyncStates] = useState<Record<string, RouteSyncState>>({})
  const saveInFlightRef = useRef(false)
  const identityEpochRef = useRef(0)
  const accountDefaultsRef = useRef<AccountPreferences>(defaultAccountPreferences)
  const [speedKmh, setSpeedKmh] = useState<number | null>(null)
  const [activeProfileIndex, setActiveProfileIndex] = useState<number | null>(null)
  const routeRequestRef = useRef<AbortController | null>(null)
  const [savedSort, setSavedSort] = useState<'updated' | 'name' | 'distance'>('updated')
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [surfaceMapRouteId, setSurfaceMapRouteId] = useState<string | null>(null)
  const [routeTab, setRouteTab] = useState<'overview' | 'waypoints' | 'supply' | 'details'>('overview')
  const routeSheet = useMapSheet(compactViewport, true)
  const stop = stopDraft?.source === route && !plannerOpen && !ride.route && !showSaved ? stopDraft : null
  const editing = Boolean(route && routeTab === 'waypoints' && !plannerOpen && !stop && !ride.route && !showSaved)
  useEffect(() => {
    if (stop) return
    stopRequest.current?.abort(); stopRequest.current = null
  }, [stop])
  const supply = useSupply(route, preferences, locale)
  const supplyVisible = Boolean(!stop && !mapPick && route && routeTab === 'supply' && supply.open && !plannerOpen && !ride.route && !showSaved && !rideSetup)
  const [stopSnapshots, setStopSnapshots] = useState(new Map<string, PlannedRoute>())
  const stopKey = (value: PlannedRoute) => `${value.id}:${JSON.stringify(value.waypoints)}`
  const beforeStop = route && waypointHistory.past.length ? stopSnapshots.get(`${route.id}:${JSON.stringify(waypointHistory.past.at(-1))}`) : undefined
  const canUndoStop = Boolean(route && beforeStop && stopSnapshots.get(stopKey(route))?.geometry === route.geometry)
  function applyStop(candidate: PlannedRoute) {
    if (!route) return
    setStopSnapshots((current) => { const next = new Map(current); next.set(stopKey(route), route); next.set(stopKey(candidate), candidate); if (next.size > 40) next.delete(next.keys().next().value!); return next })
    dispatchWaypoints({ type: 'commit', waypoints: candidate.waypoints }); setRoute({ ...candidate, name: route.name, description: route.description, serverVersion: route.serverVersion, favorite: route.favorite }); supply.close(); closeStop(); if (routeTab === 'supply') supply.show()
    setActiveProfileIndex(null)
    if (routeTab === 'waypoints') setSelectedWaypointId(candidate.waypoints.find((point) => !route.waypoints.some((old) => old.id === point.id))?.id ?? null)
    setNotice(locale === 'de' ? 'Stopp eingefügt. Die Route ist noch nicht gespeichert.' : 'Stop added. The route has not been saved yet.')
  }
  const [selectedWaypointId, setSelectedWaypointId] = useState<string | null>(null)
  const [focusWarnings, setFocusWarnings] = useState(false)
  useEffect(() => { if (routeBodyRef.current) routeBodyRef.current.scrollTop = 0 }, [routeTab, supply.selected?.id, supply.quote?.value])
  const gpxInputRef = useRef<HTMLInputElement>(null)
  const routeBodyRef = useRef<HTMLDivElement>(null)
  const [persistenceState, setPersistenceState] = useState<'checking' | 'server' | 'local'>('checking')
  const [historyRouteId, setHistoryRouteId] = useState<string | null>(null)
  const [routeVersions, setRouteVersions] = useState<RouteVersion[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const historyLoadRef = useRef(0)
  const [homePoint, setHomePoint] = useState<HomePoint | null>(null)
  const [homePending, setHomePending] = useState(false)
  const [accountAuthenticated, setAccountAuthenticated] = useState(false)
  const storageKeyRef = useRef(LEGACY_STORAGE_KEY)
  const cloudLoadRef = useRef(0)
  // An in-flight edit is not a complete route. Recover the last routed anchors.
  const workspace = useMemo(() => ({ route, mode, profile, distance, preferences, waypoints: route?.waypoints ?? waypoints }), [route, mode, profile, distance, preferences, waypoints])
  const activeWorkspaceRef = useRef(workspace)
  useEffect(() => { activeWorkspaceRef.current = workspace }, [workspace])
  const recovery = useWorkspaceRecovery(workspace)

  async function recoverWorkspace(restore: boolean) {
    if (restore && (route || waypoints.length > 0) && !(await askConfirmation(locale === 'de' ? 'Den aktuellen Arbeitsbereich durch den wiederhergestellten Entwurf ersetzen?' : 'Replace the current workspace with the recovered draft?'))) return
    const draft = recovery.takeRecovery(restore)
    if (!draft) return
    cancelPlanning()
    routeSheet.expand()
    setRoute(draft.route); setMode(draft.mode); setProfile(draft.profile); setDistance(draft.distance); setPreferences(draft.preferences)
    dispatchWaypoints({ type: 'reset', waypoints: draft.waypoints })
    setPlannerOpen(!draft.route); setShowGuide(false)
    setNotice(locale === 'de' ? 'Entwurf auf diesem Gerät wiederhergestellt. Nicht automatisch in der Cloud gespeichert.' : 'Draft recovered on this device. It has not been saved to the cloud automatically.')
  }

  useEffect(() => {
    const loadCloudState = async (includeLegacy: boolean) => {
      const loadId = ++cloudLoadRef.current
      const workspaceAtLoad = activeWorkspaceRef.current
      let local = includeLegacy ? readStoredRoutes(LEGACY_STORAGE_KEY) : []
      try {
        await resolveWorkspaceIdentity().catch(() => undefined)
        if (loadId !== cloudLoadRef.current) return
        const [response, homeResponse, preferencesResponse] = await Promise.all([
          authenticatedFetch('/api/saved-routes'),
          authenticatedFetch('/api/account/home'),
          authenticatedFetch('/api/account/preferences'),
        ])
        if (!response.ok) throw new Error('LOCAL_ONLY')
        const payload = await response.json() as { routes: PlannedRoute[]; storageScope: string; authenticated: boolean }
        const remote = payload.routes
        const scopedKey = `${STORAGE_KEY_PREFIX}.${payload.storageScope}`
        const scopedLocal = readStoredRoutes(scopedKey)
        if (loadId !== cloudLoadRef.current) return
        local = mergeSavedRoutes(scopedLocal, local)
        storageKeyRef.current = scopedKey
        try { localStorage.removeItem(LEGACY_STORAGE_KEY) } catch { /* Cloud state remains usable when local storage is blocked. */ }
        const remoteById = new Map(remote.map((item) => [item.id, item]))
        const pending = local.filter((item) => {
          const serverRoute = remoteById.get(item.id)
          return /^[0-9a-f-]{36}$/i.test(item.id) && (!serverRoute || new Date(item.updatedAt ?? item.createdAt).getTime() > new Date(serverRoute.updatedAt ?? serverRoute.createdAt).getTime())
        })
        let failedSync = false
        const migrationStates = new Map<string, RouteSyncState>()
        const migrated = await Promise.all(pending.map(async (item) => {
          const saved = await authenticatedFetch(`/api/saved-routes/${item.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(item) })
          migrationStates.set(item.id, saved.ok ? 'synced' : saved.status === 409 ? 'conflict' : 'local')
          if (!saved.ok) failedSync = true
          if (saved.status === 409 && loadId === cloudLoadRef.current) { setSyncConflict(true); setNotice(localeRef.current === 'de' ? 'Diese Route wurde auf einem anderen Gerät geändert. Speichere deine Änderungen als Kopie.' : 'This route changed on another device. Save your changes as a copy.') }
          return saved.ok ? (await saved.json() as { route: PlannedRoute }).route : item
        }))
        if (loadId !== cloudLoadRef.current) return
        const merged = mergeSavedRoutes(mergeSavedRoutes(remote, migrated), readStoredRoutes(scopedKey))
        const acknowledged = new Map([...remote, ...migrated.filter((item) => migrationStates.get(item.id) === 'synced')].map((item) => [item.id, item]))
        setRouteSyncStates(Object.fromEntries(merged.map((item) => [item.id, migrationStates.get(item.id) === 'conflict' ? 'conflict' : acknowledged.has(item.id) && routeSignature(acknowledged.get(item.id)!) === routeSignature(item) ? 'synced' : 'local'])))
        setSavedRoutes(merged); writeStoredRoutes(scopedKey, merged); setPersistenceState(failedSync ? 'local' : 'server'); setAccountAuthenticated(payload.authenticated)
        if (payload.authenticated && homeResponse.ok) setHomePoint(((await homeResponse.json()) as { home: HomePoint | null }).home)
        else setHomePoint(null)
        if (payload.authenticated && preferencesResponse.ok) {
          const defaults = ((await preferencesResponse.json()) as { preferences: AccountPreferences }).preferences
          accountDefaultsRef.current = defaults
          if (!activeRouteRef.current && !activeWorkspaceRef.current.waypoints.length && activeWorkspaceRef.current === workspaceAtLoad) { setProfile(defaults.profile); setDistance(defaults.distanceKm); setPreferences({ surface: defaults.surface, climbing: defaults.climbing, safety: defaults.safety, mtbLevel: defaults.mtbLevel }) }
          setSpeedKmh(defaults.speedKmh)
        } else { accountDefaultsRef.current = defaultAccountPreferences; setSpeedKmh(null) }
      } catch {
        if (loadId !== cloudLoadRef.current) return
        if (includeLegacy) setSavedRoutes(mergeSavedRoutes(local, readStoredRoutes(storageKeyRef.current)))
        setPersistenceState('local'); setAccountAuthenticated(false); setHomePoint(null)
      }
    }

    const hydration = window.setTimeout(() => {
      const local = readStoredRoutes(LEGACY_STORAGE_KEY)
      setSavedRoutes(local); setShowGuide(!storedPreference(GUIDE_KEY)); setTheme(storedPreference(THEME_KEY) === 'dark' ? 'dark' : 'light')
      void loadCloudState(true)
    }, 0)
    const handleAuthChange = () => {
      identityEpochRef.current++
      setRouteSyncStates({})
      activeRouteRef.current = null
      historyLoadRef.current++; setHistoryRouteId(null); setRouteVersions([])
      routeRequestRef.current?.abort(); routeRequestRef.current = null; setIsPlanning(false); setRoute(null); setSavedRoutes([]); setHomePoint(null); setShowSaved(false); setAccountAuthenticated(false); setPlannerOpen(true); setRouteTab('overview'); setStopDraft(null)
      dispatchWaypoints({ type: 'reset' }); storageKeyRef.current = `${STORAGE_KEY_PREFIX}.offline`; setPersistenceState('checking')
      void loadCloudState(false)
    }
    const handlePreferences = () => { void loadCloudState(false) }
    window.addEventListener(AUTH_STATE_EVENT, handleAuthChange)
    window.addEventListener(PREFERENCES_EVENT, handlePreferences)
    window.addEventListener('online', handlePreferences)
    return () => { window.clearTimeout(hydration); window.removeEventListener(AUTH_STATE_EVENT, handleAuthChange); window.removeEventListener(PREFERENCES_EVENT, handlePreferences); window.removeEventListener('online', handlePreferences); routeRequestRef.current?.abort() }
  }, [])

  function closeStop() {
    stopRequest.current?.abort()
    stopRequest.current = null
    setStopDraft(null)
  }

  async function previewStop(place: { label: string; coordinate: [number, number] }) {
    const source = stop?.source ?? route
    if (!source || isPlanning || stopRequest.current || source.waypoints.length >= 20) return false
    const previousStep = stop?.step ?? 'search'
    const controller = new AbortController()
    stopRequest.current = controller
    setStopDraft({ source, step: 'preview', busy: true })
    try {
      const points = [...source.waypoints]
      const coordinates = source.geometry.coordinates as [number, number][]
      const position = projectOnRoute(coordinates, place.coordinate).alongKm
      const index = points.findIndex((point, i) => i > 0 && (point.kind === 'end' || projectOnRoute(coordinates, point.coordinate).alongKm > position))
      points.splice(index < 0 ? points.length : index, 0, { ...place, id: crypto.randomUUID(), kind: 'via' })
      const response = await fetch('/api/routes/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locale, profile: source.profile, mode: source.mode, targetDistanceKm: distance, waypoints: points, preferences }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(55_000)]),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload?.code ?? 'ROUTE_FAILED')
      const parsed = plannedRouteSchema.safeParse(payload)
      if (!parsed.success) throw new Error('ROUTE_QUALITY_FAILED')
      const candidate = parsed.data
      if (stopRequest.current !== controller || controller.signal.aborted) return false
      setStopDraft({ source, step: 'preview', candidate: { ...candidate, id: source.id, createdAt: source.createdAt, updatedAt: source.updatedAt } })
      return true
    } catch (error) {
      if (stopRequest.current !== controller || controller.signal.aborted) return false
      const code = error instanceof TypeError ? 'ROUTER_UNAVAILABLE' : error instanceof Error ? error.name === 'TimeoutError' ? 'ROUTER_TIMEOUT' : error.message : 'ROUTE_FAILED'
      setStopDraft({ source, step: previousStep, error: routingErrorMessage(code, locale) })
      return false
    } finally {
      if (stopRequest.current === controller) stopRequest.current = null
    }
  }

  function handleMapClick(longitude: number, latitude: number) {
    if (stop?.step === 'map') {
      void previewStop({ label: locale === 'de' ? 'Zwischenstopp' : 'Waypoint', coordinate: [longitude, latitude] })
      return
    }
    if (mapPick) {
      const kind = mapPick
      void selectPlace(kind, { label: kind === 'start' ? copy.start : copy.destination, coordinate: [longitude, latitude] }).then((accepted) => {
        if (accepted) { setMapPick(null); setPlannerOpen(true) }
      })
      return
    }
    if (route && !editing) return
    if (waypoints.length >= 20) return
    setNotice(null)
    let next: Waypoint[]
    if (!waypoints.some((point) => point.kind === 'start')) next = [{ id: crypto.randomUUID(), coordinate: [longitude, latitude], label: copy.start, kind: 'start' }]
    else if (mode === 'one-way' && !waypoints.some((point) => point.kind === 'end')) next = [...waypoints, { id: crypto.randomUUID(), coordinate: [longitude, latitude], label: copy.destination, kind: 'end' }]
    else next = [...waypoints, { id: crypto.randomUUID(), coordinate: [longitude, latitude], label: `Via ${waypoints.length}`, kind: 'via' }]
    dispatchWaypoints({ type: 'commit', waypoints: next })
    if (route) void requestRoute(next, true)
    else setRoute(null)
  }

  async function requestRoute(points: Waypoint[], preserveExisting = false) {
    const valid = points.some((point) => point.kind === 'start') && (mode === 'round-trip' || points.some((point) => point.kind === 'end'))
    if (!valid) { setNotice(points.some((point) => point.kind === 'start') ? (locale === 'de' ? 'Wähle einen Zielpunkt.' : 'Choose a destination.') : copy.noStart); if (preserveExisting && activeRouteRef.current) dispatchWaypoints({ type: 'rollback', waypoints: activeRouteRef.current.waypoints }); return false }
    routeRequestRef.current?.abort()
    const controller = new AbortController(); routeRequestRef.current = controller
    const previous = activeRouteRef.current
    setIsPlanning(true); setNotice(null)
    try {
      const response = await fetch('/api/routes/plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ locale, profile, mode, targetDistanceKm: distance, waypoints: points, preferences }), signal: AbortSignal.any([controller.signal, AbortSignal.timeout(55_000)]) })
      const payload: unknown = await response.json().catch(() => null)
      if (!response.ok) throw new Error(payload && typeof payload === 'object' && 'code' in payload && typeof payload.code === 'string' ? payload.code : 'ROUTE_FAILED')
      const parsed = plannedRouteSchema.safeParse(payload)
      if (!parsed.success) throw new Error('ROUTE_QUALITY_FAILED')
      const planned = parsed.data
      if (routeRequestRef.current !== controller) return
      routeSheet.expand()
      if (!preserveExisting) setRouteTab('overview')
      setRoute((current) => preserveExisting && current ? { ...planned, id: current.id, name: current.name, description: current.description, createdAt: current.createdAt, updatedAt: current.updatedAt, favorite: current.favorite, serverVersion: current.serverVersion } : planned)
      dispatchWaypoints({ type: preserveExisting ? 'replace' : 'reset', waypoints: planned.waypoints })
      setActiveProfileIndex(null); setPlannerOpen(false)
      return true
    } catch (error) {
      if (routeRequestRef.current !== controller || controller.signal.aborted) return
      const code = error instanceof DOMException && error.name === 'TimeoutError' ? 'ROUTER_TIMEOUT' : error instanceof TypeError ? 'ROUTER_UNAVAILABLE' : error instanceof Error ? error.message : 'ROUTE_FAILED'
      setNotice(routingErrorMessage(code, locale))
      if (previous) {
        // Keep map, markers, export and recovery on the same last complete route.
        dispatchWaypoints({ type: 'rollback', waypoints: previous.waypoints })
        setPlannerOpen(false)
      }
      return false
    }
    finally { if (routeRequestRef.current === controller) { routeRequestRef.current = null; setIsPlanning(false) } }
  }

  async function planRoute() { if (await confirmDiscard()) await requestRoute(waypoints, false) }

  function selectRouteTab(tab: typeof routeTab) {
    if (!route || isPlanning) return
    closeStop(); setMapPick(null); setPlannerOpen(false); setFocusWarnings(false)
    setNotice(null); setRouteTab(tab); routeSheet.expand()
    if (tab === 'supply' && (routeTab !== 'supply' || !supply.open)) supply.show()
    else if (tab === 'supply') return
    else supply.close()
    if (tab !== 'waypoints') setSelectedWaypointId(null)
  }
  function startEditing() { selectRouteTab('waypoints') }
  function openWaypointEditor(id: string | null = null) { selectRouteTab('waypoints'); setSelectedWaypointId(id) }
  function openSupplyFor(id: string) { if (!route || isPlanning || stop) return; selectRouteTab('supply'); supply.select(id) }
  function beginStop(step: 'search' | 'map' = 'search') {
    if (!route || isPlanning || route.waypoints.length >= 20) return
    supply.close(); setNotice(null); setPlannerOpen(false); setStopDraft({ source: route, step })
  }
  function pickPlace(kind: 'start' | 'end') {
    setMapPick(kind); setPlannerOpen(false)
    window.requestAnimationFrame(() => document.querySelector<HTMLCanvasElement>('.maplibregl-canvas')?.focus())
  }
  function openPlanning() { closeStop(); supply.close(); cancelPlanning(); setMapPick(null); setShowSaved(false); setPlannerOpen(true) }
  function openLibrary() { closeStop(); setShowSaved(true) }
  async function changeEditorPoint(id: string, place: { label: string; coordinate: [number, number] }) {
    const next = waypoints.map((point) => point.id === id ? { ...point, ...place } : point)
    dispatchWaypoints({ type: 'commit', waypoints: next })
    return Boolean(await requestRoute(next, true))
  }
  async function addEditorPoint(place: { label: string; coordinate: [number, number] }) {
    return previewStop(place)
  }
  function reorderEditorPoint(id: string, direction: -1 | 1) {
    const editable = waypoints.filter((point) => point.kind === 'via' || point.kind === 'shaping')
    const neighbor = editable[editable.findIndex((point) => point.id === id) + direction]
    if (!neighbor) return
    const next = [...waypoints], from = next.findIndex((point) => point.id === id), to = next.findIndex((point) => point.id === neighbor.id)
    ;[next[from], next[to]] = [next[to], next[from]]
    dispatchWaypoints({ type: 'commit', waypoints: next }); void requestRoute(next, true)
  }
  function openWarnings() { selectRouteTab('details'); setFocusWarnings(true) }

  function handleWaypointMove(id: string, longitude: number, latitude: number) {
    const next = waypoints.map((point) => point.id === id ? { ...point, coordinate: [longitude, latitude] as [number, number] } : point)
    dispatchWaypoints({ type: 'commit', waypoints: next })
    if (route) void requestRoute(next, true)
  }

  function handleRouteShape(longitude: number, latitude: number, insertionIndex: number) {
    if (!route || waypoints.length >= 20) return
    const shapingCount = waypoints.filter((point) => point.kind === 'shaping').length + 1
    const point: Waypoint = { id: crypto.randomUUID(), coordinate: [longitude, latitude], label: `${locale === 'de' ? 'Anpassung' : 'Adjustment'} ${shapingCount}`, kind: 'shaping' }
    const next = [...waypoints]; next.splice(insertionIndex, 0, point)
    dispatchWaypoints({ type: 'commit', waypoints: next }); void requestRoute(next, true)
  }

  function persistSaved(next: PlannedRoute[]) { setSavedRoutes(next); return writeStoredRoutes(storageKeyRef.current, next) }

  function setRouteSync(id: string, state: RouteSyncState) { setRouteSyncStates((current) => ({ ...current, [id]: state })) }

  async function syncSavedRoute(saved: PlannedRoute) {
    const identityEpoch = identityEpochRef.current
    setRouteSync(saved.id, 'syncing')
    try {
      const response = await authenticatedFetch(`/api/saved-routes/${saved.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(saved) })
      if (identityEpoch !== identityEpochRef.current) return null
      if (response.status === 409) { setRouteSync(saved.id, 'conflict'); setSyncConflict(true); setNotice(locale === 'de' ? 'Diese Route wurde auf einem anderen Gerät geändert. Speichere deine Änderungen als Kopie oder lade die aktuelle Version neu.' : 'This route changed on another device. Save your changes as a copy or reload the current version.'); return null }
      if (!response.ok) throw new Error('LOCAL_ONLY')
      const payload = await response.json() as { route: PlannedRoute; authenticated: boolean; storageScope: string }
      if (identityEpoch !== identityEpochRef.current) return null
      setPersistenceState('server')
      setAccountAuthenticated(payload.authenticated)
      storageKeyRef.current = `${STORAGE_KEY_PREFIX}.${payload.storageScope}`
      setRouteSync(saved.id, 'synced')
      return payload.route
    } catch { if (identityEpoch === identityEpochRef.current) { setPersistenceState('local'); setRouteSync(saved.id, 'local') } return null }
  }

  async function saveRoute(asCopy = false) {
    if (!route || saveInFlightRef.current) return
    const name = route.name.trim()
    if (!name) { setNotice(locale === 'de' ? 'Bitte gib der Route einen Namen.' : 'Please give the route a name.'); document.querySelector<HTMLInputElement>('.route-name-input')?.focus(); return }
    setSaving(true); setSyncConflict(false); setNotice(null)
    saveInFlightRef.current = true
    const identityEpoch = identityEpochRef.current
    const timestamp = new Date().toISOString()
    const saved: PlannedRoute = asCopy
      ? { ...route, id: crypto.randomUUID(), name: `${name.slice(0, 73)} ${locale === 'de' ? 'Kopie' : 'copy'}`, createdAt: timestamp, updatedAt: timestamp, favorite: false, serverVersion: undefined }
      : { ...route, name, updatedAt: timestamp }
    const next = [saved, ...savedRoutes.filter((item) => item.id !== saved.id)].slice(0, 50)
    const locallySecured = persistSaved(next); setRoute(saved)
    const serverSaved = await syncSavedRoute(saved)
    if (identityEpoch !== identityEpochRef.current) { saveInFlightRef.current = false; setSaving(false); return }
    if (serverSaved) {
      setSavedRoutes((items) => { const synced = [serverSaved, ...items.filter((item) => item.id !== serverSaved.id)]; writeStoredRoutes(storageKeyRef.current, synced); return synced })
      setRoute((current) => acknowledgeSavedDraft(current, saved, serverSaved))
    }
    if (serverSaved) setNotice(asCopy ? (locale === 'de' ? 'Als neue Route gespeichert.' : 'Saved as a new route.') : (locale === 'de' ? `Route gespeichert · Version ${serverSaved.serverVersion}` : `Route saved · version ${serverSaved.serverVersion}`))
    else if (!locallySecured) { setRouteSync(saved.id, 'error'); setNotice(locale === 'de' ? 'Speichern fehlgeschlagen: Weder lokaler Speicher noch Cloud sind verfügbar. Lass diese Route geöffnet und exportiere sie als GPX.' : 'Save failed: neither local storage nor cloud is available. Keep this route open and export it as GPX.') }
    else setNotice((current) => current ?? (!navigator.onLine ? (locale === 'de' ? 'Lokal gespeichert · Cloud-Abgleich ausstehend.' : 'Saved locally · cloud sync pending.') : (locale === 'de' ? 'Nur auf diesem Gerät gespeichert. Cloud-Synchronisierung ausstehend. Erneut speichern, sobald du online bist.' : 'Saved only on this device. Cloud sync pending. Save again when online.')))
    saveInFlightRef.current = false
    setSaving(false)
  }

  async function toggleFavorite(saved: PlannedRoute) {
    const updated = { ...saved, favorite: !saved.favorite, updatedAt: new Date().toISOString() }
    persistSaved(savedRoutes.map((item) => item.id === saved.id ? updated : item))
    const server = await syncSavedRoute(updated)
    if (server) { setSavedRoutes((items) => { const next = items.map((item) => item.id === saved.id ? server : item); writeStoredRoutes(storageKeyRef.current, next); return next }); setRoute((current) => current?.id === server.id ? { ...current, favorite: server.favorite, serverVersion: server.serverVersion } : current) }
  }

  async function duplicateRoute(saved: PlannedRoute) {
    const timestamp = new Date().toISOString(); const duplicate = { ...saved, id: crypto.randomUUID(), name: `${saved.name.slice(0, 73)} ${locale === 'de' ? 'Kopie' : 'copy'}`, createdAt: timestamp, updatedAt: timestamp, favorite: false, serverVersion: undefined }
    persistSaved([duplicate, ...savedRoutes].slice(0, 100))
    const server = await syncSavedRoute(duplicate)
    if (server) { setSavedRoutes((items) => { const next = items.map((item) => item.id === server.id ? server : item); writeStoredRoutes(storageKeyRef.current, next); return next }) }
  }

  async function deleteRoute(id: string) {
    const identityEpoch = cloudLoadRef.current
    try {
      const response = await authenticatedFetch(`/api/saved-routes/${id}`, { method: 'DELETE' })
      if (identityEpoch !== cloudLoadRef.current) return
      if (!response.ok && response.status !== 404) throw new Error('DELETE_FAILED')
      persistSaved(savedRoutes.filter((item) => item.id !== id)); setPendingDelete(null); setHistoryRouteId(null)
      if (route?.id === id) { setRoute(null); setRouteTab('overview'); setPlannerOpen(true) }
    } catch { setNotice(locale === 'de' ? 'Löschen fehlgeschlagen. Die Route bleibt erhalten. Bitte erneut versuchen.' : 'Delete failed. Your route is still here. Please try again.') }
  }

  async function showVersions(id: string) {
    if (historyRouteId === id) { setHistoryRouteId(null); return }
    const loadId = ++historyLoadRef.current
    setHistoryRouteId(id); setHistoryLoading(true); setRouteVersions([])
    try {
      const response = await authenticatedFetch(`/api/saved-routes/${id}/versions`)
      if (!response.ok) throw new Error('NO_HISTORY')
      const versions = (await response.json() as { versions: RouteVersion[] }).versions
      if (loadId === historyLoadRef.current) setRouteVersions(versions)
    } catch { setNotice(locale === 'de' ? 'Versionsverlauf ist nur mit verbundener Datenbank verfügbar.' : 'Version history requires a connected database.') }
    finally { if (loadId === historyLoadRef.current) setHistoryLoading(false) }
  }

  async function restoreVersion(version: RouteVersion) {
    if (saveInFlightRef.current || !(await confirmDiscard())) return
    setSaving(true)
    saveInFlightRef.current = true
    const identityEpoch = identityEpochRef.current
    const latest = savedRoutes.find((item) => item.id === version.route.id)
    const restored = { ...version.route, serverVersion: latest?.serverVersion, updatedAt: new Date().toISOString() }
    const next = [restored, ...savedRoutes.filter((item) => item.id !== restored.id)]
    cancelPlanning()
    const locallySecured = persistSaved(next)
    routeSheet.expand()
    setRoute(restored); dispatchWaypoints({ type: 'reset', waypoints: restored.waypoints }); setMode(restored.mode); setProfile(restored.profile); setShowSaved(false); setPlannerOpen(false)
    const serverSaved = await syncSavedRoute(restored)
    if (identityEpoch !== identityEpochRef.current) { saveInFlightRef.current = false; setSaving(false); return }
    if (serverSaved) {
      setSavedRoutes((items) => { const synced = [serverSaved, ...items.filter((item) => item.id !== serverSaved.id)]; writeStoredRoutes(storageKeyRef.current, synced); return synced })
      setRoute((current) => acknowledgeSavedDraft(current, restored, serverSaved))
    }
    if (serverSaved) setNotice(locale === 'de' ? `Version ${version.version} als neue Version wiederhergestellt.` : `Version ${version.version} restored as a new version.`)
    else if (!locallySecured) { setRouteSync(restored.id, 'error'); setNotice(locale === 'de' ? 'Wiederherstellung ist nicht gesichert. Bitte als GPX exportieren oder erneut speichern.' : 'Restored draft is not secured. Export GPX or save again.') }
    else setNotice((current) => current ?? (locale === 'de' ? 'Version lokal wiederhergestellt. Cloud-Synchronisierung ausstehend.' : 'Version restored locally. Cloud sync pending.'))
    saveInFlightRef.current = false
    setSaving(false)
  }

  function cancelPlanning() { closeStop(); supply.close(); if (routeRequestRef.current && activeRouteRef.current) dispatchWaypoints({ type: 'rollback', waypoints: activeRouteRef.current.waypoints }); routeRequestRef.current?.abort(); routeRequestRef.current = null; setIsPlanning(false); setActiveProfileIndex(null); setRouteTab('overview'); setSelectedWaypointId(null) }
  async function reset() { if (!(await confirmDiscard())) return; cancelPlanning(); setMapPick(null); setRoute(null); supply.close(); closeStop(); dispatchWaypoints({ type: 'reset' }); setNotice(null); setSyncConflict(false); setShowSaved(false); setPlannerOpen(true); const defaults = accountDefaultsRef.current; setProfile(defaults.profile); setDistance(defaults.distanceKm); setPreferences({ surface: defaults.surface, climbing: defaults.climbing, safety: defaults.safety, mtbLevel: defaults.mtbLevel }) }
  async function changeMode(nextMode: RouteMode) { if (nextMode === mode || !(await confirmDiscard())) return; cancelPlanning(); setMode(nextMode); setRoute(null); dispatchWaypoints({ type: 'commit', waypoints: waypoints.filter((point) => point.kind === 'start') }) }
  function closeGuide() { setShowGuide(false); try { localStorage.setItem(GUIDE_KEY, 'true') } catch { /* The guide can still be dismissed in this session. */ } }

  const visibleWaypoints = useMemo(() => waypoints.filter((point) => point.kind !== 'generated'), [waypoints])
  const extraWaypoints = visibleWaypoints.filter((point) => point.kind !== 'start' && point.kind !== 'end')
  const startPoint = waypoints.find((point) => point.kind === 'start')
  const endPoint = waypoints.find((point) => point.kind === 'end')
  async function selectPlace(kind: 'start' | 'end', place: { label: string; coordinate: [number, number] }) {
    if (!(await confirmDiscard())) return false
    cancelPlanning()
    setRoute(null); setNotice(null)
    const next = waypoints.filter((point) => point.kind !== kind)
    dispatchWaypoints({ type: 'commit', waypoints: [...next, { id: crypto.randomUUID(), coordinate: place.coordinate, label: place.label, kind }] })
    return true
  }
  async function saveCurrentStartAsHome() {
    if (!startPoint || !accountAuthenticated) return
    setHomePending(true); setNotice(null)
    try {
      const nextHome = { label: startPoint.label, coordinate: startPoint.coordinate }
      const response = await authenticatedFetch('/api/account/home', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(nextHome) })
      if (!response.ok) throw new Error('HOME_SAVE_FAILED')
      setHomePoint(((await response.json()) as { home: HomePoint }).home)
      setNotice(locale === 'de' ? 'Zuhause wurde für dein Konto gespeichert.' : 'Home was saved to your account.')
    } catch {
      setNotice(locale === 'de' ? 'Zuhause konnte nicht gespeichert werden.' : 'Home could not be saved.')
    } finally {
      setHomePending(false)
    }
  }
  async function useHomeAsStart() {
    if (!homePoint) return
    if (!(await selectPlace('start', homePoint))) return
    setNotice(locale === 'de' ? 'Zuhause als Startpunkt gesetzt.' : 'Home set as your start point.')
  }
  async function clearPlace(kind: 'start' | 'end') { if (!(await confirmDiscard())) return false; cancelPlanning(); setRoute(null); dispatchWaypoints({ type: 'commit', waypoints: waypoints.filter((point) => point.kind !== kind) }); return true }
  function removeWaypoint(id: string) { const next = waypoints.filter((point) => point.id !== id); dispatchWaypoints({ type: 'commit', waypoints: next }); if (route) void requestRoute(next, true); else setRoute(null) }
  function restoreStopSnapshot(next: Waypoint[]) { const snapshot = route && stopSnapshots.get(`${route.id}:${JSON.stringify(next)}`); if (!snapshot || !route) return false; setRoute({ ...snapshot, name: route.name, description: route.description, favorite: route.favorite, serverVersion: route.serverVersion, updatedAt: route.updatedAt }); return true }
  function undoWaypoints() { const next = waypointHistory.past.at(-1); if (!next) return; dispatchWaypoints({ type: 'undo' }); if (route) { if (!restoreStopSnapshot(next)) void requestRoute(next, true) } else setRoute(null) }
  function redoWaypoints() { const next = waypointHistory.future[0]; if (!next) return; dispatchWaypoints({ type: 'redo' }); if (route) { if (!restoreStopSnapshot(next)) void requestRoute(next, true) } else setRoute(null) }

  const visibleSavedRoutes = savedRoutes
    .filter((saved) => saved.name.toLocaleLowerCase(locale).includes(savedSearch.trim().toLocaleLowerCase(locale)))
    .filter((saved) => (savedProfile === 'all' || saved.profile === savedProfile) && (!favoritesOnly || saved.favorite) && saved.metrics.distanceKm <= maxSavedDistance)
    .sort((a, b) => Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)) || (savedSort === 'name' ? a.name.localeCompare(b.name, locale) : savedSort === 'distance' ? b.metrics.distanceKm - a.metrics.distanceKm : new Date(b.updatedAt ?? b.createdAt).getTime() - new Date(a.updatedAt ?? a.createdAt).getTime()))

  const persistedRoute = route ? savedRoutes.find((saved) => saved.id === route.id) : undefined
  const currentSyncState = route ? routeSyncStates[route.id] ?? 'local' : 'local'
  const hasUnsavedChanges = Boolean(route && (currentSyncState === 'error' || !persistedRoute || routeSignature(route) !== routeSignature(persistedRoute)))
  useEffect(() => {
    const protectUpdate = (event: Event) => {
      if (hasUnsavedChanges || saving || isPlanning || homePending || (!route && waypoints.length > 0)) event.preventDefault()
    }
    window.addEventListener(PWA_UPDATE_CHECK, protectUpdate)
    return () => window.removeEventListener(PWA_UPDATE_CHECK, protectUpdate)
  }, [hasUnsavedChanges, saving, isPlanning, homePending, route, waypoints.length])
  const saveStatus = currentSyncState === 'error' ? (locale === 'de' ? 'Nicht gesichert' : 'Not saved') : currentSyncState === 'conflict' ? (locale === 'de' ? 'Konflikt · lokal' : 'Conflict · local') : currentSyncState === 'syncing' ? (locale === 'de' ? 'Synchronisiert …' : 'Syncing …') : hasUnsavedChanges ? (locale === 'de' ? 'Ungespeichert' : 'Unsaved') : currentSyncState === 'synced' ? (locale === 'de' ? 'Cloud synchronisiert' : 'Cloud synced') : (locale === 'de' ? 'Lokal · Cloud ausstehend' : 'Local · cloud pending')
  async function confirmDiscard() {
    return !(hasUnsavedChanges || saving) || askConfirmation(locale === 'de' ? 'Ungesicherte Änderungen oder ein laufender Speichervorgang sind vorhanden. Diesen Entwurf wirklich verlassen?' : 'There are unsaved changes or a save in progress. Really leave this draft?')
  }
  useEffect(() => {
    if (!hasUnsavedChanges && !saving) return
    const protectDraft = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', protectDraft)
    return () => window.removeEventListener('beforeunload', protectDraft)
  }, [hasUnsavedChanges, saving])
  const isGpxImport = route?.provenance.routingEngine.startsWith('GPX')

  function toggleTheme() { const next = theme === 'light' ? 'dark' : 'light'; setTheme(next); try { localStorage.setItem(THEME_KEY, next) } catch { /* Theme remains usable without persistence. */ } }
  async function importGpx(file: File) {
    const de = locale === 'de'
    try {
      if (file.size > MAX_GPX_FILE_BYTES) throw new Error('file-too-large')
      const imported = parseGpx(await file.text(), file.name, locale, profile)
      if (!(await confirmDiscard())) return
      cancelPlanning()
      routeSheet.expand()
      setMapPick(null)
      setRoute(imported); dispatchWaypoints({ type: 'reset', waypoints: imported.waypoints }); setMode(imported.mode)
      setDistance(Math.max(5, Math.min(250, Math.round(imported.metrics.distanceKm / 5) * 5)))
      setActiveProfileIndex(null); setPlannerOpen(false)
      setNotice(de ? `„${imported.name}“ importiert.` : `Imported “${imported.name}”.`)
    } catch (error) {
      const code = error instanceof GpxImportError ? error.code : error instanceof Error ? error.message : 'invalid-xml'
      const messages: Record<string, [string, string]> = {
        'file-too-large': ['Die GPX-Datei ist grösser als 5 MB.', 'The GPX file is larger than 5 MB.'],
        'unsafe-xml': ['Die Datei enthält aus Sicherheitsgründen nicht erlaubte XML-Deklarationen.', 'The file contains XML declarations that are not permitted for security reasons.'],
        'too-many-points': ['Die Datei enthält mehr als 20’000 Punkte.', 'The file contains more than 20,000 points.'],
        'too-many-segments': ['Die Datei enthält mehr als 50 Track-Segmente.', 'The file contains more than 50 track segments.'],
        'not-enough-points': ['Die Datei enthält keine verwendbare Route.', 'The file does not contain a usable route.'],
        'invalid-xml': ['Die GPX-Datei ist ungültig oder beschädigt.', 'The GPX file is invalid or damaged.'],
      }
      setNotice((messages[code] ?? messages['invalid-xml'])[de ? 0 : 1])
    } finally {
      if (gpxInputRef.current) gpxInputRef.current.value = ''
    }
  }
  async function openSavedRoute(saved: PlannedRoute) {
    if (route?.id === saved.id && saving && !hasUnsavedChanges) { setShowSaved(false); setPlannerOpen(false); return }
    if (!(await confirmDiscard())) return
    cancelPlanning()
    routeSheet.expand()
    const editable = ensureEditableAnchors(saved)
    setMapPick(null)
    setRoute(editable); dispatchWaypoints({ type: 'reset', waypoints: editable.waypoints }); setMode(editable.mode); setProfile(editable.profile); if (editable.preferences) setPreferences(editable.preferences); setShowSaved(false); setPlannerOpen(false)
  }

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.lang = locale === 'de' ? 'de-CH' : 'en'
  }, [theme, locale])

  const backPanel = stop ? 'stop' : mapPick ? 'map-pick' : rideSetup ? 'ride-setup' : ride.route ? 'ride' : showSaved ? 'library' : showGuide ? 'guide' : route && !plannerOpen && routeTab !== 'overview' ? routeTab : compactViewport && plannerOpen && (route || waypoints.length) ? 'planning' : route && compactViewport && !routeSheet.collapsed ? 'route' : null
  usePanelBack(backPanel, () => {
    if (stop) closeStop()
    else if (mapPick) { setMapPick(null); setPlannerOpen(true) }
    else if (rideSetup) setRideSetup(false)
    else if (ride.route) ride.stop()
    else if (showSaved) { setShowSaved(false); if (routeTab === 'supply' && route && !supply.open) supply.show() }
    else if (showGuide) closeGuide()
    else if (route && !plannerOpen && routeTab !== 'overview') { if (isPlanning) cancelPlanning(); else selectRouteTab('overview') }
    else if (plannerOpen) setPlannerOpen(false)
    else if (route && compactViewport) routeSheet.collapse()
  })

  const routeDescription = route && <textarea className="route-description-input" value={route.description ?? ''} maxLength={300} rows={1} placeholder={locale === 'de' ? 'Beschreibung hinzufügen …' : 'Add a description …'} aria-label={locale === 'de' ? 'Routenbeschreibung' : 'Route description'} onChange={(event) => setRoute({ ...route, description: event.target.value })} />

  const de = locale === 'de'
  const routeTabs = [ ['overview', de ? 'Übersicht' : 'Overview'], ['waypoints', de ? 'Wegpunkte' : 'Waypoints'], ['supply', de ? 'Versorgung' : 'Supplies'], ['details', de ? 'Details' : 'Details'] ] as const
  const previewSupply = supplyVisible ? supply.quote?.value : undefined
  const supplyDetail = Boolean(supplyVisible && supply.selected)
  const selectedSupplySegment = useMemo(() => {
    if (!supplyDetail || !supply.selected || !route) return undefined
    const coordinates = route.geometry.coordinates as [number, number][]
    const { segment } = projectOnRoute(coordinates, supply.selected.coordinate)
    return [coordinates[segment - 1], supply.selected.coordinate, coordinates[segment]]
  }, [supplyDetail, supply.selected, route])
  const displayRoute = previewSupply?.route ?? route
  const navigationVisible = !ride.route && !stop && !mapPick
  const routeFooter = route && <RouteActions key={route.id} route={route} locale={locale} saving={saving} saved={Boolean(persistedRoute)} canShare={Boolean(persistedRoute?.serverVersion && accountAuthenticated)} compact={compactViewport} onSave={saveRoute} onReset={reset} onSettings={openPlanning} onRide={compactViewport ? () => { supply.close(); setRouteTab('overview'); setRideSetup(true) } : undefined} disabled={isPlanning} />

  return <main id="planner" className={`app-shell workspace-v1 theme-${theme} ${ride.route ? 'is-riding' : ''} ${editing ? 'is-editing' : ''} ${plannerOpen ? 'has-planner' : ''} ${navigationVisible ? 'has-workspace-nav' : ''}`}>
    <a href="#planner-controls" className="skip-link">{de ? 'Zur Routenplanung' : 'Skip to route planning'}</a>
    <MapCanvas theme={theme} colorBySurface={Boolean(route && routeTab === 'details' && surfaceMapRouteId === route.id)} activeRoute={ride.route ?? stop?.candidate ?? previewSupply?.route ?? route} previewSegment={previewSupply?.segment ?? selectedSupplySegment} comparisonRoute={stop?.candidate || previewSupply ? route : null} savedRoutes={savedRoutes} waypoints={ride.route?.waypoints ?? stop?.candidate?.waypoints ?? previewSupply?.route.waypoints ?? waypoints} onMapClick={handleMapClick} onWaypointMove={handleWaypointMove} onRouteShape={handleRouteShape} activeProfileIndex={previewSupply ? null : activeProfileIndex} onActiveProfileIndexChange={setActiveProfileIndex} locale={locale} riding={Boolean(ride.route)} rideFix={ride.fresh ? ride.fix : null} following={ride.following} onFollowChange={ride.setFollowing} pickingPoint={Boolean(mapPick || stop?.step === 'map')} editing={!mapPick && !stop && (editing || !route)} onWaypointSelect={openWaypointEditor} supplyPois={supply.enabled && !editing && !ride.route && !stop && !previewSupply ? supply.result?.pois : undefined} onSupplySelect={openSupplyFor} onSavedRouteSelect={(id) => { const saved = savedRoutes.find((item) => item.id === id); if (saved) void openSavedRoute(saved) }} />
    <RidePanel session={ride} locale={locale} />

    <header className="topbar">
      <button className="brand" onClick={reset} aria-label={de ? 'Velvetia Startseite' : 'Velvetia home'}><BrandLogo theme={theme} /></button>
      <div className="topbar-actions">
        <Button variant="icon" className="desktop-setting" onClick={toggleTheme} aria-label={theme === 'light' ? (de ? 'Dunkles Design' : 'Dark theme') : (de ? 'Helles Design' : 'Light theme')}>{theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}</Button>
        <Button variant="icon" className="desktop-setting" onClick={() => setLocale(de ? 'en' : 'de')} aria-label={de ? 'Sprache wechseln' : 'Switch language'}><Languages size={19} /><b>{locale.toUpperCase()}</b></Button>
        <Button variant="icon" className="desktop-setting" onClick={() => setShowGuide(true)} aria-label={copy.guide}><CircleHelp size={19} /></Button>
      </div>
    </header>
    <nav className="workspace-navigation" aria-label={de ? 'Hauptnavigation' : 'Main navigation'} hidden={!navigationVisible}>
      <button className={`workspace-nav-button ${!showSaved && (!persistedRoute || plannerOpen) ? 'is-active' : ''}`} aria-current={!showSaved && (!persistedRoute || plannerOpen) ? 'page' : undefined} onClick={() => { if (route && !plannerOpen) void reset(); else openPlanning() }}><Plus size={21} />{de ? 'Planen' : 'Plan'}</button>
      <button className={`workspace-nav-button mobile-saved-button ${showSaved || (route && !plannerOpen && persistedRoute) ? 'is-active' : ''}`} aria-current={showSaved || (route && !plannerOpen && persistedRoute) ? 'page' : undefined} onClick={openLibrary}><Bookmark size={21} />{copy.saved}</button>
      <AccountMenu locale={locale} navigation />
    </nav>
    {!plannerOpen && !route && !mapPick && <Button className="new-plan-toggle" aria-label={de ? 'Planungsmenü öffnen' : 'Open planning menu'} onClick={openPlanning}><SlidersHorizontal size={18} />{de ? 'Planung öffnen' : 'Open planner'}</Button>}

    {mapPick && <div className="map-pick-prompt">
      <p role="status">{mapPick === 'start' ? (locale === 'de' ? 'Tippe auf den Startpunkt.' : 'Tap your start point.') : (locale === 'de' ? 'Tippe auf den Zielpunkt.' : 'Tap your destination.')}</p>
      <Button onClick={() => { setMapPick(null); setPlannerOpen(true) }}>{locale === 'de' ? 'Zurück zur Planung' : 'Back to planning'}</Button>
    </div>}

    <PlannerPanel open={plannerOpen && !mapPick} compact={compactViewport} locale={locale} onClose={() => setPlannerOpen(false)} footer={<>
      <Button variant="primary" className="plan-button" onClick={planRoute} busy={isPlanning}>{isPlanning ? copy.planning : copy.calculate}</Button>
      {isPlanning ? <Button onClick={cancelPlanning}>{de ? 'Abbrechen' : 'Cancel'}</Button> : <Button className="import-button" aria-label={de ? 'GPX importieren' : 'Import GPX'} onClick={() => gpxInputRef.current?.click()}><FileUp size={17} />GPX</Button>}
      <input ref={gpxInputRef} className="sr-only" type="file" accept=".gpx,application/gpx+xml,application/xml,text/xml" aria-label={de ? 'GPX-Datei auswählen' : 'Choose GPX file'} onChange={(event) => { const file = event.target.files?.[0]; if (file) void importGpx(file) }} />
    </>}>
      <div className="panel-intro"><h1>{de ? 'Deine nächste Tour' : 'Your next ride'}</h1>{route && <Button variant="text" onClick={() => setPlannerOpen(false)}><ArrowLeft size={16} />{de ? 'Zur Route' : 'Back to route'}</Button>}</div>

      <section className="form-section">
        <div className="segmented-control" aria-label={de ? 'Routentyp' : 'Route type'}>
          <button className={mode === 'round-trip' ? 'is-active' : ''} aria-pressed={mode === 'round-trip'} onClick={() => changeMode('round-trip')}>{copy.roundTrip}</button>
          <button className={mode === 'one-way' ? 'is-active' : ''} aria-pressed={mode === 'one-way'} onClick={() => changeMode('one-way')}>{de ? 'Von A nach B' : 'From A to B'}</button>
        </div>
        <div className="place-searches">
          <PlaceSearch kind="start" locale={locale} value={startPoint?.label} onSelect={(place) => selectPlace('start', place)} onClear={() => clearPlace('start')} onMapPick={() => pickPlace('start')} />
          {mode === 'one-way' && <PlaceSearch kind="end" locale={locale} value={endPoint?.label} onSelect={(place) => selectPlace('end', place)} onClear={() => clearPlace('end')} onMapPick={() => pickPlace('end')} />}
        </div>
        {accountAuthenticated && <div className="home-point-actions">
          {homePoint ? <button type="button" className="home-point-use" onClick={useHomeAsStart}><Home size={16} /><span><b>{locale === 'de' ? 'Zuhause' : 'Home'}</b><small>{homePoint.label}</small></span></button> : <span className="home-point-empty"><Home size={15} />{locale === 'de' ? 'Noch kein Zuhause gespeichert' : 'No home saved yet'}</span>}
          {startPoint && <button type="button" className="home-point-save" onClick={() => void saveCurrentStartAsHome()} disabled={homePending}><Star size={14} />{homePending ? (locale === 'de' ? 'Speichert …' : 'Saving …') : homePoint ? (locale === 'de' ? 'Zuhause aktualisieren' : 'Update home') : (locale === 'de' ? 'Als Zuhause speichern' : 'Save as home')}</button>}
        </div>}
        {extraWaypoints.length > 0 && <div className="location-list">{extraWaypoints.map((point) => <div className="location-row" key={point.id}>
          <span className={`location-dot ${point.kind}`} /><span>{point.label}</span>
          <button onClick={() => removeWaypoint(point.id)} aria-label={`${point.label} ${locale === 'de' ? 'entfernen' : 'remove'}`}><X size={14} /></button>
        </div>)}</div>}
        {(waypointHistory.past.length > 0 || waypointHistory.future.length > 0) && <div className="editor-toolbar" aria-label={locale === 'de' ? 'Bearbeitungsverlauf' : 'Edit history'}>
          <button onClick={undoWaypoints} disabled={!waypointHistory.past.length}><Undo2 size={15} />{locale === 'de' ? 'Rückgängig' : 'Undo'}</button>
          <button onClick={redoWaypoints} disabled={!waypointHistory.future.length}><Redo2 size={15} />{locale === 'de' ? 'Wiederholen' : 'Redo'}</button>
        </div>}
      </section>

      {mode === 'round-trip' && <section className="form-section distance-section">
        <div className="section-heading"><h2>{copy.distance}</h2><strong>{distance} km</strong></div>
        <input type="range" min="5" max="250" step="5" value={distance} onChange={(event) => { cancelPlanning(); setDistance(Number(event.target.value)) }} aria-label={`${copy.distance}: ${distance} km`} />
        <div className="range-labels"><span>5 km</span><span>250 km</span></div>
      </section>}

      <section className="form-section">
        <div className="section-heading"><h2>{copy.bike}</h2></div>
        <div className="profile-grid">{profiles.map(({ id, icon: Icon }) => <button key={id} className={profile === id ? 'profile-card is-active' : 'profile-card'} aria-pressed={profile === id} disabled={id === 'mtb' && !mtbAvailable} onClick={() => { cancelPlanning(); setProfile(id) }}><Icon size={21} /><span>{copy[id]}</span>{profile === id && <Check size={15} />}</button>)}</div>
        {genericRouter && <p className="preview-note">{locale === 'de' ? 'Aktuell ist ein allgemeines Fahrradprofil aktiv. Fahrradtyp und erweiterte Wünsche ändern den Verlauf bei diesem Router nicht.' : 'A general bicycle profile is currently active. Bike type and advanced preferences do not change the route with this router.'}</p>}
        {profile === 'mtb' && <PreferenceSelect label={locale === 'de' ? 'Trail-Niveau' : 'Trail level'} value={preferences.mtbLevel ?? 'easy'} onChange={(mtbLevel) => { cancelPlanning(); setPreferences({ ...preferences, mtbLevel }) }} options={[
          ['easy', locale === 'de' ? 'Einfach · S0–S1' : 'Easy · S0–S1'], ['intermediate', locale === 'de' ? 'Mittel · bis S2' : 'Intermediate · up to S2'], ['advanced', locale === 'de' ? 'Fortgeschritten · bis S3' : 'Advanced · up to S3'],
        ]} />}
      </section>

      <button className={`advanced-button ${showAdvanced ? 'is-open' : ''}`} onClick={() => setShowAdvanced(!showAdvanced)} aria-expanded={showAdvanced}>{locale === 'de' ? 'Erweiterte Wünsche' : 'Advanced preferences'} <ChevronDown size={17} /></button>
      {showAdvanced && <div className="advanced-panel">
        <PreferenceSelect label={locale === 'de' ? 'Untergrund' : 'Surface'} value={preferences.surface} onChange={(surface) => { cancelPlanning(); setPreferences({ ...preferences, surface }) }} options={[
          ['mostly-paved', locale === 'de' ? 'Möglichst Asphalt' : 'Mostly paved'], ['balanced', locale === 'de' ? 'Ausgewogen' : 'Balanced'], ['unpaved-friendly', locale === 'de' ? 'Mehr Naturwege' : 'More unpaved'],
        ]} />
        <PreferenceSelect label={locale === 'de' ? 'Steigungen' : 'Climbing'} value={preferences.climbing} onChange={(climbing) => { cancelPlanning(); setPreferences({ ...preferences, climbing }) }} options={[
          ['avoid', locale === 'de' ? 'Eher flach' : 'Prefer flat'], ['balanced', locale === 'de' ? 'Ausgewogen' : 'Balanced'], ['challenge', locale === 'de' ? 'Herausforderung' : 'Challenge'],
        ]} />
        <PreferenceSelect label={locale === 'de' ? 'Strassenwahl' : 'Road choice'} value={preferences.safety} onChange={(safety) => { cancelPlanning(); setPreferences({ ...preferences, safety }) }} options={[
          ['quiet', locale === 'de' ? 'Ruhige Strassen' : 'Quiet roads'], ['balanced', locale === 'de' ? 'Ausgewogen' : 'Balanced'], ['direct', locale === 'de' ? 'Möglichst direkt' : 'Most direct'],
        ]} />
      </div>}
      <section className="planning-supply" aria-label={locale === 'de' ? 'Verpflegung' : 'Supplies'}>
        <label className="planning-supply-toggle"><Droplets size={18} /><span>{locale === 'de' ? 'Verpflegung auf der Karte' : 'Supplies on the map'}</span><input type="checkbox" checked={supply.enabled} onChange={(event) => supply.setEnabled(event.target.checked)} /></label>
        {supply.enabled && <><SupplyCategoryPicker locale={locale} selected={supply.categories} onToggle={supply.toggleCategory} /><p>{route ? (locale === 'de' ? 'Orte entlang der aktuellen Route.' : 'Places along the current route.') : (locale === 'de' ? 'Wird nach der Routenberechnung angezeigt.' : 'Shown once your route has been calculated.')}</p>{route && <Button variant="text" onClick={() => selectRouteTab('supply')}>{locale === 'de' ? 'Orte und Zwischenstopps ansehen' : 'View places and stops'}</Button>}</>}
      </section>
    </PlannerPanel>

    {route && displayRoute && !ride.route && !plannerOpen && !stop && !mapPick && <section className={`route-summary workspace-route workspace-route--${routeTab} ${routeSheet.collapsed ? 'is-peek' : ''} ${routeSheet.large ? 'is-large' : ''} ${supplyDetail ? 'is-supply-detail' : ''} ${previewSupply ? 'is-previewing' : ''}`} style={routeSheet.style} aria-label={de ? 'Routenzusammenfassung' : 'Route summary'}>
      {compactViewport && <MapSheetHeader sheet={routeSheet} title={route.name} subject="Route" contentId="editor-summary-scroll" locale={locale} minimal />}
      <div className="workspace-route-head" inert={routeSheet.collapsed} hidden={routeSheet.collapsed}>
        <div className="route-title-edit"><input id="route-name" className="route-name-input" value={route.name} maxLength={80} required disabled={Boolean(previewSupply)} aria-invalid={!route.name.trim()} aria-describedby={!route.name.trim() ? 'route-name-error' : undefined} aria-label={de ? 'Routenname' : 'Route name'} onBlur={(event) => { event.currentTarget.scrollLeft = 0 }} onChange={(event) => setRoute({ ...route, name: event.target.value })} /><Pencil size={15} aria-hidden="true" /></div>
        {!route.name.trim() && <p id="route-name-error" className="field-error">{de ? 'Gib der Route einen Namen, bevor du sie speicherst.' : 'Name the route before saving it.'}</p>}
        <div className="route-statuses"><span data-state={currentSyncState} className={`save-status ${hasUnsavedChanges ? 'is-dirty' : ''}`}>{previewSupply ? (de ? 'Vorschau · lokaler Umweg' : 'Preview · local detour') : saving ? (de ? 'Wird gespeichert …' : 'Saving …') : saveStatus}</span><span className={`preview-badge ${displayRoute.metrics.confidence === 'verified' ? 'is-verified' : ''}`}>{isGpxImport ? 'GPX Import' : displayRoute.metrics.confidence === 'verified' ? copy[route.profile] : copy.preview}</span></div>
        <RouteDetails route={displayRoute} locale={locale} speedKmh={speedKmh} activeIndex={activeProfileIndex} onActiveIndexChange={setActiveProfileIndex} overviewOnly />
        <div className="workspace-tabs" role="group" aria-label={de ? 'Routenbereiche' : 'Route sections'}>{routeTabs.map(([tab, label]) => <button key={tab} className={tab === 'supply' ? 'supply-toggle' : tab === 'waypoints' ? 'edit-waypoints-button' : ''} aria-pressed={routeTab === tab} aria-label={tab === 'supply' ? (de ? 'Versorgung entlang der Route' : 'Supplies along the route') : undefined} disabled={isPlanning} onClick={() => selectRouteTab(tab)}>{label}</button>)}</div>
      </div>
      <div className="editor-summary-scroll-frame"><div ref={routeBodyRef} id="editor-summary-scroll" className="editor-summary-scroll workspace-route-body" inert={routeSheet.collapsed}>
        {routeTab === 'overview' && <>
          {route.warnings.length > 0 && <button className="route-warning-summary" onClick={openWarnings}><AlertTriangle size={17} />{de ? `${route.warnings.length} ${route.warnings.length === 1 ? 'Hinweis' : 'Hinweise'} zur Route` : `${route.warnings.length} route ${route.warnings.length === 1 ? 'note' : 'notes'}`}<ChevronDown size={16} /></button>}
          <RouteDetails route={route} locale={locale} speedKmh={speedKmh} activeIndex={activeProfileIndex} onActiveIndexChange={setActiveProfileIndex} showMetrics={false} condensed />
          <div className="workspace-pair"><Button className="add-route-stop" disabled={route.waypoints.length >= 20 || isPlanning} aria-label={de ? 'Zwischenstopp hinzufügen' : 'Add waypoint'} onClick={() => beginStop()}><Plus size={17} />{de ? 'Zwischenstopp' : 'Waypoint'}</Button><Button className="edit-route-button" disabled={isPlanning} onClick={startEditing}><Pencil size={17} />{de ? 'Route bearbeiten' : 'Edit route'}</Button></div>
          {canUndoStop && <Button variant="text" onClick={undoWaypoints}>{de ? 'Letzten Stopp rückgängig' : 'Undo last waypoint'}</Button>}
          <details className="route-description-disclosure"><summary>{de ? 'Routenbeschreibung' : 'Route description'}</summary>{routeDescription}</details>
          {syncConflict && <button className="account-link" onClick={() => window.location.reload()}>{de ? 'Aktuellen Serverstand neu laden (lokale Änderungen vorher als Kopie speichern)' : 'Reload server version (save local changes as a copy first)'}</button>}
        </>}
        {routeTab === 'details' && <RouteDetails route={route} locale={locale} speedKmh={speedKmh} activeIndex={activeProfileIndex} onActiveIndexChange={setActiveProfileIndex} showMetrics={false} focusWarnings={focusWarnings} colorBySurface={surfaceMapRouteId === route.id} onColorBySurfaceChange={(enabled) => setSurfaceMapRouteId(enabled ? route.id : null)} />}
        {routeTab === 'waypoints' && <WaypointEditor locale={locale} waypoints={waypoints} selectedId={selectedWaypointId} onSelect={setSelectedWaypointId} busy={isPlanning} notice={notice} onChange={changeEditorPoint} onAdd={addEditorPoint} onRemove={removeWaypoint} onReorder={reorderEditorPoint} controls={<><Button className="workspace-map-add" disabled={isPlanning || waypoints.length >= 20} onClick={() => beginStop('map')}><MapPin size={17} />{de ? 'Auf Karte wählen' : 'Choose on map'}</Button><div className="workspace-edit-history"><Button disabled={!waypointHistory.past.length || isPlanning} onClick={undoWaypoints}><Undo2 size={17} />{de ? 'Rückgängig' : 'Undo'}</Button><Button disabled={!waypointHistory.future.length || isPlanning} onClick={redoWaypoints}><Redo2 size={17} />{de ? 'Wiederholen' : 'Redo'}</Button></div></>} />}
        {routeTab === 'supply' && <SupplyPanel supply={supply} route={route} locale={locale} open={supplyVisible} onAccept={(candidate) => { if (supply.quote?.value?.route === candidate) applyStop(candidate) }} canUndo={canUndoStop} onUndo={undoWaypoints} onEditStops={() => openWaypointEditor(route.waypoints.find((point) => point.id.startsWith('supply-'))?.id)} />}
      </div></div>
      {!supplyDetail && <div className="workspace-route-actions" hidden={routeSheet.collapsed} inert={routeSheet.collapsed}>{isPlanning ? <Button onClick={cancelPlanning}>{de ? 'Berechnung abbrechen' : 'Cancel calculation'}</Button> : routeFooter}</div>}
    </section>}

    {stop?.step === 'map' && <div className="map-pick-prompt">
      <p role="status">{stop.error ?? (locale === 'de' ? 'Tippe auf den gewünschten Zwischenstopp.' : 'Tap the waypoint on the map.')}</p>
      <Button onClick={() => setStopDraft({ source: stop.source, step: 'search' })}>{locale === 'de' ? 'Ort suchen' : 'Search for a place'}</Button>
      <Button variant="text" onClick={closeStop}>{locale === 'de' ? 'Abbrechen' : 'Cancel'}</Button>
    </div>}
    <AppDialog open={Boolean(stop && stop.step !== 'map')} onOpenChange={(open) => { if (!open) closeStop() }} label={locale === 'de' ? 'Zwischenstopp' : 'Waypoint'} placement="end" modal={false} className="stop-draft-panel" finalFocus={() => document.querySelector<HTMLButtonElement>('.add-route-stop') ?? false}>
      {stop && <><div className="dialog-heading">
        <h2>{stop.candidate ? (locale === 'de' ? 'Routenvorschau' : 'Route preview') : (locale === 'de' ? 'Zwischenstopp' : 'Waypoint')}</h2>
        <Button variant="text" onClick={closeStop}><ArrowLeft size={18} />{de ? 'Zurück' : 'Back'}</Button>
      </div>
      {stop.busy ? <p role="status">{copy.planning}</p> : stop.candidate ? <>
        <RouteDetails route={stop.candidate} locale={locale} speedKmh={null} activeIndex={null} onActiveIndexChange={setActiveProfileIndex} overviewOnly condensed />
        <div className="stop-delta-row"><span>{formatDelta(stop.candidate.metrics.distanceKm - stop.source.metrics.distanceKm)} km</span><span>{stop.candidate.metrics.elevationAnalyzed !== false && stop.source.metrics.elevationAnalyzed !== false && stop.candidate.metrics.elevationProfile.length > 1 && stop.source.metrics.elevationProfile.length > 1 ? `${formatDelta(stop.candidate.metrics.elevationGainM - stop.source.metrics.elevationGainM)} m` : '—'}</span><span>{formatDelta(stop.candidate.metrics.durationMinutes - stop.source.metrics.durationMinutes)} min</span></div>
        <p className="preview-note">{de ? 'Ganze Route neu berechnet' : 'Entire route recalculated'} · {de ? 'Bisher' : 'Before'} · {stop.source.metrics.distanceKm} km · {stop.source.metrics.elevationAnalyzed !== false && stop.source.metrics.elevationProfile.length > 1 ? `${stop.source.metrics.elevationGainM} m` : '—'} · {formatDuration(stop.source.metrics.durationMinutes)}</p>
        {stop.candidate.warnings.length > 0 && <details><summary>{locale === 'de' ? 'Hinweise zur Route' : 'Route notes'}</summary><ul>{stop.candidate.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></details>}
        <div className="stop-preview-legend"><span>{de ? 'Bisher' : 'Before'}</span><span>{de ? 'Vorschau' : 'Preview'}</span></div>
        <RouteDetails route={stop.candidate} locale={locale} speedKmh={null} activeIndex={activeProfileIndex} onActiveIndexChange={setActiveProfileIndex} showMetrics={false} condensed />
        <div className="route-actions"><Button onClick={closeStop}>{de ? 'Verwerfen' : 'Discard'}</Button><Button variant="primary" onClick={() => { if (stop.candidate) applyStop(stop.candidate) }}>{de ? 'Stopp übernehmen' : 'Accept waypoint'}</Button></div>
      </> : <>
        {stop.error && <p className="field-error" role="status">{stop.error}</p>}
        <PlaceSearch kind="via" locale={locale} label={locale === 'de' ? 'Zwischenstopp suchen' : 'Search for a waypoint'} onSelect={previewStop} />
        <Button className="stop-map-action" onClick={() => setStopDraft({ source: stop.source, step: 'map' })}><MapPin size={17} />{locale === 'de' ? 'Auf Karte wählen' : 'Choose on map'}</Button>
      </>}</>}
    </AppDialog>

    <AppDialog open={rideSetup && compactViewport} onOpenChange={setRideSetup} label={locale === 'de' ? 'Fahrt vorbereiten' : 'Prepare your ride'} finalFocus={() => ride.route ? document.getElementById('ride-exit') : true}>
      <div className="dialog-heading"><h2>{locale === 'de' ? 'Fahrt vorbereiten' : 'Prepare your ride'}</h2><Button variant="icon" onClick={() => setRideSetup(false)} aria-label={locale === 'de' ? 'Schliessen' : 'Close'}><X size={18} /></Button></div>
      <p className="ride-setup-copy">{locale === 'de' ? 'Zeige deinen Standort und den Fortschritt auf dieser Route. Dein Live-Standort bleibt in dieser Sitzung und wird nicht an Velvetia übertragen.' : 'Show your location and progress on this route. Your live location stays in this session and is not sent to Velvetia.'}</p>
      <p className="ride-setup-copy">{locale === 'de' ? 'Es gibt noch keine Abbiegehinweise oder automatische Neuberechnung. Bei gesperrtem Bildschirm oder im Hintergrund kann GPS aussetzen. Zum Bedienen anhalten.' : 'Turn-by-turn directions and automatic rerouting are not available. GPS may stop when the screen locks or the app is in the background. Stop before using controls.'}</p>
      {route && route.warnings.length > 0 ? <p className="ride-setup-copy">{locale === 'de' ? `Die Route enthält ${route.warnings.length} Hinweise. Prüfe diese vor der Fahrt in den Routendetails.` : `This route has ${route.warnings.length} notes. Review them in the route details before riding.`}</p> : null}
      <Button variant="primary" onClick={() => { if (route) { ride.start(route); setRideSetup(false); setActiveProfileIndex(null); setShowSaved(false); setRouteTab('overview'); setSelectedWaypointId(null) } }}>{locale === 'de' ? 'Standort freigeben und starten' : 'Allow location and start'}</Button>
    </AppDialog>
    <AppDialog open={showSaved} onOpenChange={(open) => { setShowSaved(open); if (!open && routeTab === 'supply' && route) supply.show() }} label={copy.saved} className="saved-drawer" placement="end">
      <div className="drawer-head"><div><h2>{copy.saved}</h2><span className={`persistence-status is-${persistenceState}`}>{persistenceState === 'server' ? accountAuthenticated ? (locale === 'de' ? 'Mit deinem Konto synchronisiert' : 'Synced with your account') : (locale === 'de' ? 'Anonymer Cloud-Speicher' : 'Anonymous cloud storage') : persistenceState === 'checking' ? (locale === 'de' ? 'Speicher wird geprüft …' : 'Checking storage …') : (locale === 'de' ? 'Lokaler Speicher' : 'Local storage')}</span></div><Button variant="icon" onClick={() => { setShowSaved(false); if (routeTab === 'supply' && route && !supply.open) supply.show() }} aria-label={de ? 'Schliessen' : 'Close'}><ArrowLeft /></Button></div>
      <Button variant="primary" className="library-new-route" onClick={() => void reset()}><Plus size={17} />{de ? 'Neue Route planen' : 'Plan a new route'}</Button>
      {savedRoutes.length > 0 && <div className="saved-tools"><label className="saved-search"><Search size={16} /><span className="sr-only">{locale === 'de' ? 'Routen suchen' : 'Search routes'}</span><input value={savedSearch} onChange={(event) => setSavedSearch(event.target.value)} placeholder={locale === 'de' ? 'Routen suchen' : 'Search routes'} /></label><select value={savedSort} onChange={(event) => setSavedSort(event.target.value as typeof savedSort)} aria-label={locale === 'de' ? 'Routen sortieren' : 'Sort routes'}><option value="updated">{locale === 'de' ? 'Zuletzt geändert' : 'Last edited'}</option><option value="name">{locale === 'de' ? 'Name' : 'Name'}</option><option value="distance">{locale === 'de' ? 'Distanz' : 'Distance'}</option></select></div>}
      {savedRoutes.length > 0 && <div className="saved-filters"><select value={savedProfile} onChange={(e) => setSavedProfile(e.target.value)} aria-label={locale === 'de' ? 'Fahrradtyp filtern' : 'Filter bike type'}><option value="all">{locale === 'de' ? 'Alle Fahrräder' : 'All bikes'}</option>{profiles.map(({ id }) => <option key={id} value={id}>{copy[id]}</option>)}</select><button className={favoritesOnly ? 'is-active' : ''} aria-pressed={favoritesOnly} onClick={() => setFavoritesOnly(!favoritesOnly)}><Star size={15} />{locale === 'de' ? 'Favoriten' : 'Favorites'}</button><label>{locale === 'de' ? 'Bis' : 'Up to'} <select aria-label={locale === 'de' ? 'Maximale Distanz' : 'Maximum distance'} value={maxSavedDistance} onChange={(e) => setMaxSavedDistance(Number(e.target.value))}>{[25, 50, 100, 250, 500].map((km) => <option key={km} value={km}>{km} km</option>)}</select></label></div>}
      {savedRoutes.length === 0 ? <div className="empty-state"><Bookmark size={28} /><h3>{locale === 'de' ? 'Noch keine gespeicherten Routen' : 'No saved routes yet'}</h3><p>{locale === 'de' ? 'Gespeicherte Routen findest du hier und auf der Karte.' : 'Routes you save appear here and on the map.'}</p></div> : visibleSavedRoutes.length === 0 ? <div className="empty-state"><Search size={28} /><h3>{locale === 'de' ? 'Keine passenden Routen' : 'No matching routes'}</h3><button className="account-link" onClick={() => { setSavedSearch(''); setSavedProfile('all'); setFavoritesOnly(false); setMaxSavedDistance(500) }}>{locale === 'de' ? 'Filter zurücksetzen' : 'Reset filters'}</button></div> : <div className="saved-list">{visibleSavedRoutes.map((saved) => <article key={saved.id}>
          <button className="saved-main" onClick={() => openSavedRoute(saved)}><span className="saved-route-icon"><RouteThumbnail route={saved} /></span><span><strong>{saved.name}</strong><small>{copy[saved.profile]} · {saved.metrics.distanceKm} km · {formatDuration(saved.metrics.durationMinutes)}</small></span><ChevronDown className="saved-chevron" /></button>
        <div className="saved-actions">
          <Button variant="icon" className={saved.favorite ? 'is-favorite' : ''} aria-pressed={Boolean(saved.favorite)} onClick={() => void toggleFavorite(saved)} aria-label={locale === 'de' ? 'Favorit umschalten' : 'Toggle favorite'}><Star size={17} fill={saved.favorite ? 'currentColor' : 'none'} /></Button>
          <Button variant="icon" onClick={() => void showVersions(saved.id)} aria-expanded={historyRouteId === saved.id} aria-label={locale === 'de' ? 'Versionsverlauf' : 'Version history'}><History size={17} /></Button>
          <Button variant="icon" onClick={() => void duplicateRoute(saved)} aria-label={locale === 'de' ? 'Route duplizieren' : 'Duplicate route'}><Copy size={17} /></Button>
          <Button variant="icon" className={`saved-delete ${pendingDelete === saved.id ? 'is-delete-confirm' : ''}`} onClick={() => { if (pendingDelete === saved.id) void deleteRoute(saved.id); else setPendingDelete(saved.id) }} aria-label={pendingDelete === saved.id ? (locale === 'de' ? 'Löschen bestätigen' : 'Confirm delete') : (locale === 'de' ? 'Route löschen' : 'Delete route')}>{pendingDelete === saved.id ? <Check size={17} /> : <Trash2 size={17} />}</Button>
        </div>
        {historyRouteId === saved.id ? <div className="version-history">{historyLoading ? <span>{locale === 'de' ? 'Versionen werden geladen …' : 'Loading versions …'}</span> : routeVersions.length ? routeVersions.map((version) => <button key={version.version} onClick={() => void restoreVersion(version)}><span><b>v{version.version}</b>{new Date(version.savedAt).toLocaleString(locale === 'de' ? 'de-CH' : 'en-GB')}</span><RotateCcw size={14} /><span className="sr-only">{locale === 'de' ? 'wiederherstellen' : 'restore'}</span></button>) : <span>{locale === 'de' ? 'Noch keine Serverversionen.' : 'No server versions yet.'}</span>}</div> : null}
      </article>)}</div>}
    </AppDialog>
    <AppDialog open={Boolean(recovery.pending) && recovery.offerOpen} onOpenChange={recovery.setOfferOpen} label={locale === 'de' ? 'Entwurf wiederherstellen' : 'Recover draft'}>
      <h2>{locale === 'de' ? 'Weiterplanen?' : 'Continue planning?'}</h2>
      <p>{locale === 'de' ? 'Auf diesem Gerät liegt ein Entwurf deiner letzten Sitzung. Er ist noch keine bestätigte Cloud-Sicherung.' : 'A draft from your last session is available on this device. It is not a confirmed cloud backup.'}</p>
      <div className="onboarding-actions"><Button variant="secondary" onClick={() => recoverWorkspace(false)}>{locale === 'de' ? 'Entwurf verwerfen' : 'Discard draft'}</Button><Button variant="primary" onClick={() => recoverWorkspace(true)}>{locale === 'de' ? 'Wiederherstellen' : 'Recover'}</Button></div>
    </AppDialog>
    {recovery.pending && !recovery.offerOpen && !notice && <div className="workspace-notice" role="status"><span>{locale === 'de' ? 'Ein älterer Entwurf liegt zur Wiederherstellung bereit. Entscheide zuerst, bevor dieser Arbeitsbereich automatisch gesichert wird.' : 'An earlier draft is available. Choose what to keep before this workspace can be saved automatically.'}</span><Button variant="secondary" onClick={() => recovery.setOfferOpen(true)}>{locale === 'de' ? 'Entwurf prüfen' : 'Review draft'}</Button></div>}
    {recovery.storageFailed && !notice && <div className="workspace-notice" role="alert"><span>{locale === 'de' ? 'Die automatische Entwurfsicherung ist fehlgeschlagen. Lass die Route geöffnet und speichere oder exportiere sie.' : 'Automatic draft recovery could not be saved. Keep the route open and save or export it.'}</span></div>}
    {!notice && !recovery.storageFailed && (route || waypoints.length > 0) && (recovery.storageConflict || recovery.identityUnavailable) && <div className="workspace-notice" role="status"><span>{recovery.storageConflict ? (locale === 'de' ? 'Ein anderes Fenster hat den Wiederherstellungsentwurf geändert. Dieser Stand wird nicht überschrieben. Speichere oder exportiere deine aktuelle Route.' : 'Another window changed the recovery draft. It will not be overwritten. Save or export your current route.') : (locale === 'de' ? 'Automatische Wiederherstellung ist erst nach Bestätigung deiner Konto- oder Gastidentität verfügbar. Verbinde dich erneut und speichere wichtige Routen zusätzlich.' : 'Automatic recovery requires a confirmed account or guest identity. Reconnect and save important routes separately.')}</span></div>}
    {showGuide && !recovery.pending && <Onboarding onClose={closeGuide} locale={locale} />}
    {notice && <div className="workspace-notice" role="status"><span>{notice}</span><button onClick={() => setNotice(null)} aria-label={locale === 'de' ? 'Hinweis schliessen' : 'Dismiss notice'}><X size={17} /></button></div>}

    {confirmation}
    <footer className="font-credit">Fonts made from <a href="http://www.onlinewebfonts.com" target="_blank" rel="noreferrer">Web Fonts</a> is licensed by CC BY 4.0</footer>
  </main>
}

function PreferenceSelect<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (value: T) => void; options: Array<[T, string]> }) {
  return <label className="preference-select"><span>{label}</span><select aria-label={label} value={value} onChange={(event) => onChange(event.target.value as T)}>{options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}</select></label>
}
