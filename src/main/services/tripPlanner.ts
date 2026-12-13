import type { SkyDB } from '../database/db'
import type { CompanyConfig, MissionType } from '../../renderer/src/types'
import { haversineNm } from '../utils/geo'
import { pickTail } from './pickTail'
import { canFlyTrip, inServiceArea, nonstopLimitNm } from './routeRules'
import {
  type AirportRow, type GeneratedMission, checkCustoms, estimateBlockMin, findFuelStop,
  findSuitableAirports, pickClientName, pickMissionType, pickPax,
} from './missionGen'

export type ClientStyle = 'single' | 'one' | 'mixed' | 'busy'

const STYLES: Record<ClientStyle, { swap: number; maxRun: number; drop: number; repo: number; lone: boolean }> = {
  single: { swap: 0,    maxRun: 99, drop: 0,   repo: 0,    lone: true },
  one:    { swap: 0.15, maxRun: 99, drop: 0.5, repo: 0.6,  lone: true },
  mixed:  { swap: 0.55, maxRun: 2,  drop: 1,   repo: 0.6,  lone: false },
  busy:   { swap: 0.9,  maxRun: 1,  drop: 1,   repo: 0.85, lone: false },
}

export interface TripRequest {
  aircraftType?: string
  clientStyle?: ClientStyle
  roundTrips?: boolean
  start?: string
  end?: string | null
  stops?: string[]
  legs?: number
  days?: number
  sceneryOnly?: boolean
  sceneryIcaos?: string[]
  lockedLegs?: number[]
  previous?: TripPlan
}

export interface TripLegMeta { day: number; leg: number; kind: 'position' | 'pickup' | 'trip'; fuel: boolean }

export interface TripPlan {
  legs: GeneratedMission[]
  meta: TripLegMeta[]
  legCount: number
  startIdent: string
  endIdent: string | null
  clientPrefs: Record<string, string[]>
  returning: string[]
  longestLegNm: number
  nonstopFactor: number
  aircraftType: string
  airports: Record<string, { name: string; lat: number; lon: number }>
  days: number
  warnings: string[]
  totalNm: number
  totalBlockMin: number
}

const MAX_LEGS = 12
const PREFS_KEY = 'clientPrefs'

function loadPrefs(db: SkyDB, careerId: number): Record<string, string[]> {
  try { return JSON.parse(db.get<{ value: string }>('SELECT value FROM settings WHERE key = ? AND career_id = ?', PREFS_KEY, careerId)?.value ?? '{}') }
  catch { return {} }
}

function loadFlownPrefs(db: SkyDB, careerId: number): Record<string, string[]> {
  const flown = new Set(db.all<{ client_name: string }>('SELECT DISTINCT client_name FROM logbook WHERE career_id = ? AND is_empty_leg = 0 AND client_name IS NOT NULL', careerId).map(r => r.client_name))
  return Object.fromEntries(Object.entries(loadPrefs(db, careerId)).filter(([name]) => flown.has(name)))
}

function orderStops(start: AirportRow, end: AirportRow | null, stops: AirportRow[]): AirportRow[] {
  const d = (a: AirportRow, b: AirportRow) => haversineNm(a.latitude_deg, a.longitude_deg, b.latitude_deg, b.longitude_deg)
  const length = (order: AirportRow[]) =>
    [start, ...order, ...(end ? [end] : [])].reduce((s, a, i, all) => (i ? s + d(all[i - 1], a) : 0), 0)
  if (stops.length > 7) {
    const left = [...stops], out: AirportRow[] = []
    for (let at = start; left.length;) {
      left.sort((a, b) => d(at, a) - d(at, b))
      at = left.shift()!; out.push(at)
    }
    return out
  }
  const permute = (rest: AirportRow[]): AirportRow[][] =>
    rest.length <= 1 ? [rest] : rest.flatMap((x, i) => permute([...rest.slice(0, i), ...rest.slice(i + 1)]).map(p => [x, ...p]))
  return permute(stops).reduce((best, p) => (length(p) < length(best) ? p : best), stops)
}
const code = (s: string) => s.trim().toUpperCase()

export function planTrip(
  db: SkyDB, careerId: number, company: CompanyConfig,
  aircraftType: string, currentBase: string, req: TripRequest,
): TripPlan {
  aircraftType = req.aircraftType || aircraftType
  const fleet = company.fleet.find(f => f.type === aircraftType)
  if (!fleet) throw new Error('No aircraft selected for this career.')
  const lookup = (ident: string) => {
    const a = db.get<AirportRow>('SELECT * FROM airports WHERE ident=? OR icao_code=?', ident, ident)
    if (!a?.latitude_deg || !a?.longitude_deg) throw new Error(`${ident || 'An airport'} is not in the airport database.`)
    return a
  }
  const limit = nonstopLimitNm(fleet.maxRangeNm)
  const dist = (a: AirportRow, b: AirportRow) => haversineNm(a.latitude_deg, a.longitude_deg, b.latitude_deg, b.longitude_deg)
  const runwayOk = (a: AirportRow) =>
    !!db.get('SELECT 1 FROM runways WHERE airport_ident=? AND length_ft>=? AND closed=0', a.ident, fleet.minRunwayFt)

  const here = lookup(currentBase)
  const start = req.start ? lookup(code(req.start)) : here
  const tail = pickTail(db, careerId, aircraftType, start.ident)
  if (!tail) throw new Error(`No ${aircraftType} is available right now.`)
  const end = req.end ? lookup(code(req.end)) : null
  const stops = orderStops(start, end, [...new Set((req.stops ?? []).map(code).filter(Boolean))].map(lookup)
    .filter(a => a.ident !== start.ident && a.ident !== end?.ident))
  const warnings: string[] = []

  const isLoop = !!end && end.ident === start.ident && stops.length === 0
  const legCount = Math.min(MAX_LEGS, Math.max(req.legs ?? 1, stops.length + (end ? 1 : 0), isLoop ? 2 : 1))

  const sceneryPool = req.sceneryOnly ? [...new Set((req.sceneryIcaos ?? []).map(code))] : null

  const prevPlan = req.previous
  const locked = new Set<number>()
  if (req.lockedLegs?.length && prevPlan) {
    const same = prevPlan.aircraftType === fleet.type && prevPlan.legCount === legCount
      && prevPlan.startIdent === start.ident && prevPlan.endIdent === (end?.ident ?? null)
    if (same) req.lockedLegs.forEach(k => locked.add(k))
    else warnings.push('Locked legs were released because the trip settings changed.')
  }
  const groupOf = (k: number) => prevPlan!.meta.map((m, i) => (m.leg === k ? i : -1)).filter(i => i >= 0)

  const fixed = new Map<number, AirportRow>([[0, start]])
  if (end) fixed.set(legCount, end)
  for (const k of locked) {
    const g = groupOf(k)
    for (const [pos, ident] of [[k - 1, prevPlan!.legs[g[0]].departure_icao], [k, prevPlan!.legs[g[g.length - 1]].arrival_icao]] as const) {
      const a = lookup(ident)
      if (fixed.has(pos) && fixed.get(pos)!.ident !== a.ident) throw new Error(`Locked leg ${k} no longer fits the trip. Unlock it and try again.`)
      fixed.set(pos, a)
    }
  }
  const fixedIdents = new Set([...fixed.values()].map(a => a.ident))
  const pending = stops.filter(s => !fixedIdents.has(s.ident))
  if (pending.length > legCount + 1 - fixed.size) throw new Error('There are not enough unlocked legs for your airports. Unlock a leg or add legs.')

  const seq: AirportRow[] = []
  const pickFill = (nextFixed: AirportRow | null, futureFixed: AirportRow[]): AirportRow => {
    const last = seq[seq.length - 1]
    const closing = !!nextFixed
    const recent = new Set(seq.slice(-2).map(a => a.ident))
    let pool: AirportRow[]
    if (sceneryPool) {
      pool = sceneryPool.map(i => db.get<AirportRow>('SELECT * FROM airports WHERE ident=?', i))
        .filter((a): a is AirportRow => !!a?.latitude_deg && runwayOk(a) && !db.get('SELECT 1 FROM restricted_airports WHERE ident=?', a.ident))
    } else {
      pool = findSuitableAirports(db, last.latitude_deg, last.longitude_deg, fleet.maxRangeNm, fleet.minRunwayFt, last.ident)
    }
    pool = pool.filter(a => !recent.has(a.ident) && a.ident !== end?.ident
      && !fixedIdents.has(a.ident)
      && dist(last, a) <= limit && (!closing || dist(a, nextFixed!) <= limit)
      && canFlyTrip(last, a, fleet, company, true))
    if (!pool.length) {
      throw new Error(`No ${sceneryPool ? 'scenery airport' : 'suitable airport'} within range of ${last.ident}${closing ? ` that also reaches ${nextFixed!.ident}` : ''}. Add stops by hand or turn off the scenery filter.`)
    }
    const fresh = (a: AirportRow) => [...seq, ...futureFixed].every(s => dist(s, a) >= 100)
    const tiers = [
      pool.filter(a => fresh(a) && dist(last, a) >= 120 && dist(last, a) <= limit * 0.7),
      pool.filter(a => fresh(a) && dist(last, a) >= 120),
      pool.filter(a => dist(last, a) >= 60),
      pool,
    ]
    const picks = tiers.find(t => t.length)!
    if (end) picks.sort((a, b) => dist(last, a) + dist(a, end) - (dist(last, b) + dist(b, end)))
    const top = end ? Math.max(1, Math.ceil(picks.length * 0.4)) : picks.length
    return picks[Math.floor(Math.random() * top)]
  }
  let outbound = -1
  for (let pos = 0; pos <= legCount; pos++) {
    const f = fixed.get(pos)
    if (f) { seq.push(f); continue }
    if (pending.length) { seq.push(pending.shift()!); continue }
    const back = seq[pos - 2]
    if (req.roundTrips && back && outbound === pos - 1 && fixed.get(pos + 1)?.ident !== back.ident) {
      seq.push(back); outbound = -1; continue
    }
    const future = [...fixed].filter(([p, a]) => p > pos && a.ident !== end?.ident).map(([, a]) => a)
    seq.push(pickFill(fixed.get(pos + 1) ?? null, future))
    outbound = pos
  }
  if (seq.length < 2) throw new Error('A trip needs at least two airports.')
  for (let i = 1; i < seq.length; i++) {
    if (seq[i].ident === seq[i - 1].ident) throw new Error(`${seq[i].ident} appears twice in a row.`)
  }

  const seen = new Map<string, AirportRow>()
  const findPickup = (at: AirportRow, to: AirportRow): AirportRow | null => {
    const used = new Set([...seq.map(a => a.ident), ...seen.keys()])
    const near = db.all<AirportRow>(
      `SELECT DISTINCT a.ident,a.name,a.municipality,a.iso_country,a.continent,a.latitude_deg,a.longitude_deg,a.elevation_ft
       FROM airports a WHERE a.type IN ('large_airport','medium_airport','small_airport') AND a.icao_code IS NOT NULL
         AND a.ident NOT IN (SELECT ident FROM restricted_airports)
         AND a.latitude_deg BETWEEN ? AND ? AND a.longitude_deg BETWEEN ? AND ? LIMIT 120`,
      at.latitude_deg - 0.9, at.latitude_deg + 0.9, at.longitude_deg - 1.2, at.longitude_deg + 1.2)
      .filter(a => !used.has(a.ident) && (!sceneryPool || sceneryPool.includes(a.ident))
        && dist(at, a) >= 5 && dist(at, a) <= 60 && dist(a, to) <= limit && runwayOk(a)
        && canFlyTrip(a, to, fleet, company, true))
    return near.length ? near[Math.floor(Math.random() * near.length)] : null
  }

  let endRepo = false
  if (end && !locked.has(legCount) && Math.random() < 0.4) {
    const prevStop = seq[seq.length - 2], p = findPickup(end, prevStop)
    if (p && canFlyTrip(prevStop, p, fleet, company, true)) { seq[seq.length - 1] = p; endRepo = true }
  }

  const hops: { dep: AirportRow; arr: AirportRow; fuel: boolean; leg: number; locked?: boolean }[] = []
  seq.slice(1).forEach((arr, i) => {
    const dep = seq[i]
    if (locked.has(i + 1)) { hops.push({ dep, arr, fuel: false, leg: i + 1, locked: true }); return }
    if (dist(dep, arr) <= limit) { hops.push({ dep, arr, fuel: false, leg: i + 1 }); return }
    const f = findFuelStop(db, dep.latitude_deg, dep.longitude_deg, arr.latitude_deg, arr.longitude_deg,
      fleet.maxRangeNm, fleet.minRunwayFt, dep.ident, arr.ident, a => inServiceArea(a, fleet, company))
    if (!f) throw new Error(`${dep.ident} to ${arr.ident} is too far for a ${fleet.type} and no fuel stop was found. Add a stop.`)
    const fs = lookup(f)
    hops.push({ dep, arr: fs, fuel: true, leg: i + 1 }, { dep: fs, arr, fuel: false, leg: i + 1 })
  })

  for (const p of [start, ...stops, ...(end ? [end] : [])]) {
    if (!runwayOk(p)) warnings.push(`${p.ident}: runways may be too short for a ${fleet.type} (needs ${fleet.minRunwayFt} ft).`)
  }
  for (const h of hops) {
    if (!h.locked && !canFlyTrip(h.dep, h.arr, fleet, company, true)) {
      warnings.push(`${h.dep.ident} to ${h.arr.ident}: not normally an allowed route for this operator (cabotage or service area).`)
    }
  }

  const days = Math.max(1, Math.min(req.days ?? 1, legCount))
  const dayOf = (leg: number) => Math.floor(((leg - 1) * days) / legCount) + 1
  const make = (dep: AirportRow, arr: AirportRow, fields: Partial<GeneratedMission>): GeneratedMission => {
    const d = dist(dep, arr)
    return {
      career_id: careerId, mission_type: 'charter_request', status: 'pending', client_name: '', pax_count: 0,
      departure_icao: dep.ident, arrival_icao: arr.ident, fuel_stop_icao: null,
      aircraft_type: fleet.type, tail_number: tail,
      estimated_block_time_min: estimateBlockMin(d, fleet.category), estimated_dist_nm: Math.round(d),
      requires_customs_stop: checkCustoms(db, dep.iso_country, arr.iso_country, dep.ident, arr.ident).needsStop ? 1 : 0,
      customs_stop_icao: null, is_empty_leg: 0, revenue_mission_id: null, notes: null, ...fields,
    }
  }
  const legs: GeneratedMission[] = []
  const meta: TripLegMeta[] = []
  const add = (l: GeneratedMission, m: TripLegMeta, dep: AirportRow, arr: AirportRow) => {
    legs.push(l); meta.push(m); seen.set(dep.ident, dep); seen.set(arr.ident, arr)
  }

  if (start.ident !== here.ident) {
    if (dist(here, start) > limit) throw new Error(`The aircraft is at ${here.ident}, too far from ${start.ident} to position. Start the trip from ${here.ident}.`)
    add(make(here, start, {
      mission_type: 'ferry', is_empty_leg: 1, notes: `Trip: positioning to ${start.ident}`,
    }), { day: 0, leg: 0, kind: 'position', fuel: false }, here, start)
  }

  const styleName = req.clientStyle ?? 'one'
  const style = STYLES[styleName]
  const roundTrip = !!req.roundTrips && styleName !== 'single'
  const prefs = loadFlownPrefs(db, careerId)
  const inPlan = new Set<string>()
  type Client = { type: MissionType; name: string; pax: number }

  const chooseClient = (at: AirportRow, to: AirportRow, canRepo: boolean): { client: Client; board: AirportRow | null } => {
    if (Math.random() < 0.35) {
      const used = new Set([...seq.map(a => a.ident), ...seen.keys()])
      for (const [name, list] of Object.entries(prefs).sort(() => Math.random() - 0.5)) {
        const home = list[0] ? db.get<AirportRow>('SELECT * FROM airports WHERE ident=?', list[0]) : undefined
        if (inPlan.has(name) || !home?.latitude_deg) continue
        const d = dist(at, home)
        const reachable = d < 5 || (canRepo && d <= 60 && !used.has(home.ident) && (!sceneryPool || sceneryPool.includes(home.ident))
          && dist(home, to) <= limit && runwayOk(home) && canFlyTrip(home, to, fleet, company, true))
        if (!reachable) continue
        const type = pickMissionType(company.clientTypes)
        inPlan.add(name)
        return { client: { type, name, pax: pickPax(type, fleet.maxPax) }, board: d < 5 ? null : home }
      }
    }
    let name = pickClientName(db, careerId)
    for (let i = 0; i < 4 && inPlan.has(name); i++) name = pickClientName(db, careerId)
    inPlan.add(name)
    const type = pickMissionType(company.clientTypes)
    return { client: { type, name, pax: pickPax(type, fleet.maxPax) }, board: null }
  }

  let client: Client | null = null
  let origin = start.ident
  let prev: (typeof hops)[number] | null = null
  let clientLegs = 0
  for (const h of hops) {
    if (h.locked) {
      for (const i of groupOf(h.leg)) {
        const l = prevPlan!.legs[i]
        add({ ...l, notes: l.notes?.replace(/Day \d+ of \d+/, `Day ${dayOf(h.leg)} of ${days}`) ?? null },
          { ...prevPlan!.meta[i], day: dayOf(h.leg) }, lookup(l.departure_icao), lookup(l.arrival_icao))
      }
      let li = legs.length - 1
      while (meta[li].kind !== 'trip') li--
      const last = legs[li]
      client = { type: last.mission_type, name: last.client_name, pax: last.pax_count }
      const run = new Set<number>()
      for (let i = legs.length - 1; i >= 0 && (meta[i].kind !== 'trip' || legs[i].client_name === client.name); i--) {
        if (meta[i].kind === 'trip') { run.add(meta[i].leg); origin = legs[i].departure_icao; inPlan.add(legs[i].client_name) }
      }
      clientLegs = run.size
      prev = h
      continue
    }
    let dep = h.dep
    if (!client) {
      client = chooseClient(dep, h.arr, false).client
      origin = dep.ident
    } else if (prev && prev.leg !== h.leg && !h.fuel) {
      const outAndBack = roundTrip && dep.ident !== origin
      const finished = roundTrip && dep.ident === origin && clientLegs >= 2
      const swap = !outAndBack && (finished || clientLegs >= style.maxRun
        || (client.pax < 2 && !style.lone) || Math.random() < style.swap)
      if (outAndBack) { }
      else if (!swap) {
        if (client.pax >= 2 && Math.random() < style.drop) client = { ...client, pax: client.pax - 1 }
      } else {
        const pick = chooseClient(dep, h.arr, true)
        client = pick.client
        clientLegs = 0
        origin = dep.ident
        const p = pick.board ?? (Math.random() < style.repo ? findPickup(dep, h.arr) : null)
        if (p) {
          add(make(dep, p, {
            mission_type: 'ferry', is_empty_leg: 1,
            notes: `Trip: repositioning to pick up ${client.name} at ${p.ident}`,
          }), { day: dayOf(h.leg), leg: h.leg, kind: 'pickup', fuel: false }, dep, p)
          dep = p
        }
      }
    }
    add(make(dep, h.arr, {
      mission_type: client.type, client_name: client.name, pax_count: client.pax,
      notes: `Trip: leg ${h.leg} of ${legCount} · Day ${dayOf(h.leg)} of ${days}${h.fuel ? ' · fuel stop' : ''}`,
    }), { day: dayOf(h.leg), leg: h.leg, kind: 'trip', fuel: h.fuel }, dep, h.arr)
    if (!prev || prev.leg !== h.leg) clientLegs++
    prev = h
  }

  if (endRepo) add(make(seq[seq.length - 1], end!, {
    mission_type: 'ferry', is_empty_leg: 1, notes: `Trip: repositioning to ${end!.ident}`,
  }), { day: dayOf(legCount), leg: legCount, kind: 'position', fuel: false }, seq[seq.length - 1], end!)

  if (!end && Math.random() < 0.4) {
    const last = seq[seq.length - 1], p = findPickup(last, last)
    if (p) add(make(last, p, {
      mission_type: 'ferry', is_empty_leg: 1, notes: `Trip: repositioning to ${p.ident}`,
    }), { day: dayOf(legCount), leg: 0, kind: 'position', fuel: false }, last, p)
  }

  const clientPrefs: Record<string, string[]> = {}
  legs.forEach((l, i) => {
    if (meta[i].kind !== 'trip') return
    const list = (clientPrefs[l.client_name] ??= prefs[l.client_name] ? [...prefs[l.client_name]] : [l.departure_icao])
    if (!meta[i].fuel && !list.includes(l.arrival_icao) && list.length < 5) list.push(l.arrival_icao)
  })

  return {
    legs, meta, days, warnings, aircraftType: fleet.type, legCount,
    clientPrefs, returning: Object.keys(clientPrefs).filter(n => prefs[n]),
    startIdent: start.ident, endIdent: end?.ident ?? null,
    longestLegNm: Math.round(Math.max(...seq.slice(1).map((a, i) => dist(seq[i], a)))),
    nonstopFactor: limit / fleet.maxRangeNm,
    airports: Object.fromEntries([...seen].map(([k, a]) => [k, { name: a.name, lat: a.latitude_deg, lon: a.longitude_deg }])),
    totalNm: legs.reduce((s, l) => s + l.estimated_dist_nm, 0),
    totalBlockMin: legs.reduce((s, l) => s + l.estimated_block_time_min, 0),
  }
}

export function saveTrip(db: SkyDB, careerId: number, legs: GeneratedMission[], clientPrefs: Record<string, string[]> = {}): void {
  if (db.get("SELECT 1 FROM missions WHERE career_id=? AND status IN ('accepted','in_progress')", careerId)) {
    throw new Error('Finish or cancel your active trip before starting a trip.')
  }
  db.transaction(() => {
    for (const m of legs) {
      db.run(
        `INSERT INTO missions
          (career_id,mission_type,status,client_name,pax_count,departure_icao,arrival_icao,fuel_stop_icao,
           aircraft_type,tail_number,estimated_block_time_min,estimated_dist_nm,
           requires_customs_stop,customs_stop_icao,is_empty_leg,revenue_mission_id,notes,accepted_at)
         VALUES(?,?,'accepted',?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'))`,
        [m.career_id, m.mission_type, m.client_name, m.pax_count, m.departure_icao, m.arrival_icao, m.fuel_stop_icao,
         m.aircraft_type, m.tail_number, m.estimated_block_time_min, m.estimated_dist_nm,
         m.requires_customs_stop, m.customs_stop_icao, m.is_empty_leg, null, m.notes])
    }
    db.run(
      `INSERT INTO settings (key, career_id, value, updated_at) VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(key, career_id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [PREFS_KEY, careerId, JSON.stringify({ ...loadPrefs(db, careerId), ...clientPrefs })])
    for (const [name, list] of Object.entries(clientPrefs)) {
      db.run("UPDATE clients SET preferred_airports = ? WHERE career_id = ? AND first_name || ' ' || last_name = ?", [list.join(','), careerId, name])
    }
  })()
  db.save()
}

export function tripChain(db: SkyDB, careerId: number) {
  const rows = db.all<{ id: number; departure_icao: string; arrival_icao: string; aircraft_type: string; revenue_mission_id: number | null }>(
    `SELECT * FROM missions WHERE career_id = ? AND status IN ('accepted','in_progress','queued')
     ORDER BY CASE status WHEN 'queued' THEN 1 ELSE 0 END, accepted_at ASC, id ASC`,
    careerId
  )
  const chain = rows.slice(0, 1)
  const used = new Set(chain.map(r => r.id))
  while (chain.length) {
    const last = chain[chain.length - 1]
    const next = rows.find(r => r.id === last.revenue_mission_id && !used.has(r.id))
      ?? rows.find(r => !used.has(r.id) && r.departure_icao === last.arrival_icao)
    if (!next) break
    chain.push(next)
    used.add(next.id)
  }
  return chain
}

export function setTripTail(db: SkyDB, careerId: number, missionId: number, tail: string): void {
  const chain = tripChain(db, careerId)
  const at = chain.findIndex(m => m.id === missionId)
  const later = at < 0 ? [] : chain.slice(at + 1).filter(m => m.aircraft_type === chain[at].aircraft_type)
  for (const id of [missionId, ...later.map(m => m.id)]) db.run('UPDATE missions SET tail_number = ? WHERE id = ?', [tail, id])
}

export function dropStrandedLegs(db: SkyDB): void {
  db.run(`UPDATE missions SET status = 'cancelled' WHERE status = 'queued' AND id NOT IN
    (SELECT revenue_mission_id FROM missions WHERE revenue_mission_id IS NOT NULL AND status IN ('accepted','in_progress'))`)
}

export function placeSecondHalf(db: SkyDB, firstId: number, secondId: number): void {
  db.run("UPDATE missions SET accepted_at = datetime('now') WHERE id = ? AND accepted_at IS NULL", [firstId])
  db.run(`UPDATE missions SET accepted_at = datetime(missions.accepted_at, '+1 second')
    WHERE status = 'accepted' AND id NOT IN (?, ?) AND EXISTS (SELECT 1 FROM missions f WHERE f.id = ?
      AND f.career_id = missions.career_id
      AND (missions.accepted_at > f.accepted_at OR (missions.accepted_at = f.accepted_at AND missions.id > f.id)))`,
    [firstId, secondId, firstId])
  db.run(`UPDATE missions SET (accepted_at, revenue_mission_id) =
    (SELECT accepted_at, revenue_mission_id FROM missions WHERE id = ?) WHERE id = ?`, [firstId, secondId])
  db.run('UPDATE missions SET revenue_mission_id = NULL WHERE id = ?', [firstId])
}

export function relinkSplitRepositions(db: SkyDB): void {
  for (const r of db.all<{ first: number; second: number; revenue: number }>(
    `SELECT a.id AS first, b.id AS second, p.id AS revenue FROM missions a
     JOIN missions p ON p.id = a.revenue_mission_id AND p.status = 'queued' AND p.departure_icao != a.arrival_icao
     JOIN missions b ON b.career_id = a.career_id AND b.is_empty_leg = 1 AND b.revenue_mission_id IS NULL
       AND b.status = 'accepted' AND b.departure_icao = a.arrival_icao AND b.arrival_icao = p.departure_icao
     WHERE a.status IN ('accepted','in_progress')`)) {
    db.run('UPDATE missions SET revenue_mission_id = ? WHERE id = ?', [r.revenue, r.second])
    db.run('UPDATE missions SET revenue_mission_id = NULL WHERE id = ?', [r.first])
  }
}
