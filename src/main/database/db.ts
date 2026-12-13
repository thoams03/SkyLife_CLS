import { createRequire } from 'module'
import { app, dialog } from 'electron'
import { join, resolve } from 'path'
import { mkdirSync, existsSync, readFileSync, writeFileSync, renameSync, unlinkSync } from 'fs'
import { SCHEMA } from './schema'
import { resolveDataFolder, backupDatabase, newestBackup } from './safety'
import { importCsvData, refreshOurAirports, availableReferenceVersion, useDownloadedData, loadRestrictedAirports, loadCustomsAirports } from '../services/csvImport'

const require = createRequire(import.meta.url)

function configPath(): string {
  return join(app.getPath('userData'), 'skylife-config.json')
}

function readConfig(): Record<string, string> {
  try {
    const raw = readFileSync(configPath(), 'utf-8')
    return JSON.parse(raw) as Record<string, string>
  } catch {
    return {}
  }
}

export function saveDataFolderConfig(folderPath: string): void {
  const cfg = readConfig()
  cfg.dataFolder = folderPath
  mkdirSync(app.getPath('userData'), { recursive: true })
  writeFileSync(configPath(), JSON.stringify(cfg, null, 2))
}

let db: SkyDB | null = null

const SAVE_DEBOUNCE_MS = 750

class SqlJsEngine {
  private db: any
  private path: string
  private dirty = false
  private inTransaction = false
  private saveTimer: NodeJS.Timeout | null = null
  private pragmas: string[] = []
  private saveFailed = false

  constructor(dbInstance: any, path: string) {
    this.db = dbInstance
    this.path = path
  }
  private markDirty(): void {
    this.dirty = true
    if (this.inTransaction || this.saveTimer) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      this.save()
    }, SAVE_DEBOUNCE_MS)
  }
  exec(sql: string): void {
    this.db.exec(sql)
    this.markDirty()
  }
  run(sql: string, params: unknown[] = []): void {
    this.db.run(sql, params)
    this.markDirty()
  }
  get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T | undefined {
    const stmt = this.db.prepare(sql)
    if (params.length) stmt.bind(params)
    if (stmt.step()) {
      const row = stmt.getAsObject() as unknown as T
      stmt.free()
      return row
    }
    stmt.free()
    return undefined
  }
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[] {
    const stmt = this.db.prepare(sql)
    if (params.length) stmt.bind(params)
    const rows: T[] = []
    while (stmt.step()) rows.push(stmt.getAsObject() as unknown as T)
    stmt.free()
    return rows
  }
  transaction<R>(fn: () => R): () => R {
    return () => {
      if (this.inTransaction) return fn()
      this.inTransaction = true
      this.db.run('BEGIN TRANSACTION')
      try {
        const res = fn()
        this.db.run('COMMIT')
        this.inTransaction = false
        this.save()
        return res
      } catch (e) {
        try { this.db.run('ROLLBACK') } catch {}
        this.inTransaction = false
        throw e
      }
    }
  }
  pragma(setting: string): void {
    this.db.run(`PRAGMA ${setting}`)
    if (setting.includes('=')) this.pragmas.push(setting)
  }
  save(): void {
    if (this.inTransaction) return
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null }
    if (!this.dirty) return
    const tmpPath = `${this.path}.tmp`
    try {
      const data = this.db.export()
      for (const p of this.pragmas) this.db.run(`PRAGMA ${p}`)
      const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
      writeFileSync(tmpPath, buf)
      try {
        renameSync(tmpPath, this.path)
      } catch {
        writeFileSync(this.path, buf)
        try { unlinkSync(tmpPath) } catch {}
      }
      this.dirty = false
      this.saveFailed = false
    } catch (e) {
      console.warn('[DB] SqlJs save error:', e)
      if (this.saveFailed) return
      this.saveFailed = true
      dialog.showErrorBox('SkyLife could not save your career',
        `${(e as Error).message}\n\nCheck that the drive is connected and has free space. ` +
        `Recent progress is only in memory until a save succeeds.\n\n${this.path}`)
    }
  }
  moveTo(newPath: string): void {
    const oldPath = this.path
    this.path = newPath
    this.dirty = true
    this.save()
    if (this.dirty) {
      this.path = oldPath
      throw new Error(`Failed to write database to ${newPath}`)
    }
  }
  close(): void {
    this.save()
    try { this.db.close() } catch {}
  }
}

export class SkyDB {
  private _engine: SqlJsEngine
  private _path: string

  constructor(engine: SqlJsEngine, path: string) {
    this._engine = engine
    this._path = path
  }

  exec(sql: string): void { this._engine.exec(sql) }
  run(sql: string, params: unknown[] = []): void { this._engine.run(sql, params) }
  get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T | undefined {
    return this._engine.get<T>(sql, ...params)
  }
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[] {
    return this._engine.all<T>(sql, ...params)
  }
  transaction<R>(fn: () => R): () => R { return this._engine.transaction(fn) }
  pragma(setting: string): void { this._engine.pragma(setting) }
  get dbPath(): string { return this._path }
  moveTo(newPath: string): void {
    if (resolve(newPath).toLowerCase() === resolve(this._path).toLowerCase()) return
    this._engine.moveTo(newPath)
    this._path = newPath
  }
  save(): void { this._engine.save() }
  close(): void { this._engine.close() }
}

export function getDb(): SkyDB {
  if (!db) throw new Error('Database not initialized')
  return db
}

export async function initializeDatabase(onSetup?: (message: string) => Promise<void>): Promise<void> {
  const cfg = readConfig()
  
  const defaultDataPath = app.isPackaged 
    ? app.getPath('userData')
    : join(app.getAppPath(), 'data')

  const configured = !app.isPackaged && cfg.dataFolder?.includes('SkyLife Releases') ? undefined : cfg.dataFolder
  let dataPath: string
  try { dataPath = resolveDataFolder(configured, defaultDataPath) } catch (e) {
    throw new Error(`${(e as Error).message}\n\nReconnect the drive or move the folder back. To start over, delete ${configPath()}`)
  }
  mkdirSync(dataPath, { recursive: true })
  useDownloadedData(join(dataPath, 'reference'))

  const dbPath = join(dataPath, 'skylife.db')
  console.log('[DB] Opening database at:', dbPath)

  const wasmPath = app.isPackaged
    ? join(process.resourcesPath, 'sql-wasm.wasm')
    : join(app.getAppPath(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm')

  const initSqlJs = require('sql.js')
  const SQL = await initSqlJs({ locateFile: () => wasmPath })

  let rawDb: any
  if (existsSync(dbPath)) {
    const file = readFileSync(dbPath)
    try {
      if (!file.length) throw new Error('the file is empty')
      rawDb = new SQL.Database(file)
      const check = rawDb.exec('PRAGMA quick_check')[0]?.values[0]?.[0]
      if (check !== 'ok') throw new Error(String(check))
    } catch (e) {
      const bak = newestBackup(dbPath)
      throw new Error(`${dbPath} is damaged (${(e as Error).message}).` +
        (bak ? `\n\nTo recover, rename it and copy this backup to skylife.db:\n${bak}` : ''))
    }
    try { backupDatabase(dbPath) } catch (e) { console.warn('[DB] Backup failed:', e) }
    console.log('[DB] Loaded existing SQLite database successfully with sql.js WASM')
  } else {
    rawDb = new SQL.Database()
    console.log('[DB] Created new SQLite database successfully with sql.js WASM')
  }
  const engine = new SqlJsEngine(rawDb, dbPath)

  db = new SkyDB(engine, dbPath)
  db.pragma('foreign_keys = ON')
  db.exec(SCHEMA)

  const logbookCols = db.all<{name: string}>('PRAGMA table_info(logbook)').map(c => c.name)
  if (!logbookCols.includes('landing_vs_fpm')) db.exec('ALTER TABLE logbook ADD COLUMN landing_vs_fpm INTEGER')
  if (!logbookCols.includes('landing_g_force')) db.exec('ALTER TABLE logbook ADD COLUMN landing_g_force REAL')
  if (!logbookCols.includes('pax_manifest')) db.exec('ALTER TABLE logbook ADD COLUMN pax_manifest TEXT')
  if (!logbookCols.includes('notes')) db.exec('ALTER TABLE logbook ADD COLUMN notes TEXT')
  if (!logbookCols.includes('client_rating')) db.exec('ALTER TABLE logbook ADD COLUMN client_rating REAL')
  if (!logbookCols.includes('sim_guard_warning')) db.exec('ALTER TABLE logbook ADD COLUMN sim_guard_warning TEXT')
  if (!logbookCols.includes('dep_fbo')) db.exec('ALTER TABLE logbook ADD COLUMN dep_fbo TEXT')
  if (!logbookCols.includes('arr_fbo')) db.exec('ALTER TABLE logbook ADD COLUMN arr_fbo TEXT')
  if (!logbookCols.includes('mission_type')) {
    db.exec('ALTER TABLE logbook ADD COLUMN mission_type TEXT')
    db.exec('UPDATE logbook SET mission_type = (SELECT m.mission_type FROM missions m WHERE m.id = logbook.mission_id) WHERE mission_id IS NOT NULL')
  }
  if (!logbookCols.includes('punctuality_score')) {
    db.exec('ALTER TABLE logbook ADD COLUMN punctuality_score REAL')
    db.exec(`
      UPDATE logbook SET punctuality_score = COALESCE((
        SELECT CASE
          WHEN m.estimated_block_time_min IS NULL OR m.estimated_block_time_min <= 0 THEN 90
          WHEN abs(logbook.block_time_min - m.estimated_block_time_min) <= 15 THEN 100
          WHEN abs(logbook.block_time_min - m.estimated_block_time_min) <= 30 THEN 80
          WHEN abs(logbook.block_time_min - m.estimated_block_time_min) <= 45 THEN 60
          ELSE 40 END
        FROM missions m WHERE m.id = logbook.mission_id
      ), 90)
    `)
  }
  db.exec("UPDATE logbook SET client_name = NULL WHERE client_name = 'SkyLife Tech Ops'")
  db.exec("UPDATE missions SET client_name = NULL WHERE client_name = 'SkyLife Tech Ops'")
  db.exec("DELETE FROM clients WHERE first_name = 'SkyLife' AND last_name = 'Tech Ops'")

  const fleetCols = db.all<{name: string}>('PRAGMA table_info(fleet)').map(c => c.name)
  if (!fleetCols.includes('hours_since_maint')) {
    db.exec('ALTER TABLE fleet ADD COLUMN hours_since_maint REAL NOT NULL DEFAULT 0')
    db.exec('UPDATE fleet SET hours_since_maint = total_hours')
  }
  if (!fleetCols.includes('sim_clock')) db.exec('ALTER TABLE fleet ADD COLUMN sim_clock TEXT')

  const clientCols = db.all<{name: string}>('PRAGMA table_info(clients)').map(c => c.name)
  if (!clientCols.includes('date_of_birth')) db.exec('ALTER TABLE clients ADD COLUMN date_of_birth TEXT')

  const careerCols = db.all<{name: string}>('PRAGMA table_info(careers)').map(c => c.name)
  if (!careerCols.includes('home_base')) {
    db.exec('ALTER TABLE careers ADD COLUMN home_base TEXT')
  }
  db.exec(`
    UPDATE careers
    SET home_base = (
      SELECT departure_icao FROM logbook
      WHERE career_id = careers.id
      ORDER BY id ASC LIMIT 1
    )
    WHERE home_base IS NULL
      AND EXISTS (SELECT 1 FROM logbook WHERE career_id = careers.id)
  `)
  if (!clientCols.includes('satisfaction_score')) db.exec('ALTER TABLE clients ADD COLUMN satisfaction_score REAL DEFAULT 95.0')
  if (!clientCols.includes('archetype')) db.exec("ALTER TABLE clients ADD COLUMN archetype TEXT DEFAULT 'Executive'")
  if (!clientCols.includes('referred_by_id')) db.exec('ALTER TABLE clients ADD COLUMN referred_by_id INTEGER')

  const missionCols = db.all<{name: string}>('PRAGMA table_info(missions)').map(c => c.name)
  if (!missionCols.includes('tour_id')) db.exec('ALTER TABLE missions ADD COLUMN tour_id TEXT')
  if (!missionCols.includes('leg_number')) db.exec('ALTER TABLE missions ADD COLUMN leg_number INTEGER DEFAULT 1')
  if (!missionCols.includes('total_tour_legs')) db.exec('ALTER TABLE missions ADD COLUMN total_tour_legs INTEGER DEFAULT 1')
  if (!missionCols.includes('dep_window_start')) db.exec('ALTER TABLE missions ADD COLUMN dep_window_start TEXT')
  if (!missionCols.includes('dep_lead_min')) db.exec('ALTER TABLE missions ADD COLUMN dep_lead_min INTEGER')
  if (!missionCols.includes('dep_window_min')) db.exec('ALTER TABLE missions ADD COLUMN dep_window_min INTEGER')

  db.exec(`
    UPDATE fleet
    SET aog_reason =
      SUBSTR(aog_reason, 1, INSTR(aog_reason, ' — ') - 1)
      || ' ('
      || SUBSTR(aog_reason, INSTR(aog_reason, ' — ') + 4)
      || ')'
    WHERE aog_reason LIKE '% — %'
  `)

  const importCheck = db.get<{ count: number }>(
    "SELECT COUNT(*) as count FROM import_log WHERE table_name = 'airports'"
  )

  const bundledVersion = availableReferenceVersion()
  const importedVersion = db.get<{ value: string }>(
    "SELECT value FROM settings WHERE key = 'referenceDataVersion' AND career_id = 0"
  )?.value ?? null
  if (!importCheck || importCheck.count === 0) {
    console.log('[DB] First run — importing reference CSV data...')
    await onSetup?.('Setting up airport data. This only happens once.')
    await importCsvData(db)
    console.log('[DB] CSV import complete')
  } else if (bundledVersion && bundledVersion > (importedVersion ?? '')) {
    await onSetup?.('Updating airport data.')
    console.log(`[DB] Refreshing OurAirports data (${importedVersion ?? 'original'} -> ${bundledVersion})...`)
    refreshOurAirports(db)
    console.log('[DB] OurAirports refresh complete')
  } else {
    console.log('[DB] Reference data up to date')
  }
  loadRestrictedAirports(db)
  loadCustomsAirports(db)
  if (bundledVersion && bundledVersion > (importedVersion ?? '')) {
    db.run(
      `INSERT INTO settings (key, career_id, value, updated_at) VALUES ('referenceDataVersion', 0, ?, datetime('now'))
       ON CONFLICT(key, career_id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [bundledVersion]
    )
  }
  db.save()

  app.on('before-quit', () => db?.save())
  app.on('quit', () => db?.close())
}


