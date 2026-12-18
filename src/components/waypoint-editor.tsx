'use client'

import { ArrowDown, ArrowUp, Pencil, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Coordinate, Locale, Waypoint } from '@/lib/domain'
import { Button } from './ui/button'
import { PlaceSearch } from './place-search'

type Props = {
  locale: Locale; waypoints: Waypoint[]; selectedId: string | null; onSelect: (id: string) => void; busy: boolean; notice: string | null
  onChange: (id: string, place: { label: string; coordinate: Coordinate }) => Promise<boolean>
  onAdd: (place: { label: string; coordinate: Coordinate }) => Promise<boolean>
  onRemove: (id: string) => void; onReorder: (id: string, direction: -1 | 1) => void; controls?: ReactNode
}

export function WaypointEditor({ locale, waypoints, selectedId, onSelect, busy, notice, onChange, onAdd, onRemove, onReorder, controls }: Props) {
  const de = locale === 'de'
  const visible = waypoints.filter((point) => point.kind !== 'generated')
  const selected = visible.find((point) => point.id === selectedId)
  const movable = visible.filter((point) => point.kind !== 'start' && point.kind !== 'end')
  const position = movable.findIndex((point) => point.id === selectedId)
  return <section className="workspace-waypoints" aria-label={de ? 'Wegpunkte bearbeiten' : 'Edit waypoints'}>
    {controls}
    <div className="waypoint-editor-list" aria-label={de ? 'Punkte deiner Route' : 'Route points'}>{visible.map((point, index) => <button key={point.id} type="button" aria-pressed={selectedId === point.id} onClick={() => onSelect(point.id)} disabled={busy}><span className={`waypoint-letter ${point.kind}`}>{point.kind === 'start' ? 'A' : point.kind === 'end' ? 'B' : point.kind === 'shaping' ? '◇' : index}</span><span>{point.label}</span><Pencil size={16} aria-hidden="true" /></button>)}</div>
    {selected && <section className="waypoint-edit-fields" aria-label={de ? 'Gewählten Punkt ändern' : 'Change selected point'}>
      <h3>{selected.kind === 'start' ? (de ? 'Start verschieben' : 'Move start') : selected.kind === 'end' ? (de ? 'Ziel verschieben' : 'Move destination') : (de ? 'Zwischenpunkt ändern' : 'Change waypoint')}</h3>
      <fieldset disabled={busy}><PlaceSearch kind={selected.kind === 'start' ? 'start' : selected.kind === 'end' ? 'end' : 'via'} locale={locale} value={selected.label} onSelect={(place) => onChange(selected.id, place)} />
      {position >= 0 && <div className="waypoint-edit-actions"><Button disabled={position === 0} onClick={() => onReorder(selected.id, -1)}><ArrowUp size={16} />{de ? 'Früher' : 'Earlier'}</Button><Button disabled={position === movable.length - 1} onClick={() => onReorder(selected.id, 1)}><ArrowDown size={16} />{de ? 'Später' : 'Later'}</Button><Button variant="icon" onClick={() => onRemove(selected.id)} aria-label={de ? 'Zwischenpunkt entfernen' : 'Remove waypoint'}><Trash2 size={17} /></Button></div>}
      </fieldset>
    </section>}
    <section className="waypoint-edit-fields"><fieldset disabled={busy || waypoints.length >= 20}><PlaceSearch key={waypoints.length} kind="via" locale={locale} label={de ? 'Neuen Zwischenpunkt suchen' : 'Search new waypoint'} onSelect={onAdd} /></fieldset>{waypoints.length >= 20 && <p className="editor-explanation">{de ? 'Die Route hat die Grenze von 20 Punkten erreicht.' : 'This route has reached its limit of 20 points.'}</p>}</section>
    <p className="editor-explanation" role="status">{busy ? (de ? 'Route wird neu berechnet …' : 'Recalculating route …') : notice ?? (de ? 'Linie oder Punkt auf der Karte antippen oder ziehen. Änderungen werden neu berechnet.' : 'Tap or drag the line or a point on the map. Changes recalculate the route.')}</p>
  </section>
}
