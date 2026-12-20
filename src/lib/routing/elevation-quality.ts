import type { RouteSections } from '../domain'

/** Smooth isolated noise and ignore terrain heights inside mapped structures.
 * Elevation models describe terrain; bridge decks and tunnel interiors require interpolation. */
export function calibratedElevation(heights: number[], distances: number[], analysis?: RouteSections) {
  const profile = heights.map((height, i) => {
    if (i <= 0 || i >= heights.length - 1) return height
    return [heights[i - 1], height, heights[i + 1]].sort((a,b)=>a-b)[1]
  })
  if (analysis) {
    let start = 0
    while (start < analysis.sections.length) {
      const section = analysis.sections[start]
      if (!section.tunnel && !section.bridge) { start++; continue }
      let end = start
      while (end + 1 < analysis.sections.length && Boolean(analysis.sections[end + 1].tunnel || analysis.sections[end + 1].bridge)) end++
      const from = section.startKm, to = analysis.sections[end].endKm
      const first = distances.findIndex(distance => distance >= from)
      const last = distances.findIndex(distance => distance > to)
      if (first > 0 && last > first && last < profile.length) {
        const span = distances[last] - distances[first - 1]
        if (span > 0) for (let i=first;i<last;i++) profile[i] = profile[first-1] + (profile[last]-profile[first-1])*(distances[i]-distances[first-1])/span
      }
      start = end + 1
    }
  }
  let gain = 0, loss = 0
  let pivot = profile[0], extreme = pivot, direction = 0
  const addChange = (delta: number) => { gain += Math.max(0, delta); loss += Math.max(0, -delta) }
  // A 3 m vertical threshold filters terrain-model oscillations while
  // retaining the profile's exact endpoint height difference.
  for (let i = 1; i < profile.length; i++) {
    const height = profile[i]
    if (direction === 0) {
      if (Math.abs(height - pivot) >= 3) { direction = Math.sign(height - pivot); extreme = height }
    } else if ((height - extreme) * direction > 0) extreme = height
    else if ((extreme - height) * direction >= 3) {
      addChange(extreme - pivot)
      pivot = extreme
      extreme = height
      direction = -direction
    }
  }
  if (profile.length) {
    addChange(extreme - pivot)
    addChange(profile.at(-1)! - extreme)
  }
  return { profile, gain: Math.round(gain), loss: Math.round(loss) }
}
