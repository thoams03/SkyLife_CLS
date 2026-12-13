import type { SkyDB } from '../database/db'

function makeTrack(
  lat1: number, lon1: number, lat2: number, lon2: number,
  steps = 40, cruiseAltFt = 39000, cruiseKt = 415
): [number, number, number, number][] {
  const track: [number, number, number, number][] = []
  const airportAlt = 500

  for (let i = 0; i <= steps; i++) {
    const t = i / steps

    const lat = +(lat1 + (lat2 - lat1) * t + Math.sin(t * Math.PI) * (Math.random() - 0.5) * 0.08).toFixed(5)
    const lon = +(lon1 + (lon2 - lon1) * t + Math.sin(t * Math.PI) * (Math.random() - 0.5) * 0.08).toFixed(5)

    let alt: number
    if (t < 0.04 || t > 0.96) {
      alt = airportAlt
    } else if (t < 0.28) {
      const c = (t - 0.04) / 0.24
      alt = airportAlt + (cruiseAltFt - airportAlt) * (1 - Math.pow(1 - c, 2.2))
    } else if (t < 0.72) {
      alt = cruiseAltFt + (Math.random() - 0.5) * 400
    } else {
      const d = (t - 0.72) / 0.24
      alt = cruiseAltFt - (cruiseAltFt - airportAlt) * Math.pow(d, 1.8)
    }

    let spd: number
    if (t < 0.04 || t > 0.96) {
      spd = 10 + Math.random() * 15
    } else if (t < 0.12) {
      spd = (t - 0.04) / 0.08 * cruiseKt * 0.7
    } else if (t < 0.28) {
      spd = cruiseKt * 0.7 + ((t - 0.12) / 0.16) * cruiseKt * 0.3
    } else if (t < 0.72) {
      spd = cruiseKt + (Math.random() - 0.5) * 18
    } else if (t < 0.88) {
      spd = cruiseKt - ((t - 0.72) / 0.16) * cruiseKt * 0.35
    } else {
      spd = cruiseKt * 0.65 - ((t - 0.88) / 0.08) * cruiseKt * 0.55
    }

    track.push([lat, lon, +alt.toFixed(0), +Math.max(0, spd).toFixed(0)])
  }
  return track
}

function offsetDate(daysAgo: number, totalMinutesFromMidnight: number): string {
  const d = new Date()
  d.setDate(d.getDate() - daysAgo)
  d.setHours(0, 0, 0, 0)
  d.setMinutes(totalMinutesFromMidnight)
  return d.toISOString().replace('T', ' ').slice(0, 19)
}

interface SeedFlight {
  dep: string; arr: string
  depLat: number; depLon: number; arrLat: number; arrLon: number
  aircraftType: string; tail: string
  blockMin: number; flightMin: number; pax: number; clientName: string | null
  isEmptyLeg: number; daysAgo: number; depMinute: number
  cruiseAlt?: number; cruiseKt?: number
  landingVs?: number; landingG?: number
}

const FLIGHTS: SeedFlight[] = [
  { dep:'KTEB', arr:'KBOS', depLat:40.8501, depLon:-74.0608, arrLat:42.3643, arrLon:-71.0052,
    aircraftType:'Phenom 300E', tail:'N300SL', blockMin:75, flightMin:55,
    pax:3, clientName:'James Hartwell', isEmptyLeg:0, daysAgo:21, depMinute:540, landingVs:-142, landingG:1.14 },
  { dep:'KBOS', arr:'KTEB', depLat:42.3643, depLon:-71.0052, arrLat:40.8501, arrLon:-74.0608,
    aircraftType:'Phenom 300E', tail:'N300SL', blockMin:80, flightMin:58,
    pax:3, clientName:'James Hartwell', isEmptyLeg:0, daysAgo:20, depMinute:1020, landingVs:-188, landingG:1.19 },
  { dep:'KTEB', arr:'KMIA', depLat:40.8501, depLon:-74.0608, arrLat:25.7959, arrLon:-80.2870,
    aircraftType:'Phenom 300E', tail:'N300SL', blockMin:185, flightMin:162,
    pax:4, clientName:'Sophia Renner', isEmptyLeg:0, daysAgo:18, depMinute:480, landingVs:-96, landingG:1.09 },
  { dep:'KMIA', arr:'KTEB', depLat:25.7959, depLon:-80.2870, arrLat:40.8501, arrLon:-74.0608,
    aircraftType:'Phenom 300E', tail:'N300SL', blockMin:190, flightMin:165,
    pax:2, clientName:'Sophia Renner', isEmptyLeg:0, daysAgo:17, depMinute:840, landingVs:-310, landingG:1.31 },
  { dep:'KTEB', arr:'KORD', depLat:40.8501, depLon:-74.0608, arrLat:41.9742, arrLon:-87.9073,
    aircraftType:'Phenom 300E', tail:'N300SL', blockMin:145, flightMin:120,
    pax:5, clientName:'Marcus Chen', isEmptyLeg:0, daysAgo:14, depMinute:420, landingVs:-174, landingG:1.17 },
  { dep:'KORD', arr:'KTEB', depLat:41.9742, depLon:-87.9073, arrLat:40.8501, arrLon:-74.0608,
    aircraftType:'Phenom 300E', tail:'N300SL', blockMin:140, flightMin:115,
    pax:0, clientName:null, isEmptyLeg:1, daysAgo:13, depMinute:960, landingVs:-420, landingG:1.44 },
  { dep:'KTEB', arr:'KPHL', depLat:40.8501, depLon:-74.0608, arrLat:39.8719, arrLon:-75.2411,
    aircraftType:'Phenom 300E', tail:'N300SL', blockMin:45, flightMin:28,
    pax:2, clientName:'James Hartwell', isEmptyLeg:0, daysAgo:10, depMinute:660, landingVs:-118, landingG:1.11 },
  { dep:'KPHL', arr:'KIAD', depLat:39.8719, depLon:-75.2411, arrLat:38.9531, arrLon:-77.4565,
    aircraftType:'Phenom 300E', tail:'N300SL', blockMin:55, flightMin:38,
    pax:2, clientName:'James Hartwell', isEmptyLeg:0, daysAgo:9, depMinute:900, landingVs:-155, landingG:1.15 },
  { dep:'KTEB', arr:'CYYZ', depLat:40.8501, depLon:-74.0608, arrLat:43.6772, arrLon:-79.6306,
    aircraftType:'Phenom 300E', tail:'N300SL', blockMin:98, flightMin:74,
    pax:3, clientName:'Marcus Chen', isEmptyLeg:0, daysAgo:5, depMinute:600, landingVs:-201, landingG:1.21 },
  { dep:'CYYZ', arr:'KTEB', depLat:43.6772, depLon:-79.6306, arrLat:40.8501, arrLon:-74.0608,
    aircraftType:'Phenom 300E', tail:'N300SL', blockMin:100, flightMin:76,
    pax:3, clientName:'Marcus Chen', isEmptyLeg:0, daysAgo:4, depMinute:840, landingVs:-133, landingG:1.12 },
  { dep:'KVNY', arr:'KLAS', depLat:34.2098, depLon:-118.4900, arrLat:36.0801, arrLon:-115.1522,
    aircraftType:'Challenger 350', tail:'N350SL', blockMin:65, flightMin:48,
    pax:6, clientName:'Victoria Blake', isEmptyLeg:0, daysAgo:19, depMinute:600, landingVs:-163, landingG:1.16 },
  { dep:'KLAS', arr:'KVNY', depLat:36.0801, depLon:-115.1522, arrLat:34.2098, arrLon:-118.4900,
    aircraftType:'Challenger 350', tail:'N350SL', blockMin:70, flightMin:52,
    pax:6, clientName:'Victoria Blake', isEmptyLeg:0, daysAgo:18, depMinute:1080, landingVs:-88, landingG:1.08 },
  { dep:'KVNY', arr:'KSFO', depLat:34.2098, depLon:-118.4900, arrLat:37.6213, arrLon:-122.3790,
    aircraftType:'Challenger 350', tail:'N350SL', blockMin:95, flightMin:72,
    pax:8, clientName:'Nathan Voss', isEmptyLeg:0, daysAgo:16, depMinute:540, landingVs:-247, landingG:1.25 },
  { dep:'KSFO', arr:'KDEN', depLat:37.6213, depLon:-122.3790, arrLat:39.8561, arrLon:-104.6737,
    aircraftType:'Challenger 350', tail:'N350SL', blockMin:148, flightMin:125,
    pax:8, clientName:'Nathan Voss', isEmptyLeg:0, daysAgo:15, depMinute:840, landingVs:-109, landingG:1.10 },
  { dep:'KDEN', arr:'KVNY', depLat:39.8561, depLon:-104.6737, arrLat:34.2098, arrLon:-118.4900,
    aircraftType:'Challenger 350', tail:'N350SL', blockMin:155, flightMin:130,
    pax:0, clientName:null, isEmptyLeg:1, daysAgo:14, depMinute:600, landingVs:-512, landingG:1.55 },
  { dep:'KVNY', arr:'KDEN', depLat:34.2098, depLon:-118.4900, arrLat:39.8561, arrLon:-104.6737,
    aircraftType:'Challenger 350', tail:'N350SL', blockMin:150, flightMin:127,
    pax:4, clientName:'Sophia Renner', isEmptyLeg:0, daysAgo:7, depMinute:480, landingVs:-191, landingG:1.19 },
  { dep:'KDEN', arr:'KORD', depLat:39.8561, depLon:-104.6737, arrLat:41.9742, arrLon:-87.9073,
    aircraftType:'Challenger 350', tail:'N350SL', blockMin:145, flightMin:120,
    pax:4, clientName:'Sophia Renner', isEmptyLeg:0, daysAgo:6, depMinute:900, landingVs:-138, landingG:1.13 },
  { dep:'KORD', arr:'KVNY', depLat:41.9742, depLon:-87.9073, arrLat:34.2098, arrLon:-118.4900,
    aircraftType:'Challenger 350', tail:'N350SL', blockMin:280, flightMin:255,
    pax:0, clientName:null, isEmptyLeg:1, daysAgo:5, depMinute:720, landingVs:-355, landingG:1.37 },
]

export function seedDemoData(db: SkyDB, careerId: number): { flights: number; clients: number } {
  db.run('DELETE FROM logbook WHERE career_id = ?', [careerId])
  db.run('DELETE FROM clients WHERE career_id = ?', [careerId])
  db.run('DELETE FROM fleet_history WHERE career_id = ?', [careerId])
  db.run('UPDATE careers SET total_flight_hours = 0, total_block_hours = 0, total_legs = 0 WHERE id = ?', [careerId])

  const clientMap = new Map<string, number>()
  let totalFlightMin = 0
  let totalBlockMin = 0

  db.transaction(() => {
    for (const f of FLIGHTS) {
      const outTime  = offsetDate(f.daysAgo, f.depMinute)
      const offTime  = offsetDate(f.daysAgo, f.depMinute + 8)
      const onTime   = offsetDate(f.daysAgo, f.depMinute + 8 + f.flightMin)
      const inTime   = offsetDate(f.daysAgo, f.depMinute + f.blockMin)
      const track    = makeTrack(f.depLat, f.depLon, f.arrLat, f.arrLon, 40, f.cruiseAlt, f.cruiseKt)

      let clientId: number | null = null
      if (f.clientName) {
        if (clientMap.has(f.clientName)) {
          clientId = clientMap.get(f.clientName)!
          db.run('UPDATE clients SET total_flights = total_flights + 1, last_flown = ? WHERE id = ?', [onTime, clientId])
        } else {
          const parts = f.clientName.split(' ')
          db.run(
            "INSERT INTO clients (career_id, first_name, last_name, client_type, total_flights, first_flown, last_flown) VALUES (?,?,?,'charter',1,?,?)",
            [careerId, parts[0], parts.slice(1).join(' '), onTime, onTime]
          )
          clientId = db.get<{ id: number }>('SELECT last_insert_rowid() as id')?.id ?? null
          if (clientId) clientMap.set(f.clientName, clientId)
        }
      }

      db.run(`
        INSERT INTO logbook
          (career_id, mission_id, aircraft_type, tail_number,
           departure_icao, arrival_icao, out_time, off_time, on_time, in_time,
           block_time_min, flight_time_min, is_empty_leg, pax_count,
           client_name, flight_track, landing_vs_fpm, landing_g_force, created_at)
        VALUES (?,NULL,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [careerId, f.aircraftType, f.tail,
         f.dep, f.arr, outTime, offTime, onTime, inTime,
         f.blockMin, f.flightMin, f.isEmptyLeg, f.pax,
         f.clientName, JSON.stringify(track),
         f.landingVs ?? null, f.landingG ?? null, outTime]
      )

      db.run(
        'INSERT INTO fleet_history (career_id, tail_number, departure_icao, arrival_icao, departed_at, arrived_at, is_empty_leg, block_time_min) VALUES (?,?,?,?,?,?,?,?)',
        [careerId, f.tail, f.dep, f.arr, outTime, inTime, f.isEmptyLeg, f.blockMin]
      )

      totalFlightMin += f.flightMin
      totalBlockMin  += f.blockMin
    }

    db.run(
      'UPDATE careers SET total_flight_hours = ?, total_block_hours = ?, total_legs = ?, last_flown_at = ? WHERE id = ?',
      [+(totalFlightMin / 60).toFixed(2), +(totalBlockMin / 60).toFixed(2), FLIGHTS.length, offsetDate(4, 916), careerId]
    )
  })()

  db.save()
  return { flights: FLIGHTS.length, clients: clientMap.size }
}