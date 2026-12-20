import { DatabaseSync } from 'node:sqlite'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import { resolve } from 'node:path'
import { loadEnvFile } from 'node:process'

// Generate the compact, read-only road attributes required by the serverless
// routing adapter. Full official GeoPackages contain additional route layers.
const directory = resolve('routing-assets')
// npm prebuild runs before Next.js has loaded its production environment.
try { loadEnvFile('.env.production') } catch (error) { if (error.code !== 'ENOENT') throw error }
if (process.env.ROUTING_PROVIDER !== 'ors' && !process.argv.includes('--force')) process.exit(0)
await mkdir(directory, { recursive: true })
for (const kind of ['veloland', 'mountainbikeland']) {
  const target = resolve(directory, `${kind}.gpkg`)
  const source = resolve(process.env.ROUTING_SWISS_DATA_DIR || '.data/routing-swiss', `${kind}.gpkg`)
  const downloaded = `${target}.download`
  const temporary = `${target}.tmp`
  try {
    let input = source
    if (!await stat(input).then(s => s.isFile()).catch(() => false)) {
      const response = await fetch(`https://data.geo.admin.ch/ch.astra.${kind}/${kind}/${kind}_2056.gpkg`, { signal: AbortSignal.timeout(180_000) })
      if (!response.ok || !response.body) throw new Error(`${kind} HTTP ${response.status}`)
      await pipeline(Readable.fromWeb(response.body), createWriteStream(downloaded))
      input = downloaded
    }
    await rm(temporary, { force: true })
    const db = new DatabaseSync(temporary)
    try {
      db.prepare('ATTACH DATABASE ? AS original').run(input)
      const metadata = db.prepare("SELECT last_change FROM original.gpkg_contents WHERE table_name='Weg'").get()
      const crs = db.prepare("SELECT srs_id FROM original.gpkg_geometry_columns WHERE table_name='Weg'").get()
      if (!metadata?.last_change || crs?.srs_id !== 2056) throw new Error('Invalid network source')
      db.exec(`CREATE TABLE Weg (fid INTEGER PRIMARY KEY, geom BLOB NOT NULL, BelagTLM TEXT, IsSTrail INTEGER, VerkehrM TEXT);
        CREATE VIRTUAL TABLE rtree_Weg_geom USING rtree(id, minx, maxx, miny, maxy);
        CREATE TABLE gpkg_contents (table_name TEXT PRIMARY KEY, last_change TEXT NOT NULL);
        INSERT INTO Weg SELECT fid, geom, BelagTLM, IsSTrail, VerkehrM FROM original.Weg;
        INSERT INTO rtree_Weg_geom SELECT id, minx, maxx, miny, maxy FROM original.rtree_Weg_geom;
        INSERT INTO gpkg_contents SELECT table_name, last_change FROM original.gpkg_contents WHERE table_name='Weg';`)
      const count = db.prepare('SELECT COUNT(*) AS total FROM Weg').get().total
      if (!count || db.prepare('SELECT COUNT(*) AS total FROM rtree_Weg_geom').get().total !== count) throw new Error('Incomplete indexed network')
      console.log(`${kind}: ${count} indexed paths, ${metadata.last_change}`)
    } finally { db.close() }
    await rename(temporary, target)
  } finally {
    await rm(downloaded, { force: true }); await rm(temporary, { force: true })
  }
}
