import { CRUISE_SPEEDS } from '../../renderer/src/lib/cruiseSpeeds'
import type { SkyDB } from '../database/db'
import type { CompanyConfig } from '../../renderer/src/types'
import { haversineNm } from '../utils/geo'
import { canFlyTrip, homeMarket, inServiceArea, domicileIcaos, nonstopLimitNm, companyHubs, type Place } from './routeRules'

type Apt = Place & { ident: string; latitude_deg: number; longitude_deg: number }

function domicileAirports(db: SkyDB, company: CompanyConfig): Apt[] {
  const ids = domicileIcaos(company)
  if (!ids.length) return []
  return db.all<Apt>(`SELECT ident, latitude_deg, longitude_deg, iso_country, continent FROM airports WHERE ident IN (${ids.map(() => '?').join(',')}) AND ident NOT IN (SELECT ident FROM restricted_airports)`, ...ids)
}

const HUB_RADIUS_NM = 30
type Hub = Apt & { target: number; count: number }
const nmBetween = (a: { latitude_deg: number; longitude_deg: number }, b: { latitude_deg: number; longitude_deg: number }) =>
  haversineNm(a.latitude_deg, a.longitude_deg, b.latitude_deg, b.longitude_deg)
function hubAt(hubs: Hub[], p: { latitude_deg: number; longitude_deg: number }): Hub | undefined {
  let best: Hub | undefined, bestNm = HUB_RADIUS_NM
  for (const h of hubs) { const d = nmBetween(h, p); if (d <= bestNm) { best = h; bestNm = d } }
  return best
}

function loadHubs(db: SkyDB, careerId: number, company: CompanyConfig): Hub[] {
  const shares = companyHubs(company)
  if (!shares.length) return []
  const rows = db.all<Apt>(`SELECT ident, latitude_deg, longitude_deg, iso_country, continent FROM airports
    WHERE ident IN (${shares.map(() => '?').join(',')}) AND ident NOT IN (SELECT ident FROM restricted_airports)`, ...shares.map(s => s.icao))
  const tails = db.all<{ latitude_deg: number; longitude_deg: number }>(
    'SELECT a.latitude_deg, a.longitude_deg FROM fleet f JOIN airports a ON a.ident = f.current_base WHERE f.career_id = ?', careerId)
  const hubs = rows.map(r => ({ ...r, target: Math.round((shares.find(s => s.icao === r.ident)?.share ?? 0) * tails.length), count: 0 }))
  for (const t of tails) { const h = hubAt(hubs, t); if (h) h.count++ }
  return hubs
}

function ferryTail(db: SkyDB, careerId: number, t: Apt & { id: number; tail_number: string }, dest: Apt, category: string): void {
  const now = Date.now()
  const blockHours = nmBetween(t, dest) / (CRUISE_SPEEDS[category] ?? 440) + 0.75
  const arrived = toSqliteIso(new Date(now + blockHours * 3_600_000))
  db.run(
    `INSERT INTO fleet_history (career_id, tail_number, departure_icao, arrival_icao, departed_at, arrived_at, is_empty_leg, block_time_min)
     VALUES (?,?,?,?,?,?,1,?)`,
    [careerId, t.tail_number, t.ident, dest.ident, toSqliteIso(new Date(now)), arrived, Math.round(blockHours * 60)])
  db.run('UPDATE fleet SET current_base = ?, sim_clock = ? WHERE id = ?', [dest.ident, arrived, t.id])
  db.run('UPDATE careers SET current_base = ? WHERE id = ? AND current_tail = ?', [dest.ident, careerId, t.tail_number])
}

function nearest(from: Apt, list: Apt[], maxNm: number): Apt | undefined {
  let best: Apt | undefined, bestNm = maxNm
  for (const a of list) {
    const d = haversineNm(from.latitude_deg, from.longitude_deg, a.latitude_deg, a.longitude_deg)
    if (d >= 60 && d <= bestNm) { best = a; bestNm = d }
  }
  return best
}

export { CRUISE_SPEEDS }

const AOG_REASONS = [
  'Bird strike (engine inspection required)',
  'Hydraulic system fault (grounded for repair)',
  'Avionics write-up (nav system offline)',
  'Tire damage on landing (maintenance required)',
  'MEL item (awaiting part delivery)',
  'Fuel leak detected (precautionary grounding)',
  'Windshield crack (awaiting replacement)',
]

function toSqliteIso(date: Date): string {
  return date.toISOString().replace('T', ' ').slice(0, 19)
}

function nowIso(): string { return toSqliteIso(new Date()) }

function addHoursToIso(isoStr: string, hours: number): string {
  const normalized = isoStr.includes('T') ? isoStr : isoStr.replace(' ', 'T') + 'Z'
  const ms = new Date(normalized).getTime()
  if (isNaN(ms)) return nowIso()
  return toSqliteIso(new Date(ms + hours * 3_600_000))
}

interface FleetRow {
  id: number; tail_number: string; aircraft_type: string
  current_base: string; status: string; total_hours: number; hours_since_maint: number
  aog_until: string | null; next_maintenance_at: string | null; sim_clock: string | null
}

export function maintIntervalHours(company: CompanyConfig | null): number {
  return company?.maintenanceBases?.[0]?.intervalHours ?? 400
}

function isoMs(isoStr: string): number {
  const normalized = isoStr.includes('T') ? isoStr : isoStr.replace(' ', 'T') + 'Z'
  return new Date(normalized).getTime()
}

function stableRandom(tailId: number, clockMs: number): number {
  let h = Math.imul(tailId ^ Math.floor(clockMs / 60_000), 2654435761) | 0
  h = Math.imul(h ^ (h >>> 16), 2246822519) | 0
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296
}

const MAX_LEGS_PER_TICK = 6

export function simulateFleetTick(
  db: SkyDB,
  careerId: number,
  company: CompanyConfig,
  pilotTail: string | null
): void {
  const tails = db.all<FleetRow>(
    "SELECT * FROM fleet WHERE career_id = ? AND tail_number != ? AND aircraft_type != ''",
    careerId, pilotTail ?? '__none__'
  )
  const maintInterval = maintIntervalHours(company)
  const now = Date.now()
  const market = homeMarket(company)
  const domiciles = domicileAirports(db, company)
  const hubs = loadHubs(db, careerId, company)

  for (const tail of tails) {
    if (!tail.sim_clock) {
      db.run('UPDATE fleet SET sim_clock = ? WHERE id = ?', [nowIso(), tail.id])
      continue
    }
    let clockMs = isoMs(tail.sim_clock)
    if (isNaN(clockMs)) clockMs = now

    if (tail.status === 'aog') {
      if (!tail.aog_until || isoMs(tail.aog_until) > now) continue
      clockMs = Math.max(clockMs, isoMs(tail.aog_until))
      db.run(
        "UPDATE fleet SET status = 'available', aog_reason = NULL, aog_until = NULL, sim_clock = ? WHERE id = ?",
        [toSqliteIso(new Date(clockMs)), tail.id]
      )
      tail.status = 'available'
    }

    if (tail.status === 'maintenance') {
      if (!tail.next_maintenance_at || isoMs(tail.next_maintenance_at) > now) continue
      clockMs = Math.max(clockMs, isoMs(tail.next_maintenance_at))
      db.run(
        "UPDATE fleet SET status = 'available', hours_since_maint = 0, aog_reason = NULL, last_maintenance_at = ?, next_maintenance_at = NULL, sim_clock = ? WHERE id = ?",
        [toSqliteIso(new Date(clockMs)), toSqliteIso(new Date(clockMs)), tail.id]
      )
      tail.status = 'available'
      tail.hours_since_maint = 0
    }

    if (tail.status !== 'available') continue

    const ft = company.fleet.find(f => f.type === tail.aircraft_type)
    if (!ft) continue
    const speed = CRUISE_SPEEDS[ft.category] ?? 440

    let base = tail.current_base
    let totalHours = tail.total_hours
    let sinceMaint = tail.hours_since_maint
    let status = 'available'
    let aogReason: string | null = null
    let aogUntil: string | null = null
    let nextMaintAt: string | null = null
    let legs = 0

    while (status === 'available' && legs < MAX_LEGS_PER_TICK) {
      const dep = db.get<Apt>(
        'SELECT ident, latitude_deg, longitude_deg, iso_country, continent FROM airports WHERE ident = ?', base
      )
      if (!dep?.latitude_deg) break

      const here = hubAt(hubs, dep)
      const [minH, spanH] = !here ? [1, 4] : here.count <= here.target ? [6, 8] : [1, 2]
      const departMs = clockMs + (minH + stableRandom(tail.id, clockMs) * spanH) * 3_600_000
      if (departMs >= now) break

      const rangeNm = ft.maxRangeNm * (0.25 + Math.random() * 0.45)
      const degSpread = Math.min(rangeNm / 55, 18)
      const candidates = db.all<Apt>(
        `SELECT ident, latitude_deg, longitude_deg, iso_country, continent FROM airports
         WHERE type IN ('medium_airport','large_airport') AND icao_code IS NOT NULL AND ident != ?
           AND ident NOT IN (SELECT ident FROM restricted_airports)
           AND latitude_deg BETWEEN ? AND ? AND longitude_deg BETWEEN ? AND ?
           AND EXISTS(SELECT 1 FROM runways r WHERE r.airport_ident = ident AND r.length_ft >= ? AND r.closed = 0)
         ORDER BY RANDOM() LIMIT 150`,
        base,
        dep.latitude_deg - degSpread, dep.latitude_deg + degSpread,
        dep.longitude_deg - degSpread, dep.longitude_deg + degSpread,
        ft.minRunwayFt
      ).filter(a => {
        const d = haversineNm(dep.latitude_deg, dep.longitude_deg, a.latitude_deg, a.longitude_deg)
        return d >= 60 && d <= rangeNm && canFlyTrip(dep, a, ft, company, true)
      })
      const pick = (list: Apt[]) => list.length ? list[Math.floor(Math.random() * list.length)] : undefined
      let arr: Apt | undefined
      if (!market.has(dep.iso_country) && Math.random() < 0.8) {
        arr = nearest(dep, domiciles.filter(d => inServiceArea(d, ft, company)), nonstopLimitNm(ft.maxRangeNm))
          ?? pick(candidates.filter(a => market.has(a.iso_country)))
      }
      let empty = 0
      if (!arr && hubs.length) {
        const limit = nonstopLimitNm(ft.maxRangeNm)
        const reachable = hubs.filter(h => h !== here && inServiceArea(h, ft, company) && nmBetween(dep, h) >= 60 && nmBetween(dep, h) <= limit)
        const short = reachable.filter(h => h.count < h.target)
          .sort((a, b) => (b.target - b.count) - (a.target - a.count) || nmBetween(dep, a) - nmBetween(dep, b))
        const arriveLocalHour = (new Date(departMs).getUTCHours() + 2 + dep.longitude_deg / 15 + 48) % 24
        if (short.length && Math.random() < Math.min(0.6, 0.2 * (short[0].target - short[0].count))) arr = short[0]
        else if (!here && (arriveLocalHour >= 20 || arriveLocalHour < 6) && Math.random() < 0.5) arr = nearest(dep, reachable, limit)
        if (arr) empty = 1
      }
      arr ??= pick(candidates)
      if (!arr) break
      const dist = haversineNm(dep.latitude_deg, dep.longitude_deg, arr.latitude_deg, arr.longitude_deg)
      const blockHours = dist / speed + 0.75
      const arriveMs = departMs + blockHours * 3_600_000
      if (arriveMs > now) break

      db.run(
        `INSERT INTO fleet_history
           (career_id, tail_number, departure_icao, arrival_icao, departed_at, arrived_at, is_empty_leg, block_time_min)
         VALUES (?,?,?,?,?,?,?,?)`,
        [careerId, tail.tail_number, base, arr.ident,
         toSqliteIso(new Date(departMs)), toSqliteIso(new Date(arriveMs)), empty, Math.round(blockHours * 60)]
      )
      legs++
      if (here) here.count--
      const to = hubAt(hubs, arr)
      if (to) to.count++
      base = arr.ident
      totalHours += blockHours
      sinceMaint += blockHours
      clockMs = arriveMs

      if (sinceMaint >= maintInterval) {
        status = 'maintenance'
        sinceMaint = 0
        nextMaintAt = addHoursToIso(toSqliteIso(new Date(arriveMs)), 1.5 + Math.random() * 3)
      } else if (Math.random() < 0.04) {
        status = 'aog'
        aogReason = AOG_REASONS[Math.floor(Math.random() * AOG_REASONS.length)]
        aogUntil = addHoursToIso(toSqliteIso(new Date(arriveMs)), 0.5 + Math.random() * 2.5)
      }
    }

    if (legs === MAX_LEGS_PER_TICK && status === 'available') clockMs = Math.max(clockMs, now - 3_600_000)
    if (legs === 0 && clockMs === isoMs(tail.sim_clock)) continue

    db.run(
      `UPDATE fleet SET current_base = ?, total_hours = ?, hours_since_maint = ?, status = ?,
         aog_reason = ?, aog_until = ?, next_maintenance_at = ?, sim_clock = ?
       WHERE id = ?`,
      [base, totalHours, sinceMaint, status, aogReason, aogUntil, nextMaintAt, toSqliteIso(new Date(clockMs)), tail.id]
    )
  }
}

export function sendStrandedTailsHome(db: SkyDB, careerId: number, company: CompanyConfig): { moved: string[]; missionsDeleted: number } {
  const domiciles = domicileAirports(db, company)
  const restricted = new Set(db.all<{ ident: string }>('SELECT ident FROM restricted_airports').map(r => r.ident))
  const busy = new Set(db.all<{ tail_number: string }>(
    "SELECT tail_number FROM missions WHERE career_id = ? AND status IN ('accepted','queued')", careerId).map(r => r.tail_number))
  const tails = db.all<Apt & { id: number; tail_number: string; aircraft_type: string }>(
    `SELECT f.id, f.tail_number, f.aircraft_type, a.ident, a.latitude_deg, a.longitude_deg, a.iso_country, a.continent
     FROM fleet f JOIN airports a ON a.ident = f.current_base WHERE f.career_id = ?`, careerId)
  const moved: string[] = []
  for (const t of tails) {
    const ft = company.fleet.find(f => f.type === t.aircraft_type)
    if (!ft || busy.has(t.tail_number) || (inServiceArea(t, ft, company) && !restricted.has(t.ident))) continue
    const home = nearest(t, domiciles.filter(d => inServiceArea(d, ft, company)), Infinity)
    if (!home) continue
    ferryTail(db, careerId, t, home, ft.category)
    moved.push(`${t.tail_number} (${t.aircraft_type}) ${t.ident} -> ${home.ident}`)
  }

  const pending = db.all<{ id: number; aircraft_type: string; is_empty_leg: number; revenue_mission_id: number | null; dep: string; arr: string; dc: string; dk: string; ac: string; ak: string }>(
    `SELECT m.id, m.aircraft_type, m.is_empty_leg, m.revenue_mission_id, m.departure_icao dep, m.arrival_icao arr,
            d.iso_country dc, d.continent dk, a.iso_country ac, a.continent ak
     FROM missions m JOIN airports d ON d.ident = m.departure_icao JOIN airports a ON a.ident = m.arrival_icao
     WHERE m.career_id = ? AND m.status IN ('pending','generated')`, careerId)
  let missionsDeleted = 0
  for (const m of pending) {
    const ft = company.fleet.find(f => f.type === m.aircraft_type)
    const legal = !ft || canFlyTrip({ iso_country: m.dc, continent: m.dk }, { iso_country: m.ac, continent: m.ak }, ft, company, !m.is_empty_leg)
    if (legal && !restricted.has(m.dep) && !restricted.has(m.arr)) continue
    const ids = [m.id, m.revenue_mission_id].filter((x): x is number => x != null)
    for (const id of ids) db.run("DELETE FROM missions WHERE (id = ? OR revenue_mission_id = ?) AND status IN ('pending','generated')", [id, id])
    missionsDeleted++
  }
  return { moved, missionsDeleted }
}

export function rebalanceToHubs(db: SkyDB, careerId: number, company: CompanyConfig): string[] {
  const hubs = loadHubs(db, careerId, company)
  const pilotTail = db.get<{ t: string | null }>('SELECT current_tail t FROM careers WHERE id = ?', careerId)?.t
  const busy = new Set(db.all<{ tail_number: string }>(
    "SELECT tail_number FROM missions WHERE career_id = ? AND status IN ('accepted','queued')", careerId).map(r => r.tail_number))
  const free = db.all<Apt & { id: number; tail_number: string; aircraft_type: string }>(
    `SELECT f.id, f.tail_number, f.aircraft_type, a.ident, a.latitude_deg, a.longitude_deg, a.iso_country, a.continent
     FROM fleet f JOIN airports a ON a.ident = f.current_base WHERE f.career_id = ? AND f.status = 'available'`, careerId)
    .filter(t => t.tail_number !== pilotTail && !busy.has(t.tail_number) && !hubAt(hubs, t))
  const moved: string[] = []
  for (const h of [...hubs].sort((a, b) => (b.target - b.count) - (a.target - a.count))) {
    while (h.count < h.target) {
      let best = -1, bestNm = Infinity
      free.forEach((t, i) => {
        const ft = company.fleet.find(f => f.type === t.aircraft_type)
        const d = nmBetween(t, h)
        if (ft && inServiceArea(h, ft, company) && d <= nonstopLimitNm(ft.maxRangeNm) && d < bestNm) { best = i; bestNm = d }
      })
      if (best < 0) break
      const [t] = free.splice(best, 1)
      ferryTail(db, careerId, t, h, company.fleet.find(f => f.type === t.aircraft_type)!.category)
      h.count++
      moved.push(`${t.tail_number} ${t.ident} -> ${h.ident}`)
    }
  }
  return moved
}
