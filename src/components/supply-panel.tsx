'use client'

import { useEffect, useRef } from 'react'
import { ArrowLeft, Coffee, Droplets, MapPin, Plus, ShoppingBasket, Undo2 } from 'lucide-react'
import type { Locale, PlannedRoute } from '@/lib/domain'
import { poiName, supplyLabels } from '@/lib/supply'
import type { useSupply } from './use-supply'
import { Button } from './ui/button'
import { SupplyCategoryPicker } from './supply-category-picker'

const icons = { water: Droplets, food: Coffee, shop: ShoppingBasket }
export function SupplyPanel({ supply, route, locale, open, onAccept, onEditStops, canUndo, onUndo }: { supply: ReturnType<typeof useSupply>; route: PlannedRoute; locale: Locale; open: boolean; onAccept: (route: PlannedRoute) => void; onEditStops: () => void; canUndo: boolean; onUndo: () => void }) {
  const de = locale === 'de', selected = supply.selected, quote = supply.quote
  const content = useRef<HTMLDivElement>(null)
  const selectedId = selected?.id
  const preview = quote?.value
  const elevationDelta = preview && route.metrics.elevationAnalyzed !== false && preview.route.metrics.elevationAnalyzed !== false && route.metrics.elevationProfile.length > 1 && preview.route.metrics.elevationProfile.length > 1 ? preview.route.metrics.elevationGainM - route.metrics.elevationGainM : null
  useEffect(() => {
    if (open && content.current) content.current.scrollTop = 0
  }, [open, selectedId, preview])
  const date = (value: string) => new Date(value).toLocaleDateString(de ? 'de-CH' : 'en-GB')
  return <section className={`workspace-supply ${selected ? 'has-selection' : ''} ${preview ? 'is-detour-preview' : ''}`} aria-label={de ? 'Versorgung entlang der Route' : 'Supplies along the route'}>
    {!selected && canUndo && <Button className="supply-undo" onClick={onUndo}><Undo2 size={17} />{de ? 'Letzten Stopp rückgängig' : 'Undo last stop'}</Button>}
    {!selected && route.waypoints.length >= 20 && <p className="editor-explanation">{de ? '20 Wegpunkte erreicht. Entferne einen Wegpunkt, um einen Stopp einzufügen.' : '20 waypoints reached. Remove one waypoint to add a stop.'}</p>}
    {!selected && <><SupplyCategoryPicker locale={locale} selected={supply.categories} onToggle={supply.toggleCategory} compact />
    <div className="supply-list-heading"><span>{supply.result ? `${supply.result.pois.length} ${de ? 'Orte' : 'places'} · 500 m` : (de ? 'Bis 500 m neben der Route' : 'Within 500 m of the route')}</span><label className="supply-layer"><MapPin size={16} aria-hidden="true" /><span>{de ? 'Karte' : 'Map'}</span><input aria-label={de ? 'Auf der Karte anzeigen' : 'Show on map'} type="checkbox" checked={supply.enabled} onChange={(event) => supply.setEnabled(event.target.checked)} /></label></div></>}
    <div ref={content} className="supply-content" aria-busy={supply.loading}>
      {supply.loading && <p role="status">{de ? 'Versorgung wird gesucht …' : 'Looking for supplies …'}</p>}
      {supply.error && <div role="status"><p>{supply.error}</p><Button onClick={supply.retry}>{de ? 'Erneut versuchen' : 'Try again'}</Button></div>}
      {supply.result && !selected && <>{supply.result.truncated && <p className="editor-explanation">{de ? '60 nächstgelegene Treffer. Über die Filter findest du weitere Orte.' : '60 closest results. Use the filters to find more places.'}</p>}{!supply.result.pois.length && <p role="status">{de ? 'Keine erfassten Orte in diesem Korridor. Das bedeutet nicht, dass es keine Versorgung gibt.' : 'No recorded places in this corridor. This does not mean there are no supplies.'}</p>}<ul className="supply-list">{supply.result.pois.map((poi) => { const Icon = icons[poi.category]; const name = poiName(poi, locale); return <li key={poi.id}><button className="supply-place-row" onClick={() => supply.select(poi.id)}><Icon size={19} /><span><strong>{name}</strong><small>{de ? 'Bei' : 'At'} km {poi.alongKm.toFixed(1)} · {Math.round(poi.offsetM)} m {de ? 'neben der Linie' : 'from the line'}</small></span></button><Button className="supply-add-button" aria-label={de ? `Umweg zu ${name} ansehen` : `Preview detour to ${name}`} disabled={route.waypoints.length >= 20} onClick={() => void supply.calculate(poi)}><Plus size={19} /></Button></li> })}</ul></>}
      {selected && <div className="supply-detail">{!preview && <Button variant="text" onClick={() => supply.select(null)}><ArrowLeft size={17} />{de ? 'Alle Treffer' : 'All places'}</Button>}<h3>{poiName(selected, locale)}</h3>{!preview && <p className="editor-explanation"><MapPin size={15} /> {supplyLabels[locale][selected.category]} · {Math.round(selected.offsetM)} m {de ? 'neben der Linie, kein berechneter Umweg' : 'from the line, not a calculated detour'}</p>}
        {quote?.busy && <p className="supply-progress" role="status">{de ? 'Der Umweg wird berechnet. Deine bisherige Route bleibt erhalten.' : 'Calculating the detour. Your original route is retained.'}</p>}
        {preview ? <section className="supply-quote" aria-label={de ? 'Umwegvorschau' : 'Detour preview'}><div className="stop-preview-legend"><span>{de ? 'Bisher' : 'Before'}</span><span>{de ? 'Vorschau' : 'Preview'}</span></div><p>{de ? `Der Ort liegt ca. ${preview.stopOffsetM} m vom berechneten Weg entfernt. Zugang und letzte Meter prüfen.` : `The place is about ${preview.stopOffsetM} m from the calculated path. Check access and the final approach.`}</p>{preview.route.warnings.map((warning) => <p key={warning} className="editor-explanation">{warning}</p>)}</section> : null}
        {quote?.error && <p className="field-error" role="status">{quote.error}</p>}
        <details key={preview ? 'preview' : 'place'} className="supply-place-info" open={!preview}>
          <summary>{de ? 'Ortsdetails und Quelle' : 'Place details and source'}</summary>
          <dl><dt>{de ? 'Öffnungsstatus' : 'Opening status'}</dt><dd>{de ? 'Unbekannt' : 'Unknown'}</dd>{selected.openingHours && <><dt>{de ? 'Erfasste Zeiten (unverarbeitet)' : 'Recorded hours (not evaluated)'}</dt><dd>{selected.openingHours}</dd></>}{selected.access && <><dt>{de ? 'Erfasster Zugang' : 'Recorded access'}</dt><dd>{selected.access}</dd></>}</dl>
        {selected.category === 'water' && <p className="supply-caution">{de ? 'In OSM als Trinkwasser erfasst. Betrieb und Wasserqualität sind nicht vor Ort geprüft.' : 'Recorded as drinking water in OSM. Availability and water quality have not been checked on site.'}</p>}
        <p className="supply-source"><a href={`https://www.openstreetmap.org/${selected.id}`} target="_blank" rel="noreferrer">{de ? 'OSM-Eintrag ansehen' : 'View OSM record'}</a>{selected.sourceUpdatedAt && <span>{de ? 'Eintrag geändert' : 'Record edited'}: {date(selected.sourceUpdatedAt)}</span>}</p>
        </details>
      </div>}
      {supply.result && <p className="supply-source"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors · ODbL</a><span>{de ? 'Extrakt' : 'Extract'}: {date(supply.result.source.snapshotAt)} · {de ? 'Import' : 'Import'}: {date(supply.result.source.importedAt)}</span></p>}
    </div>
    <div className="supply-footer">{preview ? <><p className="supply-quote-total"><strong>{preview.addedKm >= 0 ? '+' : ''}{preview.addedKm.toFixed(2)} km</strong><span>{elevationDelta !== null ? `${elevationDelta >= 0 ? '+' : ''}${elevationDelta} m · ` : ''}{preview.addedMinutes >= 0 ? '+' : ''}{preview.addedMinutes} min {de ? 'geschätzt, ohne Pause' : 'estimated, excluding a break'}</span></p><div className="supply-confirm"><Button onClick={supply.clearPreview}>{de ? 'Vorschau verwerfen' : 'Discard preview'}</Button><Button variant="primary" onClick={() => onAccept(preview.route)}>{de ? 'Stopp übernehmen' : 'Accept stop'}</Button></div></> : selected ? <Button variant="primary" busy={quote?.busy} onClick={() => void supply.calculate()}>{quote?.busy ? (de ? 'Umweg wird berechnet …' : 'Calculating detour …') : (de ? 'Umweg berechnen' : 'Calculate detour')}</Button> : <Button variant="text" onClick={onEditStops}>{de ? 'Stopps über Wegpunkte bearbeiten' : 'Edit stops using waypoints'}</Button>}</div>
  </section>
}
