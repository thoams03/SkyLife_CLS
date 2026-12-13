import { app } from 'electron'
import { syncRestrictedAirports, type RestrictedList } from './routeRules'
import { referenceVersion } from './referenceData'
import { join } from 'path'
import { createHash } from 'crypto'
import { existsSync, readFileSync } from 'fs'
import Papa from 'papaparse'
import type { SkyDB } from '../database/db'

function getDataPath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'data')
    : join(app.getAppPath(), 'data')
}

let downloadedDir: string | null = null
export function useDownloadedData(dir: string): void { downloadedDir = dir }
function ourAirportsDir(): string {
  const bundled = getDataPath()
  const mine = downloadedDir && referenceVersion(downloadedDir)
  return mine && mine >= (referenceVersion(bundled) ?? '') ? downloadedDir! : bundled
}

const int = (v: string): number | null => { const n = parseInt(v); return Number.isNaN(n) ? null : n }
const flt = (v: string): number | null => { const n = parseFloat(v); return Number.isNaN(n) ? null : n }

function parseCsv(fp: string): Record<string, string>[] {
  const content = readFileSync(fp, 'utf-8')
  const result = Papa.parse<Record<string, string>>(content, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim()
  })
  return result.data
}

function logImport(db: SkyDB, table: string, count: number) {
  db.run("INSERT INTO import_log (table_name, record_count) VALUES (?, ?)", [table, count])
  console.log(`[CSV] ${table}: ${count} rows`)
}

export async function importCsvData(db: SkyDB): Promise<void> {
  const dp = ourAirportsDir()
  db.transaction(() => {
    importAirports(db, join(dp, 'airports.csv'))
    importRunways(db, join(dp, 'runways.csv'))
    importCountries(db, join(dp, 'countries.csv'))
    importRegions(db, join(dp, 'regions.csv'))
  })()
}

export function loadCustomsAirports(db: SkyDB): void {
  const dp = getDataPath()
  for (const [load, file] of [
    [importCbpAirports, 'CBP_AIRPORTS.csv'],
    [importCbsaAirports, 'CBSA_AIRPORTS.csv'],
    [importEuCustomsAirports, 'airports_customs_eu.json'],
  ] as const) {
    try {
      load(db, join(dp, file))
    } catch (e) {
      console.warn(`[CSV] Failed loading ${file}:`, e)
    }
  }
}

export function loadRestrictedAirports(db: SkyDB): void {
  const fp = join(getDataPath(), 'restricted_airports.json')
  if (!existsSync(fp)) return
  try {
    const json = readFileSync(fp, 'utf-8')
    const stamp = `${createHash('sha1').update(json).digest('hex')} ${availableReferenceVersion() ?? ''}`
    const built = db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'restrictedListStamp' AND career_id = 0")?.value
    if (built === stamp && db.get('SELECT 1 FROM restricted_airports LIMIT 1')) return
    const n = syncRestrictedAirports(db, JSON.parse(json) as RestrictedList)
    db.run("INSERT OR REPLACE INTO settings (key, career_id, value, updated_at) VALUES ('restrictedListStamp', 0, ?, datetime('now'))", [stamp])
    console.log(`[CSV] restricted_airports: ${n} military fields`)
  } catch (e) {
    console.warn('[CSV] Failed loading restricted_airports.json:', e)
  }
}

function importEuCustomsAirports(db: SkyDB, fp: string) {
  if (!existsSync(fp)) return
  const parsed = JSON.parse(readFileSync(fp, 'utf-8')) as { airports?: { icao: string }[] }
  const codes = (parsed.airports ?? []).map(a => a.icao).filter(Boolean)
  if (!codes.length) return
  db.transaction(() => {
    db.run('DELETE FROM eu_customs_airports')
    for (const code of codes) db.run('INSERT OR REPLACE INTO eu_customs_airports (airport_code) VALUES (?)', [code])
  })()
}


export const availableReferenceVersion = (): string | null => referenceVersion(ourAirportsDir())

export function refreshSteps(db: SkyDB): [string, () => void][] {
  const dp = ourAirportsDir()
  return [
    ['airports', () => {
      const seen = importAirports(db, join(dp, 'airports.csv'))
      if (!seen.length) return
      db.exec('CREATE TEMP TABLE IF NOT EXISTS refreshed_airport_ids (id INTEGER PRIMARY KEY)')
      db.exec('DELETE FROM refreshed_airport_ids')
      for (const id of seen) db.run('INSERT OR IGNORE INTO refreshed_airport_ids (id) VALUES (?)', [id])
      db.run("UPDATE airports SET type = 'closed' WHERE id NOT IN (SELECT id FROM refreshed_airport_ids) AND type != 'closed'")
      db.exec('DROP TABLE refreshed_airport_ids')
    }],
    ['runways', () => {
      if (!existsSync(join(dp, 'runways.csv'))) return
      db.run('DELETE FROM runways')
      importRunways(db, join(dp, 'runways.csv'))
    }],
    ['countries', () => importCountries(db, join(dp, 'countries.csv'))],
    ['regions', () => importRegions(db, join(dp, 'regions.csv'))],
  ]
}

export function refreshOurAirports(db: SkyDB): void {
  db.transaction(() => {
    for (const [, run] of refreshSteps(db)) run()
  })()
}

function importAirports(db: SkyDB, fp: string): number[] {
  if (!existsSync(fp)) { console.warn('[CSV] airports.csv not found at:', fp); return [] }
  const rows = parseCsv(fp)
  const ids: number[] = []
  db.transaction(() => {
    for (const r of rows) {
      db.run(
        `INSERT OR REPLACE INTO airports
         (id, ident, type, name, latitude_deg, longitude_deg, elevation_ft,
          continent, iso_country, iso_region, municipality, scheduled_service,
          icao_code, iata_code, gps_code, local_code)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          int(r.id), r.ident, r.type, r.name,
          flt(r.latitude_deg), flt(r.longitude_deg),
          int(r.elevation_ft),
          r.continent || null, r.iso_country || null, r.iso_region || null,
          r.municipality || null, r.scheduled_service || null,
          r.icao_code || null, r.iata_code || null, r.gps_code || null, r.local_code || null
        ]
      )
      const id = parseInt(r.id)
      if (id) ids.push(id)
    }
  })()
  logImport(db, 'airports', rows.length)
  return ids
}

function importRunways(db: SkyDB, fp: string) {
  if (!existsSync(fp)) return
  const rows = parseCsv(fp)
  db.transaction(() => {
    for (const r of rows) {
      db.run(
        `INSERT OR REPLACE INTO runways
         (id, airport_ref, airport_ident, length_ft, width_ft, surface, lighted, closed,
          le_ident, le_latitude_deg, le_longitude_deg, le_elevation_ft, le_heading_degT, le_displaced_threshold_ft,
          he_ident, he_latitude_deg, he_longitude_deg, he_elevation_ft, he_heading_degT, he_displaced_threshold_ft)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          int(r.id), int(r.airport_ref), r.airport_ident,
          int(r.length_ft), int(r.width_ft), r.surface || null,
          parseInt(r.lighted) || 0, parseInt(r.closed) || 0,
          r.le_ident || null, flt(r.le_latitude_deg), flt(r.le_longitude_deg),
          int(r.le_elevation_ft), flt(r.le_heading_degT), int(r.le_displaced_threshold_ft),
          r.he_ident || null, flt(r.he_latitude_deg), flt(r.he_longitude_deg),
          int(r.he_elevation_ft), flt(r.he_heading_degT), int(r.he_displaced_threshold_ft)
        ]
      )
    }
  })()
  logImport(db, 'runways', rows.length)
}

function importCountries(db: SkyDB, fp: string) {
  if (!existsSync(fp)) return
  const rows = parseCsv(fp)
  db.transaction(() => {
    for (const r of rows) {
      db.run(
        "INSERT OR REPLACE INTO countries (id, code, name, continent, wikipedia_link, keywords) VALUES (?,?,?,?,?,?)",
        [int(r.id), r.code, r.name, r.continent || null, r.wikipedia_link || null, r.keywords || null]
      )
    }
  })()
  logImport(db, 'countries', rows.length)
}

function importRegions(db: SkyDB, fp: string) {
  if (!existsSync(fp)) return
  const rows = parseCsv(fp)
  db.transaction(() => {
    for (const r of rows) {
      db.run(
        "INSERT OR REPLACE INTO regions (id, code, local_code, name, continent, iso_country, wikipedia_link, keywords) VALUES (?,?,?,?,?,?,?,?)",
        [int(r.id), r.code, r.local_code || null, r.name, r.continent || null, r.iso_country || null, r.wikipedia_link || null, r.keywords || null]
      )
    }
  })()
  logImport(db, 'regions', rows.length)
}

function importCbpAirports(db: SkyDB, fp: string) {
  if (!existsSync(fp)) return
  const code = (r: Record<string, string>) => (r['Airport Code'] || '').trim().replace(/\s+/g, '')
  const rows = parseCsv(fp).filter(code)
  if (!rows.length) return
  db.transaction(() => {
    db.run('DELETE FROM cbp_airports')
    for (const r of rows) {
      db.run(
        "INSERT OR REPLACE INTO cbp_airports (airport_code, description, city, state, usda) VALUES (?,?,?,?,?)",
        [code(r), (r['Description of Airport'] || '').trim(), (r['City Name'] || '').trim(),
         (r['State'] || '').trim(), r['USDA']?.toLowerCase() === 'yes' ? 1 : 0]
      )
    }
  })()
}

function importCbsaAirports(db: SkyDB, fp: string) {
  if (!existsSync(fp)) return
  const codes = parseCsv(fp).map(r => (r['Airport Code'] || '').trim()).filter(c => c && c !== 'Airport Code')
  if (!codes.length) return
  db.transaction(() => {
    db.run('DELETE FROM cbsa_airports')
    for (const c of codes) db.run("INSERT OR REPLACE INTO cbsa_airports (airport_code) VALUES (?)", [c])
  })()
}
