'use client'

import { useEffect, useRef } from 'react'
import { ArrowLeft, Coffee, Droplets, MapPin, ShoppingBasket, X } from 'lucide-react'
import type { Locale, PlannedRoute } from '@/lib/domain'
import { poiName, supplyLabels } from '@/lib/supply'
import type { useSupply } from './use-supply'
import { AppDialog } from './ui/dialog'
import { Button } from './ui/button'
import { SupplyCategoryPicker } from './supply-category-picker'

const icons = { water: Droplets, food: Coffee, shop: ShoppingBasket }
export function SupplyPanel({ supply, locale, open, onAccept, onEditStops, canUndo, onUndo }: { supply: ReturnType<typeof useSupply>; locale: Locale; open: boolean; onAccept: (route: PlannedRoute) => void; onEditStops: () => void; canUndo: boolean; onUndo: () => void }) {
  const de = locale === 'de', selected = supply.selected, quote = supply.quote
  const content = useRef<HTMLDivElement>(null)
  const selectedId = selected?.id
  const preview = quote?.value
  useEffect(() => {
    if (open && content.current) content.current.scrollTop = 0
  }, [open, selectedId, preview])
  const date = (value: string) => new Date(value).toLocaleDateString(de ? 'de-CH' : 'en-GB')
  return <AppDialog open={open} onOpenChange={(value) => { if (!value) supply.close() }} label={de ? 'Versorgung entlang der Route' : 'Supplies along the route'} className={`supply-panel ${preview ? 'is-detour-preview' : ''}`} placement="end" modal={false} finalFocus={() => document.querySelector<HTMLButtonElement>('.supply-toggle') ?? true}>
    <div className="dialog-heading"><div><h2>{preview ? (de ? 'Umwegvorschau' : 'Detour preview') : (de ? 'Versorgung' : 'Supplies')}</h2>{!preview && <p className="editor-explanation">{de ? 'Erfasste Orte bis 500 m neben deiner Route.' : 'Recorded places within 500 m of your route.'}</p>}</div><Button variant="icon" aria-label={de ? 'Schliessen' : 'Close'} onClick={supply.close}><X size={18} /></Button></div>
    {!selected && <><SupplyCategoryPicker locale={locale} selected={supply.categories} onToggle={supply.toggleCategory} />
    <label className="supply-layer"><input type="checkbox" checked={supply.enabled} onChange={(event) => supply.setEnabled(event.target.checked)} />{de ? 'Auf der Karte anzeigen' : 'Show on map'}</label></>}
    <div ref={content} className="supply-content" aria-busy={supply.loading}>
      {supply.loading && <p role="status">{de ? 'Versorgung wird gesucht …' : 'Looking for supplies …'}</p>}
      {supply.error && <div role="status"><p>{supply.error}</p><Button onClick={supply.retry}>{de ? 'Erneut versuchen' : 'Try again'}</Button></div>}
      {supply.result && !selected && <><p className="supply-count">{supply.result.pois.length} {de ? 'Treffer entlang der Route' : 'places along the route'}</p>{supply.result.truncated && <p className="editor-explanation">{de ? 'Die 60 nächstgelegenen Treffer. Filtere eine Kategorie für weitere Orte.' : 'The 60 closest results. Filter a category to find more places.'}</p>}{!supply.result.pois.length && <p role="status">{de ? 'Keine erfassten Orte in diesem Korridor. Das bedeutet nicht, dass es keine Versorgung gibt.' : 'No recorded places in this corridor. This does not mean there are no supplies.'}</p>}<ul className="supply-list">{supply.result.pois.map((poi) => { const Icon = icons[poi.category]; return <li key={poi.id}><button onClick={() => supply.select(poi.id)}><Icon size={19} /><span><strong>{poiName(poi, locale)}</strong><small>{de ? 'Bei' : 'At'} km {poi.alongKm.toFixed(1)} · {Math.round(poi.offsetM)} m {de ? 'neben der Linie' : 'from the line'}</small></span></button></li> })}</ul></>}
      {selected && <div className="supply-detail">{!preview && <Button variant="text" onClick={() => supply.select(null)}><ArrowLeft size={17} />{de ? 'Alle Treffer' : 'All places'}</Button>}<h3>{poiName(selected, locale)}</h3>{!preview && <p className="editor-explanation"><MapPin size={15} /> {supplyLabels[locale][selected.category]} · {Math.round(selected.offsetM)} m {de ? 'neben der Linie, kein berechneter Umweg' : 'from the line, not a calculated detour'}</p>}
        {quote?.value ? <section className="supply-quote" aria-label={de ? 'Umwegvorschau' : 'Detour preview'}><p>{de ? `Der Ort liegt ca. ${quote.value.stopOffsetM} m vom berechneten Weg entfernt. Zugang und letzte Meter prüfen.` : `The place is about ${quote.value.stopOffsetM} m from the calculated path. Check access and the final approach.`}</p>{quote.value.route.warnings.map((warning) => <p key={warning} className="editor-explanation">{warning}</p>)}</section> : null}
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
    <div className="supply-footer">{quote?.value ? <><p className="supply-quote-total"><strong>{quote.value.addedKm >= 0 ? '+' : ''}{quote.value.addedKm.toFixed(2)} km</strong><span>{quote.value.addedMinutes >= 0 ? '+' : ''}{quote.value.addedMinutes} min {de ? 'geschätzt, ohne Pause' : 'estimated, excluding a break'}</span></p><div className="supply-confirm"><Button variant="primary" onClick={() => onAccept(quote.value!.route)}>{de ? 'Stopp übernehmen' : 'Accept stop'}</Button><Button onClick={supply.clearPreview}>{de ? 'Vorschau verwerfen' : 'Discard preview'}</Button></div></> : selected ? <Button variant="primary" busy={quote?.busy} onClick={() => void supply.calculate()}>{quote?.busy ? (de ? 'Umweg wird berechnet …' : 'Calculating detour …') : (de ? 'Umweg berechnen' : 'Calculate detour')}</Button> : <>{canUndo && <Button onClick={onUndo}>{de ? 'Letzten Stopp rückgängig' : 'Undo last stop'}</Button>}<Button variant="text" onClick={onEditStops}>{de ? 'Stopps über Wegpunkte bearbeiten' : 'Edit stops using waypoints'}</Button></>}</div>
  </AppDialog>
}
