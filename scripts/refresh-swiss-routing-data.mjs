import { mkdir, rename, writeFile, stat } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
const directory = resolve(process.env.ROUTING_SWISS_DATA_DIR || '.data/routing-swiss')
await mkdir(directory, { recursive: true })
const feedBase = 'https://data.geo.admin.ch/'
for (const kind of ['veloland', 'mountainbikeland']) {
  const layer = `ch.astra.${kind}-sperrungen_umleitungen`
  const response = await fetch(`${feedBase}${layer}/json/4326/${layer}.json`, { signal: AbortSignal.timeout(30_000) })
  if (!response.ok) throw new Error(`Closure feed HTTP ${response.status}`)
  const body = await response.json()
  if (body.type !== 'FeatureCollection' || !Array.isArray(body.features) || body.features.some(feature => !feature.geometry || !feature.properties)) throw new Error('Invalid closure feed')
  const file = resolve(directory, kind + '-closures.json')
  await writeFile(file + '.tmp', JSON.stringify(body))
  await rename(file + '.tmp', file)
  console.log(kind, body.features.length, 'closure and detour features')
  if (!process.argv.includes('--networks')) continue
  const gpkg = resolve(directory, kind + '.gpkg')
  const download = await fetch(`${feedBase}ch.astra.${kind}/${kind}/${kind}_2056.gpkg`, { signal: AbortSignal.timeout(180_000) })
  if (!download.ok || !download.body) throw new Error(`Network HTTP ${download.status}`)
  await pipeline(Readable.fromWeb(download.body), createWriteStream(gpkg + '.tmp'))
  if ((await stat(gpkg + '.tmp')).size < 100_000) throw new Error('Incomplete GeoPackage')
  const db = new DatabaseSync(gpkg + '.tmp', { readOnly: true })
  try {
    if (!db.prepare('SELECT COUNT(*) AS count FROM Weg').get().count) throw new Error('Empty network')
    const metadata = db.prepare("SELECT srs_id FROM gpkg_geometry_columns WHERE table_name='Weg'").get()
    if (metadata?.srs_id !== 2056) throw new Error('Unexpected coordinate reference system')
  } finally { db.close() }
  await rename(gpkg + '.tmp', gpkg)
  console.log(kind, 'network refreshed')
}
