import { Bike, Clock3, Mountain, Route as RouteIcon } from 'lucide-react'
import type { Locale, PlannedRoute } from '@/lib/domain'
import { t } from '@/lib/i18n'
import { sectionBreakdown, surfaceColors } from '@/lib/routing/section-analysis'
import { trailDifficulty } from '@/lib/routing/mtb-quality'
import { ElevationProfile } from './elevation-profile'
import { RouteProvenance } from './route-provenance'
import { useEffect, useRef } from 'react'

type Props = { route: PlannedRoute; locale: Locale; speedKmh: number | null; activeIndex: number | null; onActiveIndexChange: (index: number | null) => void; condensed?: boolean; overviewOnly?: boolean; focusWarnings?: boolean; showMetrics?: boolean; colorBySurface?: boolean; onColorBySurfaceChange?: (value: boolean) => void }
const formatDuration = (minutes: number) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')} h`

export function RouteDetails({ route, locale, speedKmh, activeIndex, onActiveIndexChange, condensed = false, overviewOnly = false, focusWarnings = false, showMetrics = true, colorBySurface = false, onColorBySurfaceChange }: Props) {
  const warningsRef = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!focusWarnings || condensed) return
    const frame = window.requestAnimationFrame(() => { warningsRef.current?.focus({ preventScroll: true }); warningsRef.current?.scrollIntoView?.({ block: 'nearest' }) })
    return () => window.cancelAnimationFrame(frame)
  }, [focusWarnings, condensed])
  const copy = t(locale)
  const isGpxImport = route.provenance.routingEngine === 'GPX Import'
  const hasSurfaceAnalysis = route.metrics.surfaceAnalyzed ?? (route.provenance.routingEngine.startsWith('Valhalla') && route.provenance.confidence === 'high')
  const sections = route.metrics.routeSections
  const surface = sections ? sectionBreakdown(sections.sections) : undefined
  const trail = route.profile === 'mtb' && sections ? trailDifficulty(sections, route.preferences?.mtbLevel) : undefined
  const officialKm = sections?.sections.reduce((sum, section) => sum + (section.officialNetwork ? section.endKm - section.startKm : 0), 0)
  return <div className={`route-details ${condensed ? 'is-condensed' : ''} ${overviewOnly ? 'is-overview' : ''}`}>{showMetrics && <div className="metric-grid">
        <div><RouteIcon /><span>{copy.distanceLabel}</span><strong>{route.metrics.distanceKm} km</strong></div>
        <div><Mountain /><span>{locale === 'de' ? 'Anstieg' : 'Ascent'}</span><strong>{route.metrics.elevationAnalyzed !== false && route.metrics.elevationProfile.length > 1 ? `${route.metrics.elevationGainM} m` : '—'}</strong></div>
        <div><Clock3 /><span>{copy.time}{speedKmh ? ` · ${speedKmh} km/h` : ''}</span><strong>{formatDuration(speedKmh ? Math.round(route.metrics.distanceKm / speedKmh * 60) : route.metrics.durationMinutes)}</strong></div>
        {!overviewOnly && <div><Bike /><span>{copy.surface}</span><strong>{hasSurfaceAnalysis ? `${route.metrics.asphaltPercent} %` : '—'}</strong></div>}
      </div>}
      {!overviewOnly && <div className="route-detail-grid">
        <ElevationProfile route={route} locale={locale} activeIndex={activeIndex} onActiveIndexChange={onActiveIndexChange} />
        {!condensed && <div className="surface-card">{!hasSurfaceAnalysis ? <div><span>{locale === 'de' ? 'Untergrund' : 'Surface'}</span><strong>{locale === 'de' ? 'Nicht analysiert' : 'Not analysed'}</strong></div> : <><div><span>{locale === 'de' ? 'Untergrund' : 'Surface'}</span><strong>{surface && route.metrics.asphaltPercent === 100 && surface.unpavedKm + surface.unknownKm > .001 ? ">99" : route.metrics.asphaltPercent}% {locale === 'de' ? 'befestigt' : 'paved'}</strong></div><div className="surface-track"><i style={{ width: `${route.metrics.asphaltPercent}%` }} /></div>{surface && <><small>{surface.unpavedKm.toFixed(1)} km {locale === 'de' ? 'unbefestigt' : 'unpaved'} · {surface.unknownKm.toFixed(1)} km {locale === 'de' ? 'ohne Belagsklasse' : 'unclassified'}</small>{surface.roughPavedKm >= .1 && <small>{surface.roughPavedKm.toFixed(1)} km {locale === 'de' ? 'grober Belag / schlechte Oberfläche' : 'rough / poor surface'}</small>}<small>{surface.osmMatchedKm > 0 ? (locale === 'de' ? `OSM-Belag erfasst auf ${Math.round(surface.osmTaggedKm / (sections?.geometryLengthKm || 1) * 100)} % der Strecke · übrige teils geschätzt` : `OSM surface tagged on ${Math.round(surface.osmTaggedKm / (sections?.geometryLengthKm || 1) * 100)}% of the route · remaining partly inferred`) : (locale === 'de' ? 'Belagsklassen des Routinggraphen, teils geschätzt' : 'Surface classifications from the routing graph, partly inferred')}</small></>}<small>{route.metrics.cyclewayPercent}% {locale === 'de' ? 'geschätzter Radweganteil' : 'estimated cycleway share'}</small>{sections && onColorBySurfaceChange && <><button type="button" className="surface-map-toggle" aria-pressed={colorBySurface} onClick={() => onColorBySurfaceChange(!colorBySurface)}>{locale === 'de' ? 'Untergrund auf Karte' : 'Surface on map'}</button>{colorBySurface && <div className="surface-map-legend">{(['paved','unpaved','unknown'] as const).map((key) => <span key={key}><i style={{background: surfaceColors[key]}} />{locale === 'de' ? {paved:'Befestigt',unpaved:'Naturbelag',unknown:'Unbekannt'}[key] : {paved:'Paved',unpaved:'Unpaved',unknown:'Unknown'}[key]}</span>)}</div>}</>}</>}</div>}
      </div>}
      {!overviewOnly && !condensed && <>
      {trail && <section className="surface-card trail-card" aria-label={locale === 'de' ? 'Trail-Informationen' : 'Trail information'}>
        <div><strong>{locale === 'de' ? 'Trail-Schwierigkeit' : 'Trail difficulty'}</strong><strong>{trail.maxScale === undefined ? '—' : `S${Math.floor(trail.maxScale)}${trail.maxScale % 1 ? '+' : ''}`}</strong></div>
        <small>{locale === 'de' ? 'Höchste erfasste MTB-Klasse' : 'Highest recorded MTB class'}</small>
        <div className="descent-row"><span>{locale === 'de' ? 'Erfasste Schwierigkeit' : 'Recorded difficulty'}</span><strong>{trail.knownKm.toFixed(1)} km</strong></div>
        <div className="descent-row"><span>{locale === 'de' ? 'Wege ohne Bewertung' : 'Unrated paths'}</span><strong>{trail.unknownTrailKm.toFixed(1)} km</strong></div>
        <div className="descent-row"><span>{locale === 'de' ? 'Amtlich markierter Singletrail' : 'Official singletrail'}</span><strong>{route.metrics.swissNetworkUpdatedAt ? `${trail.singletrailKm.toFixed(1)} km` : '—'}</strong></div>
      </section>}
      {route.metrics.swissNetworkUpdatedAt && <div className="descent-row"><span>{route.profile === 'mtb' ? 'Mountainbikeland' : 'Veloland'} {locale === 'de' ? '· Netzabgleich' : '· network match'}</span><strong>{(officialKm ?? 0).toFixed(1)} km</strong></div>}
      {surface && surface.officialSurfaceKm > .1 && <div className="descent-row"><span>{locale === 'de' ? 'Amtlicher Belagsabgleich' : 'Official surface match'}</span><strong>{surface.officialSurfaceKm.toFixed(1)} km</strong></div>}
      {surface && surface.surfaceConflictKm > .1 && <small className="preview-note">{locale === 'de' ? 'Abweichende Belagsangaben' : 'Conflicting surface classifications'} · {surface.surfaceConflictKm.toFixed(1)} km</small>}
      {route.metrics.closureCheckedAt && <small className="preview-note">{locale === 'de' ? 'Gemeldete Sperrungen abgeglichen' : 'Reported closures checked'} · {new Date(route.metrics.closureCheckedAt).toLocaleDateString(locale === 'de' ? 'de-CH' : 'en-US')}</small>}
      {route.metrics.elevationSource && <small className="preview-note">{locale === 'de' ? 'Höhenmodell' : 'Elevation model'} · {route.metrics.elevationSource}</small>}
      <div className="descent-row"><span>{locale === 'de' ? 'Abstieg' : 'Descent'}</span><strong>{route.metrics.elevationAnalyzed !== false && route.metrics.elevationProfile.length > 1 ? `${route.metrics.elevationLossM} m` : '—'}</strong></div>
      {route.provenance.routingEngine.startsWith('GPX +') && <p className="preview-note">{locale === 'de' ? 'Die GPX-Strecke wurde nur beim Zwischenstopp neu berechnet. Der übrige Verlauf stammt aus dem Import.' : 'Only the stop section of this GPX route was recalculated. The remaining line comes from the import.'}</p>}
      {route.warnings.length > 0 && <section ref={warningsRef} className="route-warnings" tabIndex={-1} aria-label={locale === 'de' ? 'Hinweise zur Route' : 'Route notes'}><h3>{locale === 'de' ? 'Hinweise zur Route' : 'Route notes'}</h3><ul className="warning-list">{route.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></section>}
      <RouteProvenance provenance={route.provenance} locale={locale} />
      {!route.provenance.routingEngine.startsWith('GPX +') && <p className="preview-note">{isGpxImport ? (locale === 'de' ? 'Der Verlauf stammt aus der GPX-Datei und wurde nicht neu berechnet.' : 'The route comes from the GPX file and has not been recalculated.') : route.provenance.routingEngine === 'FOSSGIS OSRM Bike' ? (locale === 'de' ? 'Mit dem öffentlichen FOSSGIS-Fahrradrouter auf OSM-Wegen berechnet. Sperrungen und Beschilderung vor Ort beachten.' : 'Calculated on OSM paths using the public FOSSGIS bicycle router. Check closures and signs along the route.') : route.provenance.routingEngine.startsWith('openrouteservice') ? (locale === 'de' ? '© openrouteservice by HeiGIT · © OpenStreetMap contributors. Sperrungen und Beschilderung vor Ort beachten.' : '© openrouteservice by HeiGIT · © OpenStreetMap contributors. Check closures and signs along the route.') : route.metrics.confidence === 'verified' ? (locale === 'de' ? 'Mit Valhalla auf OSM-Wegen berechnet. Sperrungen und Beschilderung vor Ort beachten.' : 'Calculated on OSM paths using Valhalla. Check closures and signs along the route.') : copy.previewInfo}</p>}
      </>}
      </div>
}
