import { dirname, join } from 'path'
import { XPlaneConnector } from '../connectors/xplane'
import { SimConnectConnector } from '../connectors/simconnect'
import { flightTracker, type FlightStateBroadcast } from '../services/flightTracker'
import { ipcMain, app, BrowserWindow, shell, dialog } from 'electron'
import { is } from '@electron-toolkit/utils'
import darkIcon from '../../../build/icon.ico?asset'
import lightIcon from '../../../build/icon-light.ico?asset'
import { getDb, saveDataFolderConfig } from '../database/db'
import { generateMissions, saveMissions, loadOfferFilters, offerShortfall, estimateBlockMin, findFuelStop, nonstopLimitNm, customsFlag } from '../services/missionGen'
import { loadCompany, loadAllCompanies } from '../services/companyService'
import { fetchMetar, fetchTaf, fetchSigmetsAirmets, fetchWindsAloft, fetchNearestMetar } from '../services/weather'
import { initStationCache } from '../services/stationCache'
import { seedDemoData } from '../services/seedData'
import { simulateFleetTick } from '../services/fleetSimulator'
import { fetchSimbriefOFP, buildSimbriefUrl } from '../services/simbrief'
import { listFbos, getEditableFbos, saveUserFbos, resetUserFbos, USER_FBOS_FILE } from '../services/fbos'
import { haversineNm } from '../utils/geo'
import * as scenery from '../services/scenery'
import { planTrip, saveTrip, tripChain, setTripTail, dropStrandedLegs, placeSecondHalf, relinkSplitRepositions, type TripRequest } from '../services/tripPlanner'
import { referenceVersion, downloadReferenceData, REFERENCE_FILES } from '../services/referenceData'
import { refreshSteps, loadRestrictedAirports, useDownloadedData } from '../services/csvImport'
import { backfillLogbookFbos, completeFlightLogbook, scoreFlight, clientDobFromName } from '../services/logbook'
import { runStartupCleanup, runFleetRulesCleanup, syncCompanyFleets, dropUnofferedOffers } from '../database/startup'
import { inServiceArea } from '../services/routeRules'
import { drawDeparture, windowStart } from '../services/clientRating'
import { loadPendingSnapshot, startFlightSnapshots, getPendingSummary, resumeSnapshot, discardSnapshot, setActiveCareer, flightOwner } from '../services/flightSnapshot'

const LOGBOOK_LIST_COLUMNS = `id, career_id, mission_id, aircraft_type, tail_number, departure_icao, arrival_icao,
  out_time, off_time, on_time, in_time, block_time_min, flight_time_min, is_empty_leg, pax_count, client_name,
  mission_type, simbrief_ofp_id, dispatch_signed, dispatch_signed_at, notes, landing_vs_fpm, landing_g_force,
  pax_manifest, client_rating, punctuality_score, sim_guard_warning, dep_fbo, arr_fbo, created_at,
  (SELECT estimated_block_time_min FROM missions m WHERE m.id = logbook.mission_id AND m.career_id = logbook.career_id) AS planned_block_min,
  (SELECT estimated_dist_nm FROM missions m WHERE m.id = logbook.mission_id AND m.career_id = logbook.career_id) AS planned_dist_nm`

function splitMissionAt(missionId: number, careerId: number, stop: string, clearsAtStop: boolean): string | null {
  const db = getDb()
  const m = db.get<{
    career_id: number; mission_type: string; client_name: string | null; pax_count: number
    departure_icao: string; arrival_icao: string; aircraft_type: string; tail_number: string
    is_empty_leg: number; notes: string | null
  }>('SELECT * FROM missions WHERE id = ? AND career_id = ?', missionId, careerId)
  if (!m) return 'Mission not found'

  const pos = (ident: string) => db.get<{ latitude_deg: number; longitude_deg: number }>(
    'SELECT latitude_deg, longitude_deg FROM airports WHERE ident = ?', ident)
  const dep = pos(m.departure_icao), mid = pos(stop), arr = pos(m.arrival_icao)
  if (!dep || !mid || !arr) return 'Airport coordinates not found'

  const dist1 = Math.round(haversineNm(dep.latitude_deg, dep.longitude_deg, mid.latitude_deg, mid.longitude_deg))
  const dist2 = Math.round(haversineNm(mid.latitude_deg, mid.longitude_deg, arr.latitude_deg, arr.longitude_deg))
  const companyId = db.get<{ company_id: string }>('SELECT company_id FROM careers WHERE id = ?', careerId)?.company_id
  const category = (companyId ? loadCompany(companyId) : null)?.fleet.find(f => f.type === m.aircraft_type)?.category ?? ''

  db.transaction(() => {
    db.run(
      `UPDATE missions SET arrival_icao=?, estimated_dist_nm=?, estimated_block_time_min=?,
       fuel_stop_icao=NULL, requires_customs_stop=?, customs_stop_icao=NULL, notes=NULL WHERE id=?`,
      [stop, dist1, estimateBlockMin(dist1, category), customsFlag(db, m.departure_icao, stop), missionId]
    )
    db.run(
      `INSERT INTO missions
         (career_id, mission_type, status, client_name, pax_count,
          departure_icao, arrival_icao, aircraft_type, tail_number,
          estimated_dist_nm, estimated_block_time_min, requires_customs_stop,
          is_empty_leg, notes, accepted_at, generated_at, dep_window_min)
       VALUES (?,?,'accepted',?,?,  ?,?,  ?,?,  ?,?,?,  ?,?,datetime('now'),datetime('now'),0)`,
      [m.career_id, m.mission_type, m.client_name, m.pax_count,
       stop, m.arrival_icao, m.aircraft_type, m.tail_number,
       dist2, estimateBlockMin(dist2, category),
       clearsAtStop ? 0 : customsFlag(db, stop, m.arrival_icao),
       m.is_empty_leg, m.notes]
    )
    placeSecondHalf(db, missionId, db.get<{ id: number }>('SELECT last_insert_rowid() as id')!.id)
  })()
  return null
}

function simplifyTrack(json: string | null, maxPoints: number): [number, number][] {
  if (!json) return []
  let raw: unknown
  try { raw = JSON.parse(json) } catch { return [] }
  if (!Array.isArray(raw)) return []
  const pts = raw.filter((p): p is number[] =>
    Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && (p[0] !== 0 || p[1] !== 0))
  if (pts.length < 2) return []
  const step = Math.max(1, (pts.length - 1) / (maxPoints - 1))
  const out: [number, number][] = []
  for (let i = 0; i < pts.length - 1; i += step) out.push([pts[Math.floor(i)][0], pts[Math.floor(i)][1]])
  const last = pts[pts.length - 1]
  out.push([last[0], last[1]])
  return out
}

export function registerIpcHandlers(): void {
  initStationCache()

  try { backfillLogbookFbos() } catch (e) { console.warn('[logbook] FBO backfill failed:', (e as Error).message) }
  try { runStartupCleanup() } catch (e) { console.warn('[SkyLife] Startup migration:', e) }
  try { runFleetRulesCleanup() } catch (e) { console.warn('[SkyLife] Fleet rules cleanup:', e) }
  try { syncCompanyFleets() } catch (e) { console.warn('[SkyLife] Fleet sync:', e) }
  try { dropUnofferedOffers() } catch (e) { console.warn('[SkyLife] Offer types:', e) }
  try { relinkSplitRepositions(getDb()) } catch (e) { console.warn('[SkyLife] Split repair:', e) }
  try { dropStrandedLegs(getDb()) } catch (e) { console.warn('[SkyLife] Stranded legs:', e) }

  ipcMain.on('window:minimize', (e) => BrowserWindow.fromWebContents(e.sender)?.minimize())
  ipcMain.on('window:maximize', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    win?.isMaximized() ? win.unmaximize() : win?.maximize()
  })
  ipcMain.on('window:close', (e) => BrowserWindow.fromWebContents(e.sender)?.close())

  ipcMain.handle('company:list', () => loadAllCompanies())

  ipcMain.handle('career:list', () =>
    getDb().all('SELECT * FROM careers ORDER BY slot ASC')
  )

  ipcMain.handle('career:get', (_, slot: number) =>
    getDb().get('SELECT * FROM careers WHERE slot = ?', slot) ?? null
  )

  ipcMain.handle('career:create', (_, data: {
    slot: number; pilotName: string; companyId: string; companyName: string
    rank: string; aircraftType: string; currentBase: string; simbriefPilotId?: string
  }) => {
    if (data.slot < 1 || data.slot > 5) return { success: false, error: 'Invalid slot' }
    try {
      const db = getDb()
      db.transaction(() => {
        db.run(
          `INSERT INTO careers
           (slot, pilot_name, company_id, company_name, rank, current_aircraft_type, current_base, home_base, simbrief_pilot_id)
           VALUES (?,?,?,?,?,?,?,?,?)`,
          [data.slot, data.pilotName, data.companyId, data.companyName,
           data.rank, data.aircraftType, data.currentBase, data.currentBase, data.simbriefPilotId ?? null]
        )
        const company = loadCompany(data.companyId)
        const career = db.get<{ id: number }>('SELECT id FROM careers WHERE slot = ?', data.slot)
        if (company && career) {
          const bases = company.maintenanceBases?.map(b => b.icao) ?? []
          let tailIdx = 0
          for (const ft of company.fleet) {
            for (const tail of ft.tails) {
              const startBase = bases.length > 0 ? bases[tailIdx % bases.length] : data.currentBase
              tailIdx++
              db.run(
                `INSERT OR IGNORE INTO fleet (career_id, tail_number, aircraft_type, current_base, status)
                 VALUES (?,?,?,?,'available')`,
                [career.id, tail, ft.type, startBase]
              )
            }
          }
        }
        if (data.simbriefPilotId && career) {
          db.run(
            `INSERT INTO settings (key, career_id, value, updated_at)
             VALUES ('simbriefId', ?, ?, datetime('now'))
             ON CONFLICT(key, career_id)
             DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
            [career.id, data.simbriefPilotId]
          )
        }
      })()
      return { success: true }
    } catch (err) {
      console.error('[career:create] error:', err)
      return { success: false, error: String(err) }
    }
  })

  ipcMain.handle('career:delete', (_, slot: number) => {
    const db = getDb()
    const career = db.get<{ id: number }>('SELECT id FROM careers WHERE slot = ?', slot)
    if (!career) return { success: false }
    db.transaction(() => {
      db.run('DELETE FROM logbook WHERE career_id = ?', [career.id])
      db.run('DELETE FROM missions WHERE career_id = ?', [career.id])
      db.run('DELETE FROM fleet WHERE career_id = ?', [career.id])
      db.run('DELETE FROM fleet_history WHERE career_id = ?', [career.id])
      db.run('DELETE FROM clients WHERE career_id = ?', [career.id])
      db.run('DELETE FROM settings WHERE career_id = ?', [career.id])
      db.run('DELETE FROM careers WHERE id = ?', [career.id])
    })()
    return { success: true }
  })

  const setThemeIcon = (theme?: string) =>
    BrowserWindow.getAllWindows().forEach(w => w.setIcon?.(theme === 'light' ? lightIcon : darkIcon))
  setThemeIcon(getDb().get<{ value: string }>("SELECT value FROM settings WHERE key = 'theme' AND career_id = 0")?.value)

  ipcMain.handle('settings:get', (_, key: string, careerId?: number) => {
    const row = getDb().get<{ value: string }>(
      'SELECT value FROM settings WHERE key = ? AND career_id = ?',
      key, careerId ?? 0
    )
    return row?.value ?? null
  })

  ipcMain.handle('settings:set', (_, key: string, value: string, careerId?: number) => {
    getDb().run(
      `INSERT INTO settings (key, career_id, value, updated_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(key, career_id)
       DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [key, careerId ?? 0, value]
    )
    if (key === 'theme') setThemeIcon(value)
    return { success: true }
  })

  ipcMain.handle('airports:search', (_, query: string) => {
    const term = '%' + query.toUpperCase() + '%'
    return getDb().all(
      `SELECT ident, name, municipality, iso_country, latitude_deg, longitude_deg, elevation_ft, type
       FROM airports
       WHERE (UPPER(ident) LIKE ? OR UPPER(icao_code) LIKE ? OR UPPER(name) LIKE ? OR UPPER(municipality) LIKE ?)
         AND type NOT IN ('closed','heliport','seaplane_base')
       LIMIT 20`,
      term, term, term, term
    )
  })

  ipcMain.handle('airports:byIdent', (_, ident: string) =>
    getDb().get('SELECT * FROM airports WHERE ident = ? OR icao_code = ?', ident, ident) ?? null
  )

  ipcMain.handle('airports:runways', (_, ident: string) =>
    getDb().all('SELECT * FROM runways WHERE airport_ident = ? AND closed = 0', ident)
  )

  ipcMain.handle('airports:isCustoms', (_, ident: string) => {
    const db = getDb()
    return {
      isCBP: !!db.get('SELECT 1 as x FROM cbp_airports WHERE airport_code = ?', ident),
      isCBSA: !!db.get('SELECT 1 as x FROM cbsa_airports WHERE airport_code = ?', ident),
      isEU: !!db.get('SELECT 1 as x FROM eu_customs_airports WHERE airport_code = ?', ident)
    }
  })

  ipcMain.handle('logbook:list', (_, careerId: number, limit = 50, offset = 0) => {
    if (!getDb().get('SELECT id FROM careers WHERE id = ?', careerId)) return []
    return getDb().all(
      `SELECT ${LOGBOOK_LIST_COLUMNS} FROM logbook WHERE career_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      careerId, limit, offset
    )
  })

  ipcMain.handle('logbook:track', (_, id: number) =>
    getDb().get<{ flight_track: string | null }>('SELECT flight_track FROM logbook WHERE id = ?', id)?.flight_track ?? null
  )

  ipcMain.handle('logbook:profileStats', (_, careerId: number) => {
    const db = getDb()
    const landings = db.get<{ total: number; gradeSmooth: number; gradeFirm: number; gradeHard: number }>(
      `SELECT COUNT(*) as total,
              COALESCE(SUM(CASE WHEN landing_vs_fpm != 0 AND abs(landing_vs_fpm) <= 220 THEN 1 ELSE 0 END), 0) as gradeSmooth,
              COALESCE(SUM(CASE WHEN abs(landing_vs_fpm) > 220 AND abs(landing_vs_fpm) <= 360 THEN 1 ELSE 0 END), 0) as gradeFirm,
              COALESCE(SUM(CASE WHEN abs(landing_vs_fpm) > 360 THEN 1 ELSE 0 END), 0) as gradeHard
       FROM logbook WHERE career_id = ?`,
      careerId
    )
    const rows = db.all<{ id: number; departure_icao: string; arrival_icao: string; client_name: string | null; aircraft_type: string; created_at: string; flight_track: string | null }>(
      `SELECT id, departure_icao, arrival_icao, client_name, aircraft_type, created_at, flight_track
       FROM logbook WHERE career_id = ? ORDER BY created_at ASC, id ASC`,
      careerId
    )
    const visited = new Set<string>()
    const routes = rows.map(r => {
      if (r.departure_icao) visited.add(r.departure_icao)
      if (r.arrival_icao) visited.add(r.arrival_icao)
      const { flight_track, ...leg } = r
      return { ...leg, track: simplifyTrack(flight_track, 60) }
    })
    return {
      totalLegs: landings?.total ?? 0,
      gradeSmooth: landings?.gradeSmooth ?? 0,
      gradeFirm: landings?.gradeFirm ?? 0,
      gradeHard: landings?.gradeHard ?? 0,
      visitedAirports: [...visited],
      firstDeparture: rows[0]?.departure_icao ?? null,
      routes
    }
  })

  ipcMain.handle('logbook:updateNotes', (_, id: number, notes: string) => {
    getDb().run('UPDATE logbook SET notes = ? WHERE id = ?', [notes, id])
    return { success: true }
  })

  ipcMain.handle('logbook:personalBests', (_, careerId: number) => {
    const db = getDb()
    const smoothest = db.get<{ landing_vs_fpm: number }>(
      'SELECT landing_vs_fpm FROM logbook WHERE career_id = ? AND landing_vs_fpm IS NOT NULL AND landing_vs_fpm < 0 ORDER BY landing_vs_fpm DESC LIMIT 1',
      careerId
    )
    const longest = db.get<{ block_time_min: number }>(
      'SELECT block_time_min FROM logbook WHERE career_id = ? ORDER BY block_time_min DESC LIMIT 1',
      careerId
    )
    const legsCount = db.get<{ count: number }>(
      'SELECT COUNT(*) as count FROM logbook WHERE career_id = ?',
      careerId
    )
    const avgRatingRow = db.get<{ avg_rating: number }>(
      'SELECT AVG(client_rating) as avg_rating FROM logbook WHERE career_id = ? AND client_rating IS NOT NULL',
      careerId
    )

    return {
      smoothestVs: smoothest?.landing_vs_fpm ?? null,
      longestFlightMin: longest?.block_time_min ?? 0,
      totalLegs: legsCount?.count ?? 0,
      avgRating: avgRatingRow?.avg_rating ? Math.round(avgRatingRow.avg_rating * 10) / 10 : null
    }
  })

  ipcMain.handle('fbo:list', (_, icao: string) => listFbos(icao))
  ipcMain.handle('fbo:getEditable', (_, icao: string) => getEditableFbos(icao))
  ipcMain.handle('fbo:save', (_, icao: string, fbos: string[]) => saveUserFbos(icao, fbos))
  ipcMain.handle('fbo:reset', (_, icao: string) => resetUserFbos(icao))

  ipcMain.handle('clients:get', (_, careerId: number, clientName: string) => {
    const db = getDb()
    if (!db.get('SELECT id FROM careers WHERE id = ?', careerId)) return null
    const parts = clientName.trim().split(' ')
    const fn = parts[0], ln = parts.slice(1).join(' ')

    const stats = db.get<{ cnt: number; first_flown: string | null; last_flown: string | null; total_block: number }>(
      `SELECT count(*) as cnt, min(created_at) as first_flown, max(created_at) as last_flown,
              sum(COALESCE(block_time_min,0)) as total_block
       FROM logbook WHERE career_id = ? AND client_name = ?`,
      careerId, clientName
    )

    let client = db.get<Record<string,unknown>>(
      'SELECT * FROM clients WHERE career_id = ? AND first_name = ? AND last_name = ?',
      careerId, fn, ln
    )

    if (!client && stats && stats.cnt > 0) {
      db.run(
        `INSERT INTO clients (career_id,first_name,last_name,client_type,date_of_birth,total_flights,first_flown,last_flown)
         VALUES (?,?,?,'charter',?,?,?,?)`,
        [careerId, fn, ln, clientDobFromName(fn, ln), stats.cnt, stats.first_flown, stats.last_flown]
      )
      client = db.get('SELECT * FROM clients WHERE career_id = ? AND first_name = ? AND last_name = ?',
        careerId, fn, ln)
    } else if (client && stats && (client.total_flights as number) !== stats.cnt) {
      db.run('UPDATE clients SET total_flights=?, first_flown=COALESCE(first_flown,?), last_flown=? WHERE id=?',
        [stats.cnt, stats.first_flown, stats.last_flown, client.id])
      client = { ...client, total_flights: stats.cnt, first_flown: client.first_flown ?? stats.first_flown, last_flown: stats.last_flown }
    }
    return client ? { ...client, total_block_hours: (stats?.total_block ?? 0) / 60 } : null
  })

  ipcMain.handle('clients:listAll', (_, careerId: number) => {
    const careerExists = getDb().get('SELECT id FROM careers WHERE id = ?', careerId)
    if (!careerExists) return []
    return getDb().all(
      `SELECT c.id, c.career_id, c.first_name, c.last_name, c.client_type, c.archetype, c.date_of_birth,
              c.satisfaction_score,
              c.referred_by_id,
              c.first_flown,
              c.last_flown,
              (SELECT COUNT(*) FROM logbook l WHERE l.career_id = c.career_id AND l.client_name = c.first_name || ' ' || c.last_name) as total_flights,
              (SELECT SUM(l.block_time_min) FROM logbook l WHERE l.career_id = c.career_id AND l.client_name = c.first_name || ' ' || c.last_name) as total_block_min,
              (SELECT l.aircraft_type FROM logbook l WHERE l.career_id = c.career_id AND l.client_name = c.first_name || ' ' || c.last_name GROUP BY l.aircraft_type ORDER BY COUNT(*) DESC LIMIT 1) as preferred_aircraft,
              (SELECT ref.first_name || ' ' || ref.last_name FROM clients ref WHERE ref.id = c.referred_by_id) as referred_by_name
       FROM clients c
       WHERE c.career_id = ?
       ORDER BY c.satisfaction_score DESC, total_flights DESC`,
      careerId
    )
  })

  ipcMain.handle('clients:flights', (_, careerId: number, clientName: string) => {
    const careerExists = getDb().get('SELECT id FROM careers WHERE id = ?', careerId)
    if (!careerExists) return []
    const rows = getDb().all(
      `SELECT id, departure_icao, arrival_icao, aircraft_type, tail_number,
              block_time_min, flight_time_min, out_time, created_at,
              (flight_track IS NOT NULL AND flight_track != '[]') AS has_track
       FROM logbook WHERE career_id = ? AND client_name = ? ORDER BY created_at DESC`,
      careerId, clientName
    )
    return rows
  })

  ipcMain.handle('fleet:list', (_, careerId: number) => {
    if (!getDb().get('SELECT id FROM careers WHERE id = ?', careerId)) return []
    return getDb().all(
      'SELECT * FROM fleet WHERE career_id = ? ORDER BY aircraft_type, tail_number',
      careerId
    )
  })

  ipcMain.handle('scenery:get', () => scenery.getSceneryState(getDb()))
  ipcMain.handle('scenery:scan', () => scenery.runScan(getDb()))
  ipcMain.handle('scenery:setPath', (_, path: string) => { scenery.setCommunityPath(getDb(), path); return { success: true } })
  ipcMain.handle('scenery:pickPath', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openDirectory'], title: 'Choose your Community folder' })
    if (r.canceled || !r.filePaths[0]) return null
    scenery.setCommunityPath(getDb(), r.filePaths[0])
    return r.filePaths[0]
  })
  ipcMain.handle('scenery:add', (_, icao: string) => scenery.addManualAirport(getDb(), icao))
  ipcMain.handle('scenery:mapPack', (_, pack: string, icao: string) => scenery.mapPack(getDb(), pack, icao))
  ipcMain.handle('scenery:unmapPack', (_, pack: string) => { scenery.unmapPack(getDb(), pack); return { success: true } })
  ipcMain.handle('scenery:remove', (_, icao: string, restore?: boolean) => { scenery.removeAirport(getDb(), icao, restore); return { success: true } })

  ipcMain.handle('app:version', () => app.getVersion())
  ipcMain.handle('app:userData', () => app.getPath('userData'))
  ipcMain.handle('app:dataFolder', () => dirname(getDb().dbPath))
  const referenceDir = () => join(dirname(getDb().dbPath), 'reference')
  ipcMain.handle('reference:info', () => ({
    applied: getDb().get<{ value: string }>("SELECT value FROM settings WHERE key = 'referenceDataVersion' AND career_id = 0")?.value ?? null,
    downloaded: referenceVersion(referenceDir()),
  }))
  let updating = false
  ipcMain.handle('reference:update', async e => {
    if (updating) return { success: false, error: 'An update is already running.' }
    updating = true
    const total = REFERENCE_FILES.length * 2 + 1
    const progress = (step: number, text: string) => e.sender.send('reference:progress', { step, total, text })
    const show = async (step: number, text: string) => { progress(step, text); await new Promise(r => setTimeout(r, 60)) }
    try {
      const dir = referenceDir()
      const { version } = await downloadReferenceData(dir, fetch, (name, i) => progress(i, `Downloading ${name}`))
      if (flightTracker.getState().outTime) return { success: true, installed: false }
      useDownloadedData(dir)
      const db = getDb()
      let step = REFERENCE_FILES.length
      for (const [name, run] of refreshSteps(db)) {
        await show(step++, `Installing ${name}`)
        db.transaction(run)()
      }
      await show(step, 'Checking military airports')
      loadRestrictedAirports(db)
      db.run("INSERT OR REPLACE INTO settings (key, career_id, value, updated_at) VALUES ('referenceDataVersion', 0, ?, datetime('now'))", [version])
      db.save()
      return { success: true, installed: true }
    } catch (err) {
      console.warn('[reference:update]', err)
      return { success: false, error: (err as Error).message }
    } finally {
      updating = false
    }
  })

  ipcMain.handle('app:moveDataFolder', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
      title: 'Choose Data Folder',
      buttonLabel: 'Move Here',
    })
    if (result.canceled || !result.filePaths[0]) return { success: false, canceled: true, path: null }
    const newFolder = result.filePaths[0]
    const { join, resolve } = await import('path')
    const { mkdirSync, existsSync, renameSync, copyFileSync, unlinkSync, readdirSync, cpSync, rmSync } = await import('fs')
    const newDbPath = join(newFolder, 'skylife.db')
    try {
      mkdirSync(newFolder, { recursive: true })
      const currentDb = getDb()
      const sameFolder = resolve(newFolder).toLowerCase() === resolve(dirname(currentDb.dbPath)).toLowerCase()
      if (!sameFolder && existsSync(newDbPath)) {
        return { success: false, canceled: false, path: null, error: 'That folder already contains a skylife.db. Choose an empty folder.' }
      }
      const oldDir = dirname(currentDb.dbPath)
      const oldFbos = join(oldDir, USER_FBOS_FILE)
      const newFbos = join(newFolder, USER_FBOS_FILE)
      currentDb.moveTo(newDbPath)
      saveDataFolderConfig(newFolder)
      if (!sameFolder && existsSync(oldFbos) && !existsSync(newFbos)) {
        try { renameSync(oldFbos, newFbos) } catch { copyFileSync(oldFbos, newFbos); unlinkSync(oldFbos) }
      }
      const left: string[] = []
      if (!sameFolder) {
        for (const name of readdirSync(oldDir)) {
          if (!(name === 'companies' || name === 'reference' || (name.startsWith('skylife.db.') && name.endsWith('.bak')))) continue
          const from = join(oldDir, name), to = join(newFolder, name)
          if (existsSync(to)) { left.push(name); continue }
          try {
            try { renameSync(from, to) } catch { cpSync(from, to, { recursive: true }); rmSync(from, { recursive: true }) }
          } catch (e) {
            console.warn('[app:moveDataFolder] not moved:', name, (e as Error).message)
            left.push(name)
          }
        }
      }
      return { success: true, path: newFolder, warning: left.length ? `Not moved, still in ${oldDir}: ${left.join(', ')}` : undefined }
    } catch (e) {
      console.error('[app:moveDataFolder]', e)
      return { success: false, canceled: false, path: null, error: `Move failed: ${(e as Error).message}` }
    }
  })

  ipcMain.handle('missions:pending', (_, careerId: number) => {
    const db = getDb()
    const career = db.get<{ current_base: string }>('SELECT current_base FROM careers WHERE id = ?', careerId)
    const base = career?.current_base ?? ''
    const revenue = db.all<Record<string,unknown>>(
      `SELECT * FROM missions
       WHERE career_id = ?
         AND status = 'pending'
         AND is_empty_leg = 0
         AND (
           departure_icao = ?
           OR id IN (
             SELECT revenue_mission_id
             FROM missions
             WHERE career_id = ? AND status = 'pending' AND is_empty_leg = 1 AND departure_icao = ?
           )
         )
       ORDER BY generated_at DESC`,
      careerId, base, careerId, base
    )
    return revenue.map(m => {
      if (m.pax_count && m.dep_lead_min == null) {
        const { lead, minutes } = drawDeparture()
        db.run('UPDATE missions SET dep_lead_min = ?, dep_window_min = ? WHERE id = ?', [lead, minutes, m.id])
        Object.assign(m, { dep_lead_min: lead, dep_window_min: minutes })
      }
      const emptyLeg = db.get<Record<string,unknown>>(
        "SELECT * FROM missions WHERE career_id = ? AND status = 'pending' AND is_empty_leg = 1 AND revenue_mission_id = ?",
        careerId, m.id
      ) ?? null
      return { ...m, emptyLeg }
    })
  })

  ipcMain.handle('missions:active', (_, careerId: number) => {
    const db = getDb()
    const m = db.get<{ id: number; is_empty_leg: number; pax_count: number; dep_window_start: string | null; dep_window_min: number | null; dep_lead_min: number | null }>(
      "SELECT * FROM missions WHERE career_id = ? AND status IN ('accepted','in_progress') ORDER BY accepted_at ASC, id ASC",
      careerId
    )
    if (!m) return null
    if (m.is_empty_leg || !m.pax_count || m.dep_window_min === 0 || flightTracker.held || flightTracker.getState().outTime) return m
    const closes = m.dep_window_start ? Date.parse(m.dep_window_start) + m.dep_window_min! * 60_000 : 0
    if (closes > Date.now() - 2 * 60 * 60_000) return m
    const drawn = drawDeparture()
    const lead = m.dep_lead_min ?? drawn.lead, minutes = m.dep_window_min ?? drawn.minutes
    const start = windowStart(Date.now(), lead)
    db.run('UPDATE missions SET dep_window_start = ?, dep_window_min = ?, dep_lead_min = ? WHERE id = ?', [start, minutes, lead, m.id])
    return { ...m, dep_window_start: start, dep_window_min: minutes, dep_lead_min: lead }
  })

  ipcMain.handle('missions:queue', (_, careerId: number) => tripChain(getDb(), careerId))

  ipcMain.handle('missions:generate', (_, careerId: number) => {
    try {
      const db = getDb()
      const career = db.get<{
        company_id: string; current_aircraft_type: string; current_base: string; current_tail: string | null
      }>('SELECT company_id, current_aircraft_type, current_base, current_tail FROM careers WHERE id = ?', careerId)
      if (!career) return { success: false, error: 'Career not found' }

      const company = loadCompany(career.company_id)
      if (!company) return { success: false, error: 'Company config not found' }

      const filters = loadOfferFilters(db, careerId, company,
        () => scenery.getSceneryState(db).entries.filter(e => !e.hidden).map(e => e.icao))
      const missionPairs = generateMissions(db, careerId, company, career.current_aircraft_type, career.current_base, 5, filters)
      const note = offerShortfall(missionPairs.length, 5, career.current_base, filters)
      if (missionPairs.length === 0) {
        if (note) db.run("DELETE FROM missions WHERE career_id = ? AND status = 'pending'", [careerId])
        return { success: false, error: note ?? 'No suitable airports found from current base' }
      }
      db.transaction(() => {
        db.run("DELETE FROM missions WHERE career_id = ? AND status = 'pending'", [careerId])
        saveMissions(db, missionPairs)
      })()
      try {
        simulateFleetTick(db, careerId, company, career.current_tail ?? null)
      } catch (e) { console.warn('[fleet-sim] tick error:', e) }
      return { success: true, count: missionPairs.length, note }
    } catch (err) {
      console.error('[gen] threw:', err)
      return { success: false, error: String(err) }
    }
  })

  const plannedTrips = new Map<number, ReturnType<typeof planTrip>>()
  ipcMain.handle('trip:plan', (_, careerId: number, req: TripRequest) => {
    try {
      const db = getDb()
      const career = db.get<{ company_id: string; current_aircraft_type: string; current_base: string }>(
        'SELECT company_id, current_aircraft_type, current_base FROM careers WHERE id = ?', careerId)
      const company = career && loadCompany(career.company_id)
      if (!career || !company) return { success: false, error: 'Career or company config not found' }
      const sceneryIcaos = req.sceneryOnly
        ? scenery.getSceneryState(db).entries.filter(e => !e.hidden).map(e => e.icao) : []
      const plan = planTrip(db, careerId, company, career.current_aircraft_type, career.current_base, { ...req, sceneryIcaos, previous: req.lockedLegs?.length ? plannedTrips.get(careerId) : undefined })
      plannedTrips.set(careerId, plan)
      return { success: true, plan }
    } catch (e) {
      return { success: false, error: (e as Error).message }
    }
  })
  ipcMain.handle('trip:accept', (_, careerId: number) => {
    const plan = plannedTrips.get(careerId)
    if (!plan) return { success: false, error: 'No planned trip. Plan one first.' }
    try {
      saveTrip(getDb(), careerId, plan.legs, plan.clientPrefs)
      plannedTrips.delete(careerId)
      return { success: true }
    } catch (e) {
      return { success: false, error: (e as Error).message }
    }
  })

  ipcMain.handle('missions:accept', (_, missionId: number, careerId: number) => {
    const db = getDb()
    const mission = db.get<{ id: number; fuel_stop_icao: string | null }>(
      "SELECT id, fuel_stop_icao FROM missions WHERE id = ? AND career_id = ? AND status = 'pending'", missionId, careerId)
    if (!mission) return { success: false, error: 'Mission not available' }
    const error = mission.fuel_stop_icao ? splitMissionAt(missionId, careerId, mission.fuel_stop_icao, false) : null
    if (error) return { success: false, error }
    db.run("UPDATE missions SET status = 'accepted', accepted_at = COALESCE(accepted_at, datetime('now')) WHERE id = ?", [missionId])
    return { success: true }
  })
  ipcMain.handle('missions:acceptPair', (_, emptyLegId: number, revenueLegId: number, careerId: number) => {
    const db = getDb()
    const pending = (id: number) => db.get<{ id: number }>("SELECT id FROM missions WHERE id = ? AND career_id = ? AND status = 'pending'", id, careerId)
    if (!pending(emptyLegId) || !pending(revenueLegId)) return { success: false, error: 'Mission not available' }
    db.transaction(() => {
      db.run("UPDATE missions SET status = 'accepted', accepted_at = datetime('now') WHERE id = ?", [emptyLegId])
      db.run("UPDATE missions SET status = 'queued' WHERE id = ?", [revenueLegId])
    })()
    return { success: true }
  })

  ipcMain.handle('missions:cancel', (_, missionId: number, careerId: number) => {
    const db = getDb()
    const mission = db.get<{ id: number }>('SELECT id FROM missions WHERE id = ? AND career_id = ?', missionId, careerId)
    if (!mission) return { success: false, error: 'Mission not found' }
    db.run("UPDATE missions SET status = 'cancelled' WHERE id = ?", [missionId])
    dropStrandedLegs(db)
    return { success: true }
  })
  ipcMain.handle('missions:setTail', (_, missionId: number, tailNumber: string, careerId: number) => {
    const db = getDb()
    const mission = db.get<{ id: number }>('SELECT id FROM missions WHERE id = ? AND career_id = ?', missionId, careerId)
    if (!mission) return { success: false, error: 'Mission not found' }
    setTripTail(db, careerId, missionId, tailNumber)
    return { success: true }
  })

  ipcMain.handle('missions:nextLeg', (_, careerId: number, missionId: number, arrivalIcao: string, revenueMissionId: number | null) => {
    const db = getDb()
    if (revenueMissionId) {
      const rev = db.get('SELECT * FROM missions WHERE id = ? AND career_id = ?', revenueMissionId, careerId)
      if (rev) return rev
    }
    return db.get(
      `SELECT * FROM missions
       WHERE career_id = ? AND id != ? AND departure_icao = ? AND status IN ('accepted','queued')
       ORDER BY accepted_at ASC, id ASC LIMIT 1`,
      careerId, missionId, arrivalIcao
    ) ?? null
  })

  ipcMain.handle('airports:info', (_, ident: string) =>
    getDb().get(
      'SELECT ident, name, municipality, iso_country, iso_region, latitude_deg, longitude_deg, elevation_ft FROM airports WHERE ident = ?',
      ident
    ) ?? null
  )

  ipcMain.handle('weather:metar', (_, icao: string) => fetchMetar(icao))

  ipcMain.handle('weather:taf', (_, icao: string) => fetchTaf(icao))

  ipcMain.handle('weather:sigmets', (_, depLat: number, depLon: number, arrLat: number, arrLon: number) =>
    fetchSigmetsAirmets(depLat, depLon, arrLat, arrLon)
  )

  ipcMain.handle('weather:windsAloft', (_, icao: string, lat: number, lon: number) => fetchWindsAloft(icao, lat, lon))

  ipcMain.handle('weather:nearestMetar', (_, icao: string, lat: number, lon: number) => fetchNearestMetar(icao, lat, lon))

  ipcMain.handle('simbrief:fetch', (_, pilotId: string) => fetchSimbriefOFP(pilotId))

    ipcMain.handle('simbrief:openUrl', (_, params: Record<string, unknown>) => {
    const url = buildSimbriefUrl(params as Parameters<typeof buildSimbriefUrl>[0])
    shell.openExternal(url)
    return { success: true }
  })

  let xplaneConnector: InstanceType<typeof XPlaneConnector> | null = null
  let msfsConnector: InstanceType<typeof SimConnectConnector> | null = null

  function broadcastSimState(state: FlightStateBroadcast) {
    for (const w of BrowserWindow.getAllWindows()) try { w.webContents.send('sim:stateUpdate', state) } catch {}
  }

  flightTracker.on('stateChange', broadcastSimState)
  loadPendingSnapshot()
  startFlightSnapshots()
  ipcMain.handle('flight:pendingSnapshot', () => {
    const p = getPendingSummary()
    return p && { ...p, pilot: getDb().get<{ pilot_name: string }>('SELECT pilot_name FROM careers WHERE id = ?', p.careerId)?.pilot_name ?? null }
  })
  ipcMain.handle('flight:setCareer', (_, id: number | null) => setActiveCareer(id))
  ipcMain.handle('flight:resumeSnapshot', () => ({ success: resumeSnapshot() }))
  ipcMain.handle('flight:discardSnapshot', () => { discardSnapshot(); return { success: true } })

  ipcMain.handle('sim:getState', () => flightTracker.getState())
  let activeSim: 'xplane' | 'msfs' | null = null
  function initSimScanners() {
    if (!xplaneConnector) {
      xplaneConnector = new XPlaneConnector()
      xplaneConnector.on('connected', (t: string) => { activeSim = 'xplane'; msfsConnector?.stop(); flightTracker.setConnected(t as 'xplane') })
      xplaneConnector.on('disconnected', () => {
        if (activeSim !== 'xplane') return
        activeSim = null
        flightTracker.setDisconnected()
        msfsConnector?.startAutoScan()
      })
      xplaneConnector.on('data', (d) => flightTracker.update(d))
      xplaneConnector.startAutoScan()
    }
    if (!msfsConnector) {
      msfsConnector = new SimConnectConnector()
      msfsConnector.on('connected', (t: string) => { activeSim = 'msfs'; xplaneConnector?.disconnect(); flightTracker.setConnected(t as 'msfs') })
      msfsConnector.on('disconnected', () => {
        if (activeSim !== 'msfs') return
        activeSim = null
        flightTracker.setDisconnected()
        xplaneConnector?.startAutoScan()
      })
      msfsConnector.on('data', (d) => flightTracker.update(d))
      msfsConnector.startAutoScan()
    }
  }
  initSimScanners()
  ipcMain.handle('sim:disconnect', () => {
    activeSim = null
    xplaneConnector?.disconnect(); msfsConnector?.stop()
    flightTracker.setDisconnected()
    return { success: true }
  })

  ipcMain.handle('sim:resetFlight', () => { flightTracker.resetFlight(); return { success: true } })

  ipcMain.handle('sim:previewDebrief', (_, careerId: number, missionId: number | null) => {
    const s = flightTracker.getState()
    const { clientName, rating, timeScore } = scoreFlight(getDb(), s, careerId, missionId)
    return { client_name: clientName, client_rating: rating, punctuality_score: timeScore }
  })

  ipcMain.handle('sim:completeFlightLogbook', (_, careerId: number, missionId: number | null) => {
    const db = getDb()
    const s = flightTracker.getState()
    if (!s.outTime || !s.inTime) throw new Error('No completed flight to log')
    const owner = flightOwner()
    if (owner !== null && owner !== careerId) throw new Error('This flight belongs to another career. Switch to that career to log it, or press Reset flight state.')
    return db.transaction(() => completeFlightLogbook(db, s, careerId, missionId))()
  })

  ipcMain.handle('fleet:getWithConfig', (_, careerId: number) => {
    const db = getDb()
    const career = db.get<{ company_id: string; current_tail: string | null }>(
      'SELECT company_id, current_tail FROM careers WHERE id = ?', careerId
    )
    const company = career ? loadCompany(career.company_id) : null
    const fleet = db.all('SELECT * FROM fleet WHERE career_id = ? ORDER BY aircraft_type, tail_number', careerId)
    const history = db.all(
      'SELECT * FROM fleet_history WHERE career_id = ? ORDER BY id DESC LIMIT 100', careerId
    )
    return { fleet, history, company, pilotTail: career?.current_tail ?? null }
  })

  ipcMain.handle('fleet:tailHistory', (_, careerId: number, tailNumber: string) =>
    getDb().all(
      'SELECT * FROM fleet_history WHERE career_id = ? AND tail_number = ? ORDER BY datetime(departed_at) DESC LIMIT 20',
      careerId, tailNumber
    ))

  ipcMain.handle('fleet:simulate', (_, careerId: number) => {
    try {
      const db = getDb()
      const career = db.get<{ company_id: string; current_tail: string | null }>(
        'SELECT company_id, current_tail FROM careers WHERE id = ?', careerId
      )
      const company = career ? loadCompany(career.company_id) : null
      if (company) {
        simulateFleetTick(db, careerId, company, career?.current_tail ?? null)
      }
      return { success: true }
    } catch (e) {
      console.warn('[fleet-sim] manual tick error:', e)
      return { success: false }
    }
  })

  ipcMain.handle('fleet:triggerMaintenance', (_, careerId: number, tailNumber: string) => {
    const db = getDb()
    db.run(
      "UPDATE fleet SET status = 'maintenance', aog_reason = 'Scheduled Inspection' WHERE career_id = ? AND tail_number = ?",
      [careerId, tailNumber]
    )
    return { success: true }
  })

  ipcMain.handle('fleet:performInstantService', (_, careerId: number, tailNumber: string) => {
    const db = getDb()
    db.run(
      "UPDATE fleet SET status = 'available', hours_since_maint = 0, aog_reason = NULL, last_maintenance_at = datetime('now') WHERE career_id = ? AND tail_number = ?",
      [careerId, tailNumber]
    )
    return { success: true }
  })

  ipcMain.handle('fleet:generateFerryMission', (_, careerId: number, tailNumber: string) => {
    const db = getDb()
    const tail = db.get<{ current_base: string; aircraft_type: string }>(
      'SELECT current_base, aircraft_type FROM fleet WHERE career_id = ? AND tail_number = ?',
      careerId, tailNumber
    )
    if (!tail) return { success: false, error: 'Tail not found' }

    const career = db.get<{ company_id: string }>('SELECT company_id FROM careers WHERE id = ?', careerId)
    const company = career ? loadCompany(career.company_id) : null
    const maintBases = company?.maintenanceBases?.map(b => b.icao) ?? ['KDFW', 'KTEB', 'KOPF', 'KVNY', 'EGSS']

    if (maintBases.includes(tail.current_base)) {
      db.run("UPDATE fleet SET status = 'available', hours_since_maint = 0, aog_reason = NULL, last_maintenance_at = datetime('now') WHERE career_id = ? AND tail_number = ?", [careerId, tailNumber])
      return { success: true, servicedLocally: true }
    }

    type Pos = { ident: string; latitude_deg: number; longitude_deg: number; iso_country: string; continent: string }
    const pos = (ident: string) => db.get<Pos>('SELECT ident, latitude_deg, longitude_deg, iso_country, continent FROM airports WHERE ident = ?', ident)
    const dep = pos(tail.current_base)
    if (dep?.latitude_deg == null) return { success: false, error: `Unknown airport ${tail.current_base}` }
    const nm = (b: Pos) => haversineNm(dep.latitude_deg, dep.longitude_deg, b.latitude_deg, b.longitude_deg)
    const ft = company?.fleet.find(f => f.type === tail.aircraft_type)
    const dest = maintBases.map(pos).filter((b): b is Pos => b?.latitude_deg != null)
      .filter(b => !ft || !company || inServiceArea(b, ft, company)).sort((a, b) => nm(a) - nm(b))[0]
    if (!dest) return { success: false, error: 'No maintenance base inside this aircraft\'s service area' }

    const dist = nm(dest)
    let fuelStop: string | null = null
    if (ft && dist > nonstopLimitNm(ft.maxRangeNm)) {
      fuelStop = findFuelStop(db, dep.latitude_deg, dep.longitude_deg, dest.latitude_deg, dest.longitude_deg,
        ft.maxRangeNm, ft.minRunwayFt, dep.ident, dest.ident, a => !company || inServiceArea(a, ft, company))
      if (!fuelStop) return { success: false, error: `${dest.ident} is out of range and no fuel stop was found` }
    }

    const newMissionId = db.transaction(() => {
      db.run(
        `INSERT INTO missions
         (career_id, mission_type, status, client_name, pax_count,
          departure_icao, arrival_icao, aircraft_type, tail_number,
          estimated_block_time_min, estimated_dist_nm, requires_customs_stop, is_empty_leg, notes, accepted_at)
         VALUES (?, 'ferry', 'accepted', NULL, 0, ?, ?, ?, ?, ?, ?, ?, 1, 'Ferry Flight to Maintenance Base for Scheduled Inspection', datetime('now'))`,
        [careerId, tail.current_base, dest.ident, tail.aircraft_type, tailNumber,
         estimateBlockMin(dist, ft?.category ?? ''), Math.round(dist), customsFlag(db, tail.current_base, dest.ident)]
      )
      const id = db.get<{ id: number }>('SELECT last_insert_rowid() as id')?.id
      db.run("UPDATE fleet SET status = 'maintenance', aog_reason = 'In Ferry to Maintenance Base' WHERE career_id = ? AND tail_number = ?", [careerId, tailNumber])
      db.run("UPDATE careers SET current_tail = ?, current_base = ? WHERE id = ?", [tailNumber, tail.current_base, careerId])
      return id
    })()
    if (fuelStop && newMissionId) {
      const error = splitMissionAt(newMissionId, careerId, fuelStop, false)
      if (error) return { success: false, error }
    }
    return { success: true, missionId: newMissionId }
  })


  ipcMain.handle('airports:nearestCustoms', (_, arrIcao: string, arrCountry: string) => {
    const db = getDb()
    const arr = db.get<{ latitude_deg: number; longitude_deg: number; iso_country: string }>(
      'SELECT latitude_deg, longitude_deg, iso_country FROM airports WHERE ident = ?', arrIcao
    )
    if (!arr) return []

    const country = (arrCountry || arr.iso_country || '').toUpperCase()
    const isUS = country === 'US' || /^(K|PH|PA|TJ)/.test(arrIcao)
    const table = isUS ? 'cbp_airports' : (country === 'CA' || arrIcao.startsWith('C')) ? 'cbsa_airports' : null
    const spread = table ? 12 : 15
    const candidates = db.all<{ ident: string; name: string; municipality: string | null; iso_country: string; latitude_deg: number; longitude_deg: number }>(
      `SELECT a.ident, a.name, a.municipality, a.iso_country, a.latitude_deg, a.longitude_deg
       FROM airports a
       ${table ? `INNER JOIN ${table} c ON c.airport_code = a.ident` : ''}
       WHERE a.type IN ('medium_airport','large_airport')
         ${table ? '' : 'AND a.iso_country = ?'}
         AND a.latitude_deg BETWEEN ? AND ?
         AND a.longitude_deg BETWEEN ? AND ?
         AND a.ident != ?
         AND a.ident NOT IN (SELECT ident FROM restricted_airports)
       LIMIT 300`,
      ...(table ? [] : [country]),
      arr.latitude_deg - spread, arr.latitude_deg + spread,
      arr.longitude_deg - spread, arr.longitude_deg + spread,
      arrIcao
    )
    return candidates
      .map(c => ({ ...c, distNm: Math.round(haversineNm(arr.latitude_deg, arr.longitude_deg, c.latitude_deg, c.longitude_deg)) }))
      .filter(c => c.distNm <= 500)
      .sort((a, b) => a.distNm - b.distNm)
      .slice(0, 12)
  })

  ipcMain.handle('missions:setCustomsStop', (_, missionId: number, customsIcao: string | null, careerId: number) => {
    const db = getDb()
    const mission = db.get<{ id: number }>('SELECT id FROM missions WHERE id = ? AND career_id = ?', missionId, careerId)
    if (!mission) return { success: false, error: 'Mission not found' }
    db.run('UPDATE missions SET customs_stop_icao = ? WHERE id = ?', [customsIcao, missionId])
    return { success: true }
  })

  ipcMain.handle('missions:splitAtCustomsStop', (_, missionId: number, careerId: number) => {
    const db = getDb()
    const m = db.get<{ customs_stop_icao: string | null; requires_customs_stop: number }>(
      'SELECT customs_stop_icao, requires_customs_stop FROM missions WHERE id = ? AND career_id = ?', missionId, careerId)
    if (!m?.customs_stop_icao) return { success: false, error: 'No customs stop selected' }
    if (!m.requires_customs_stop) return { success: false, error: 'Mission already split' }
    const error = splitMissionAt(missionId, careerId, m.customs_stop_icao, true)
    return error ? { success: false, error } : { success: true }
  })

  if (is.dev) {
    ipcMain.handle('dev:seedData', (_, careerId: number) => {
      try {
        const result = seedDemoData(getDb(), careerId)
        return { success: true, ...result }
      } catch (err) {
        console.error('[seed] threw:', err)
        return { success: false, error: String(err) }
      }
    })
  }
}
