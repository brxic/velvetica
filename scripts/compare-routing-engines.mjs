// Local comparison only. BRouter's segment snapshot may differ from the OSM PBF.
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { createRoundTripSeeds, evaluateRoundTrip, distanceKm, usableRoundTrip } from '../src/lib/routing/round-trip-quality.ts'
const refs = JSON.parse(await readFile(new URL('../test-fixtures/routing-reference-cases.json', import.meta.url), 'utf8'))
const output = new URL('../.data/routing-benchmark/results/', import.meta.url)
await mkdir(output, { recursive: true })
const engine = process.argv.find(arg => arg.startsWith('--engine='))?.slice(9)
if (!['brouter', 'graphhopper'].includes(engine)) throw new Error('Use --engine=brouter or --engine=graphhopper')
const requested = process.argv.find(arg => arg.startsWith('--case='))?.slice(7)
const brouterProfile = { road: 'fastbike-verylowtraffic', gravel: 'gravel', touring: 'trekking', city: 'trekking', mtb: 'mtb' }
async function route(points, profile, roundTripDistance, seed) {
  const url = new URL(engine === 'brouter' ? 'http://127.0.0.1:17777/brouter' : 'http://127.0.0.1:18989/route')
  if (engine === 'brouter') {
    url.searchParams.set('lonlats', points.map(point => point.join(',')).join('|'))
    url.searchParams.set('profile', brouterProfile[profile])
    url.searchParams.set('format', 'geojson')
  } else {
    for (const point of points) url.searchParams.append('point', [point[1], point[0]].join(','))
    url.searchParams.set('profile', profile)
    url.searchParams.set('points_encoded', 'false')
    url.searchParams.set('instructions', 'false')
    for (const detail of ['surface', 'road_class', 'smoothness', 'osm_way_id']) url.searchParams.append('details', detail)
    if (roundTripDistance) {
      url.searchParams.set('algorithm', 'round_trip')
      url.searchParams.set('round_trip.distance', String(roundTripDistance * 1000))
      url.searchParams.set('round_trip.seed', String(seed))
    }
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(40_000) })
  if (!response.ok) throw Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 250)}`)
  const data = await response.json()
  if (engine === 'brouter') {
    const feature = data.features[0], properties = feature.properties
    return { coordinates: feature.geometry.coordinates.map(point => point.slice(0, 2)), distanceKm: Number(properties['track-length']) / 1000, time: Number(properties['total-time']), metadata: properties.messages, version: properties.creator }
  }
  const path = data.paths[0]
  return { coordinates: path.points.coordinates.map(point => point.slice(0, 2)), distanceKm: path.distance / 1000, time: path.time / 1000, metadata: path.details, version: '11.1' }
}
const results = []
for (const ref of refs.filter(ref => !requested || ref.id === requested)) {
  for (const mode of ['one-way', 'round-trip']) {
    const id = `${ref.id}-${mode}-${ref.profile}`
    const started = performance.now()
    try {
      let candidate, quality
      if (mode === 'one-way') candidate = await route([ref.start, ref.end], ref.profile)
      else {
        const candidates = []
        const seeds = engine === 'brouter' ? [...createRoundTripSeeds(ref.start, ref.distanceKm, 1, 'petal'), ...createRoundTripSeeds(ref.start, ref.distanceKm, .65, 'petal')] : [0, 1, 2, 3, 4, 5]
        for (const seed of seeds) {
          try {
            const result = engine === 'brouter' ? await route([ref.start, ...seed.locations.map(location => [location.lon, location.lat]), ref.start], ref.profile) : await route([ref.start], ref.profile, ref.distanceKm, seed)
            const q = evaluateRoundTrip(result.coordinates, ref.start, result.distanceKm, ref.distanceKm)
            if (usableRoundTrip(q)) candidates.push({ ...result, quality: q })
          } catch (error) { console.debug(id, error.message) }
          if (candidates.some(entry => entry.quality.distanceDeviation <= .05 && entry.quality.repeatedShare <= .035)) break
        }
        candidates.sort((a, b) => a.quality.score - b.quality.score)
        candidate = candidates[0]
        if (!candidate) throw Error('No acceptable closed candidate')
        quality = candidate.quality
      }
      const endpoint = mode === 'one-way' ? ref.end : ref.start
      const endpointOffsetM = Math.round(distanceKm(candidate.coordinates.at(-1), endpoint) * 1000)
      const startOffsetM = Math.round(distanceKm(candidate.coordinates[0], ref.start) * 1000)
      if (endpointOffsetM > 500 || startOffsetM > 500) throw Error(`Off network: start ${startOffsetM} m, end ${endpointOffsetM} m`)
      const result = { id, distanceKm: candidate.distanceKm, target: mode === 'round-trip' ? ref.distanceKm : undefined, quality, endpointOffsetM, startOffsetM, durationMs: Math.round(performance.now() - started), version: candidate.version }
      results.push(result)
      await writeFile(new URL(`${engine}-${id}.json`, output), JSON.stringify(candidate))
      console.log(engine, id, candidate.distanceKm, quality ? Math.round(quality.repeatedShare*100) + '% repeat' : '', result.durationMs+'ms')
    } catch (error) { results.push({ id, error: error.message }); console.log(engine, id, error.message) }
  }
  await writeFile(new URL(`${engine}-report.json`, output), JSON.stringify({ engine, checkedAt: new Date().toISOString(), results }, null, 2))
}
