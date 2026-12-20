import type { Locale, RoutePreferences, RouteSection, RouteSections } from '../domain'

export function mtbScale(value?: string) {
  if (!value || !/^[0-6][+-]?$/.test(value)) return undefined
  return Math.max(0, Number(value[0]) + (value.endsWith('+') ? .5 : value.endsWith('-') ? -.5 : 0))
}

const maxLevel = { easy: 1.5, intermediate: 2.5, advanced: 3.5 }
const maxUphill = { easy: 2, intermediate: 3, advanced: 4 }

export function trailSectionBlocked(section: RouteSection, level: NonNullable<RoutePreferences['mtbLevel']> = 'easy') {
  const difficulty = mtbScale(section.mtbScale)
  const uphill = mtbScale(section.mtbUphillScale)
  const highAlpine = ['demanding_mountain_hiking', 'alpine_hiking', 'demanding_alpine_hiking', 'difficult_alpine_hiking'].includes(section.sacScale ?? '')
  const tooHard = (difficulty !== undefined && difficulty > maxLevel[level]) || (uphill !== undefined && (section.gradePercent ?? 0) > 0 && uphill > maxUphill[level]) || highAlpine || section.surface === 'impassable' || section.trailVisibility === 'no' || section.mtbScale === '-1'
  const blocked = ['no', 'private', 'use_sidepath'].includes(section.bicycleAccess ?? '') || (['no', 'private'].includes(section.access ?? '') && !['yes', 'designated', 'permissive', 'destination'].includes(section.bicycleAccess ?? ''))
  return { tooHard, blocked }
}
export function trailDifficulty(analysis: RouteSections, level: RoutePreferences['mtbLevel'] = 'easy') {
  let knownKm = 0, unknownTrailKm = 0, tooHardKm = 0, blockedKm = 0, singletrailKm = 0, maxScale: number | undefined
  for (const section of analysis.sections) {
    const length = section.endKm - section.startKm
    const difficulty = mtbScale(section.mtbScale)
    if (difficulty !== undefined) {
      knownKm += length
      maxScale = Math.max(maxScale ?? 0, difficulty)
    } else if (section.use === 'path' || section.use === 'track' || section.officialSingletrail) unknownTrailKm += length
    if (section.officialSingletrail) singletrailKm += length
    const status = trailSectionBlocked(section, level)
    if (status.tooHard) tooHardKm += length
    if (status.blocked) blockedKm += length
  }
  return { knownKm, unknownTrailKm, tooHardKm, blockedKm, singletrailKm, maxScale }
}

export function trailWarnings(analysis: RouteSections | undefined, locale: Locale, level: RoutePreferences['mtbLevel']) {
  const de = locale === 'de'
  if (!analysis) return [de ? 'Trail-Schwierigkeit konnte nicht analysiert werden.' : 'Trail difficulty could not be analyzed.']
  const trail = trailDifficulty(analysis, level)
  const warnings: string[] = []
  if (trail.unknownTrailKm > .05) warnings.push(de ? `${trail.unknownTrailKm.toFixed(1)} km Wege ohne erfasste MTB-Schwierigkeit. Vor Ort beurteilen.` : `${trail.unknownTrailKm.toFixed(1)} km of paths without recorded MTB difficulty. Assess locally.`)
  return warnings
}
