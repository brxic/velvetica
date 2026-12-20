// Bounded pilot on two reference routes. Proximity estimates are exploratory;
// nearby roads at crossings or on different levels can produce false matches.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { distanceKm } from '../src/lib/routing/round-trip-quality.ts'
const output = new URL('../.data/routing-benchmark/swiss-data/', import.meta.url)
await mkdir(output, { recursive: true })
const layers = ['ch.astra.veloland', 'ch.astra.veloland-sperrungen_umleitungen', 'ch.swisstopo.swisstlm3d-strassen']
const checkedAt = new Date().toISOString()
async function identify(layer, bbox) {
  const url = new URL('https://api3.geo.admin.ch/rest/services/api/MapServer/identify')
  url.search = new URLSearchParams({ geometry: bbox.join(','), geometryType: 'esriGeometryEnvelope', sr: '4326', layers: 'all:' + layer, mapExtent: bbox.join(','), imageDisplay: '1000,1000,96', tolerance: '0', returnGeometry: 'true', geometryFormat: 'geojson', lang: 'de' })
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return (await response.json()).results ?? []
}
const results = []
for (const [id, bbox] of [
  ['jura-road-one-way-road', [7.22,47.29,7.36,47.38]],
  ['bern-city-one-way-city', [7.43,46.93,7.48,46.96]],
]) {
  const route = JSON.parse(await readFile(new URL(`../.data/routing-qa-release/${id}.json`, import.meta.url), 'utf8'))
  const coordinates = route.geometry.coordinates
  for (const layer of layers) {
    try {
      // The roads layer can return many features; this is a source response audit,
      // not an attempt to download its entire nationwide vector dataset.
      const area = layer.endsWith('strassen') ? [coordinates[0][0]-.001, coordinates[0][1]-.001, coordinates[0][0]+.001, coordinates[0][1]+.001] : bbox
      const features = await identify(layer, area)
      await writeFile(new URL(`${id}-${layer}.json`, output), JSON.stringify({ checkedAt, area, features }))
      const properties = [...new Set(features.flatMap(feature => Object.keys(feature.properties ?? {})))]
      const lines = features.flatMap(feature => feature.geometry?.type === 'LineString' ? [feature.geometry.coordinates] : feature.geometry?.type === 'MultiLineString' ? feature.geometry.coordinates : [])
      // Vertex proximity is a conservative, reproducible preliminary indicator.
      let nearbyKm = 0
      if (layer === layers[0]) for (let i=1; i<coordinates.length; i++) {
        const a = coordinates[i-1], b = coordinates[i], midpoint = [(a[0]+b[0])/2,(a[1]+b[1])/2]
        const sx = 111195 * Math.cos(midpoint[1] * Math.PI / 180)
        const close = lines.some(line => line.some((end, j) => {
          if (!j) return false
          const start = line[j-1], x = (start[0]-midpoint[0])*sx, y=(start[1]-midpoint[1])*111195
          const dx=(end[0]-start[0])*sx, dy=(end[1]-start[1])*111195
          const t=Math.max(0,Math.min(1,-(x*dx+y*dy)/(dx*dx+dy*dy||1)))
          return Math.hypot(x+t*dx,y+t*dy)<=15
        }))
        if (close) nearbyKm += distanceKm(a,b)
      }
      results.push({ id, layer, featureCount: features.length, properties, nearbyKm: layer===layers[0] ? Number(nearbyKm.toFixed(3)) : undefined })
    } catch (error) { results.push({ id, layer, error:String(error) }) }
  }
}
await writeFile(new URL('report.json', output), JSON.stringify({ checkedAt, results }, null, 2))
console.log(JSON.stringify(results,null,2))
