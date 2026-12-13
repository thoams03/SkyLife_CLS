import type { SkyDB } from '../database/db'
import { getDb } from '../database/db'
import { flightTracker } from './flightTracker'
import { loadCompany } from './companyService'
import { simulateFleetTick, maintIntervalHours } from './fleetSimulator'
import { defaultFbo } from './fbos'
import { randomClientName } from './nameDatabase'
import { generateManifest } from '../../renderer/src/utils/names'
import { calculateClientRating, departureOffsetMin } from './clientRating'
import { RANK_LADDER } from '../../renderer/src/lib/rankProgress'
import { landedAirport } from '../utils/geo'

export function buildPaxManifest(missionId: number, paxCount: number, clientName: string | null): string {
  return JSON.stringify(generateManifest(missionId, paxCount, clientName))
}

export function clientDobFromName(firstName: string, lastName: string): string {
  let h = 5381
  for (const ch of (firstName + lastName)) h = Math.imul(h, 33) ^ ch.charCodeAt(0)
  const seed = Math.abs(h)
  const age   = 30 + (seed % 33)
  const month = String(1 + (Math.abs((seed * 1103515245) | 0) % 12)).padStart(2, '0')
  const day   = String(1 + (Math.abs((seed * 1664525)    | 0) % 28)).padStart(2, '0')
  return `${new Date().getFullYear() - age}-${month}-${day}`
}


function flightFbos(db: SkyDB, careerId: number, missionId: number | null, dep: string, arr: string) {
  const setting = (key: string) => missionId ? db.get<{ value: string }>(
    'SELECT value FROM settings WHERE key = ? AND career_id = ?', key, careerId
  )?.value || null : null
  const companyId = db.get<{ company_id: string }>('SELECT company_id FROM careers WHERE id = ?', careerId)?.company_id ?? null
  return {
    depFbo: setting(`dispatch_dep_fbo_${missionId}`) ?? (dep ? defaultFbo(dep, companyId) : null),
    arrFbo: setting(`dispatch_arr_fbo_${missionId}`) ?? (arr ? defaultFbo(arr, companyId) : null),
  }
}

export function backfillLogbookFbos(): void {
  const db = getDb()
  const DONE_KEY = 'logbook_fbo_backfill_v1'
  if (db.get('SELECT 1 FROM settings WHERE key = ? AND career_id = 0', DONE_KEY)) return
  const rows = db.all<{ id: number; career_id: number; mission_id: number | null; departure_icao: string; arrival_icao: string; dep_fbo: string | null; arr_fbo: string | null }>(
    'SELECT id, career_id, mission_id, departure_icao, arrival_icao, dep_fbo, arr_fbo FROM logbook WHERE dep_fbo IS NULL OR arr_fbo IS NULL'
  )
  db.transaction(() => {
    for (const r of rows) {
      const f = flightFbos(db, r.career_id, r.mission_id, r.departure_icao, r.arrival_icao)
      db.run('UPDATE logbook SET dep_fbo = ?, arr_fbo = ? WHERE id = ?', [r.dep_fbo ?? f.depFbo, r.arr_fbo ?? f.arrFbo, r.id])
    }
    db.run("INSERT OR REPLACE INTO settings (key, career_id, value) VALUES (?, 0, datetime('now'))", [DONE_KEY])
  })()
  console.log(`[logbook] FBOs backfilled for ${rows.length} flights`)
}

export function scoreFlight(db: SkyDB, s: ReturnType<typeof flightTracker.getState>, careerId: number, missionId: number | null) {
  const mission = missionId
    ? db.get<{ client_name: string | null; estimated_block_time_min: number | null; mission_type: string; notes: string | null; dep_window_start: string | null; dep_window_min: number | null }>(
        'SELECT client_name, estimated_block_time_min, mission_type, notes, dep_window_start, dep_window_min FROM missions WHERE id = ? AND career_id = ?', missionId, careerId)
    : null
  const isFerryMaint = mission?.mission_type === 'ferry' && !!mission.notes?.includes('Maintenance')
  const clientName = isFerryMaint ? null : (mission?.client_name?.trim() || null)

  const clientRow = clientName ? db.get<{ id: number; archetype: string; satisfaction_score: number }>(`SELECT id, archetype, satisfaction_score FROM clients WHERE career_id = ? AND first_name || ' ' || last_name = ?`, careerId, clientName) : null
  const archetype = clientRow?.archetype ?? 'Executive'
  const ofpJson = missionId ? db.get<{ value: string }>(
    'SELECT value FROM settings WHERE key = ? AND career_id = ?', `ofp_${missionId}`, careerId
  )?.value : undefined
  let ofp: { ofpId?: string | null; times?: { enroute?: number } } | null = null
  if (ofpJson) { try { ofp = JSON.parse(ofpJson) } catch {} }
  const ofpAirMin = ofp?.times?.enroute ? Math.round(ofp.times.enroute / 60) : null
  const offMin = departureOffsetMin(s.outTime, mission?.dep_window_start ?? null, mission?.dep_window_min ?? null)
  const { rating, timeScore } = ofpAirMin
    ? calculateClientRating(s.landingVsFpm, s.landingGForce, s.flightTimeMin, ofpAirMin, archetype, offMin)
    : calculateClientRating(s.landingVsFpm, s.landingGForce, s.blockTimeMin, mission?.estimated_block_time_min ?? null, archetype, offMin)
  return { isFerryMaint, clientName, ofp, rating, timeScore }
}

export function completeFlightLogbook(db: SkyDB, s: ReturnType<typeof flightTracker.getState>, careerId: number, missionId: number | null) {

  const career = db.get<{ current_aircraft_type: string; current_tail: string | null }>(
    'SELECT current_aircraft_type, current_tail FROM careers WHERE id = ?', careerId
  )
  const mission = missionId
    ? db.get<{ aircraft_type: string; departure_icao: string; arrival_icao: string; pax_count: number; client_name: string | null; is_empty_leg: number; revenue_mission_id: number | null; tail_number: string | null; estimated_block_time_min: number | null; mission_type: string; notes: string | null }>(
        'SELECT aircraft_type, departure_icao, arrival_icao, pax_count, client_name, is_empty_leg, revenue_mission_id, tail_number, estimated_block_time_min, mission_type, notes FROM missions WHERE id = ? AND career_id = ?', missionId, careerId)
    : null
  const { isFerryMaint, clientName, ofp, rating, timeScore } = scoreFlight(db, s, careerId, missionId)

  let dispatchSignedAt: string | null = null
  const simbriefOfpId: string | null = ofp?.ofpId ?? null
  const landed = mission ? landedAirport(db, s.trackPoints) : null
  const diverted = !!landed && landed !== mission?.arrival_icao
  const arrivalIcao = diverted ? landed! : (mission?.arrival_icao ?? '')
  const fbos = flightFbos(db, careerId, missionId, mission?.departure_icao ?? '', arrivalIcao)
  const depFbo = fbos.depFbo
  const companyIdForFbo = db.get<{ company_id: string }>('SELECT company_id FROM careers WHERE id = ?', careerId)?.company_id ?? null
  const arrFbo = diverted ? defaultFbo(arrivalIcao, companyIdForFbo) : fbos.arrFbo
  if (missionId) {
    dispatchSignedAt = db.get<{ value: string }>(
      'SELECT value FROM settings WHERE key = ? AND career_id = ?', `dispatch_signed_${missionId}`, careerId
    )?.value ?? null
  }

  db.run(`
    INSERT INTO logbook
    (career_id, mission_id, aircraft_type, tail_number,
     departure_icao, arrival_icao,
     out_time, off_time, on_time, in_time,
     block_time_min, flight_time_min,
     pax_count, client_name, is_empty_leg,
     flight_track, landing_vs_fpm, landing_g_force, pax_manifest, client_rating, punctuality_score, sim_guard_warning,
     mission_type, dispatch_signed, dispatch_signed_at, simbrief_ofp_id, dep_fbo, arr_fbo, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'))
  `, [
    careerId, missionId ?? null,
    mission?.aircraft_type ?? career?.current_aircraft_type ?? 'Unknown',
    mission?.tail_number ?? career?.current_tail ?? '',
    mission?.departure_icao ?? '',
    arrivalIcao,
    s.outTime, s.offTime, s.onTime, s.inTime,
    s.blockTimeMin, s.flightTimeMin,
    mission?.pax_count ?? 0,
    clientName,
    mission?.is_empty_leg ?? 0,
    JSON.stringify(s.trackPoints),
    s.landingVsFpm ?? null,
    s.landingGForce ?? null,
    buildPaxManifest(missionId ?? 0, mission?.pax_count ?? 0, clientName),
    rating,
    timeScore,
    s.simGuardWarning ?? null,
    mission?.mission_type ?? null,
    dispatchSignedAt ? 1 : 0,
    dispatchSignedAt,
    simbriefOfpId,
    depFbo,
    arrFbo
  ])

  db.run(
    `UPDATE careers SET total_flight_hours = total_flight_hours + ?, total_block_hours = total_block_hours + ?, total_legs = total_legs + 1, last_flown_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ?`,
    [s.flightTimeMin / 60, s.blockTimeMin / 60, careerId]
  )
  if (missionId) {
    db.run("UPDATE missions SET status = 'completed', completed_at = datetime('now') WHERE id = ?", [missionId])
    if (mission?.is_empty_leg && mission.revenue_mission_id) {
      db.run("UPDATE missions SET status = 'accepted', accepted_at = datetime('now') WHERE id = ? AND status = 'queued'",
        [mission.revenue_mission_id])
    }
  }
  if (mission && career) {
    const flownTail = mission.tail_number ?? career.current_tail ?? ''

    if (isFerryMaint && !diverted) {
      db.run(
        "UPDATE fleet SET current_base = ?, total_hours = total_hours + ?, hours_since_maint = 0, status = 'available', aog_reason = NULL, last_maintenance_at = datetime('now') WHERE career_id = ? AND tail_number = ?",
        [arrivalIcao, (s.flightTimeMin ?? 0) / 60, careerId, flownTail]
      )
    } else {
      db.run(
        'UPDATE fleet SET current_base = ?, total_hours = total_hours + ?, hours_since_maint = hours_since_maint + ? WHERE career_id = ? AND tail_number = ?',
        [arrivalIcao, (s.flightTimeMin ?? 0) / 60, (s.flightTimeMin ?? 0) / 60, careerId, flownTail]
      )
      const careerCompany = db.get<{ company_id: string }>('SELECT company_id FROM careers WHERE id = ?', careerId)
      const company = careerCompany ? loadCompany(careerCompany.company_id) : null
      const updatedTail = db.get<{ hours_since_maint: number; status: string }>(
        'SELECT hours_since_maint, status FROM fleet WHERE career_id = ? AND tail_number = ?', careerId, flownTail
      )
      if (updatedTail && updatedTail.hours_since_maint >= maintIntervalHours(company) && updatedTail.status === 'available') {
        db.run(
          "UPDATE fleet SET status = 'maintenance', aog_reason = 'Scheduled Inspection Due' WHERE career_id = ? AND tail_number = ?",
          [careerId, flownTail]
        )
      }
    }

    db.run('UPDATE careers SET current_tail = ?, current_base = ? WHERE id = ?',
      [flownTail, arrivalIcao, careerId]
    )
    db.run(
      "DELETE FROM missions WHERE career_id = ? AND status IN ('generated','pending') AND departure_icao != ?",
      [careerId, arrivalIcao]
    )
    db.run(
      'INSERT INTO fleet_history (career_id, tail_number, departure_icao, arrival_icao, departed_at, arrived_at, is_empty_leg, block_time_min) VALUES (?,?,?,?,?,?,?,?)',
      [careerId, mission.tail_number ?? career.current_tail ?? '', mission.departure_icao, arrivalIcao,
       s.outTime, s.inTime, mission.is_empty_leg, s.blockTimeMin]
    )
  }
  if (clientName) {
    const parts = clientName.split(' ')
    const fn = parts[0], ln = parts.slice(1).join(' ')
    const existing = db.get<{id:number; satisfaction_score: number}>(
      'SELECT id, satisfaction_score FROM clients WHERE career_id=? AND first_name=? AND last_name=?', careerId,fn,ln)
    if (existing) {
      const updatedScore = Math.round(((existing.satisfaction_score ?? 90) * 0.7 + rating * 0.3) * 10) / 10
      db.run("UPDATE clients SET total_flights=total_flights+1, satisfaction_score=?, last_flown=datetime('now') WHERE id=?", [updatedScore, existing.id])
      if (rating >= 85 && Math.random() < 0.35) {
        const { first: refFn, last: refLn } = randomClientName()
        const archetypes = ['Executive', 'Nervous Flyer', 'Celebrity']
        const refArch = archetypes[Math.floor(Math.random() * archetypes.length)]
        db.run(
          `INSERT INTO clients (career_id, first_name, last_name, client_type, archetype, date_of_birth, total_flights, satisfaction_score, referred_by_id, first_flown, last_flown)
           VALUES (?, ?, ?, 'charter', ?, ?, 0, 95.0, ?, NULL, NULL)`,
          [careerId, refFn, refLn, refArch, clientDobFromName(refFn, refLn), existing.id]
        )
      }
    } else {
      db.run(
        "INSERT INTO clients(career_id,first_name,last_name,client_type,date_of_birth,total_flights,satisfaction_score,first_flown,last_flown) VALUES(?,?,?,'charter',?,1,?,datetime('now'),datetime('now'))",
        [careerId, fn, ln, clientDobFromName(fn, ln), rating]
      )
    }
  }
  try {
    const simCareer = db.get<{ company_id: string; current_tail: string | null }>(
      'SELECT company_id, current_tail FROM careers WHERE id = ?', careerId
    )
    const simCompany = simCareer ? loadCompany(simCareer.company_id) : null
    if (simCompany) simulateFleetTick(db, careerId, simCompany, simCareer?.current_tail ?? null)
  } catch (e) { console.warn('[fleet-sim] tick error:', e) }

  let rankUp: string | null = null
  const updatedCareer = db.get<{ rank: string; total_block_hours: number }>(
    'SELECT rank, total_block_hours FROM careers WHERE id = ?', careerId
  )
  if (updatedCareer) {
    const earned = [...RANK_LADDER].reverse().find(r => updatedCareer.total_block_hours >= r.minHours)
    if (earned && earned.rank !== updatedCareer.rank) {
      const currentIdx = RANK_LADDER.findIndex(r => r.rank === updatedCareer.rank)
      const earnedIdx  = RANK_LADDER.findIndex(r => r.rank === earned.rank)
      if (earnedIdx > currentIdx) {
        db.run('UPDATE careers SET rank = ? WHERE id = ?', [earned.rank, careerId])
        rankUp = earned.rank
      }
    }
  }
  if (missionId) {
    db.run("DELETE FROM settings WHERE key = ? AND career_id = ?", [`dispatch_signed_${missionId}`, careerId])
    db.run("DELETE FROM settings WHERE key = ? AND career_id = ?", [`ofp_${missionId}`, careerId])
  }

  flightTracker.resetFlight()
  return { success: true, rankUp }
}
