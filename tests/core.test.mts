import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { FlightTracker } from '../src/main/services/flightTracker.ts'
import { calculateClientRating, departureOffsetMin, drawDeparture, windowStart } from '../src/main/services/clientRating.ts'
import { pilotStats } from '../src/renderer/src/utils/pilotStats.ts'
import { parseTrack, trackProfile, toCsv } from '../src/renderer/src/utils/flightTrack.ts'
import { planLine } from '../src/renderer/src/utils/planLine.ts'
import { readCompanies } from '../src/main/services/companyFiles.ts'
import { mkdtempSync, writeFileSync, rmSync, readdirSync } from 'node:fs'
import { resolveDataFolder, backupDatabase, newestBackup } from '../src/main/database/safety.ts'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('departure windows are reasonable and only cost rating outside them', () => {
  const now = Date.parse('2026-01-01T12:02:00Z')
  for (const r of [0, 0.5, 0.999]) {
    const w = drawDeparture(() => r)
    const lead = (Date.parse(windowStart(now, w.lead)) - now) / 60_000
    assert.ok(lead >= 40 && lead < 65, `lead ${lead}`)
    assert.ok(w.minutes >= 15 && w.minutes <= 30)
  }
  const off = (hhmm: string) => departureOffsetMin(`2026-01-01T${hhmm}Z`, '2026-01-01T13:00:00Z', 20)
  assert.deepEqual(['13:00:00', '13:20:40', '13:32:00', '12:59:30', '12:48:00'].map(off), [0, 0, 12, 0, -12])
  assert.equal(departureOffsetMin(null, '2026-01-01T13:00:00Z', 20), 0)
  const rate = (min: number) => calculateClientRating(-100, 1.05, 60, 60, 'Executive', min).rating
  assert.equal(rate(0), 100)
  assert.ok(rate(5) < 100 && rate(-5) === rate(5) && rate(30) < rate(5))
})

test('a SimBrief plan is linked to both airports', () => {
  const fixes = [{ lat: 1, lon: 1, type: 'wpt' }, { lat: 2, lon: 2, type: 'wpt' }, { lat: 3, lon: 3, type: 'apt' }]
  assert.deepEqual(planLine(fixes, [0, 0], [3, 3]), { line: [[1, 1], [2, 2]], links: [[[0, 0], [1, 1]], [[2, 2], [3, 3]]] })
  assert.deepEqual(planLine([], [0, 0], [3, 3]), { line: [], links: [] })
})

const base = {
  lat: 40, lon: -74, altFt: 10, headingTrue: 90, groundspeedKt: 0, iasKt: 0, vsFpm: 0,
  onGround: true, enginesRunning: true, parkingBrake: true, gForce: 1, simRate: 1, isPaused: false
}

test('flight tracker walks a full flight and captures the touchdown', () => {
  mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
  const t = new FlightTracker()
  t.setConnected('xplane')
  const step = (ms: number, patch: Partial<typeof base>) => { mock.timers.tick(ms); t.update({ ...base, ...patch }) }
  const run = (seconds: number, patch: Partial<typeof base>) => { for (let i = 0; i < seconds * 2; i++) step(500, patch) }

  run(3, {})
  assert.equal(t.getState().stage, 'parked')
  run(3, { groundspeedKt: 10, parkingBrake: false })
  assert.equal(t.getState().stage, 'taxi_out')
  run(1, { groundspeedKt: 70, parkingBrake: false })
  assert.equal(t.getState().stage, 'takeoff')
  run(2, { onGround: false, vsFpm: 1500, altFt: 800, groundspeedKt: 150 })
  assert.equal(t.getState().stage, 'climb')
  run(70, { onGround: false, vsFpm: 0, altFt: 35000, groundspeedKt: 450 })
  assert.equal(t.getState().stage, 'cruise')
  run(4, { onGround: false, vsFpm: -1500, altFt: 33000, groundspeedKt: 400 })
  assert.equal(t.getState().stage, 'descent')
  run(2, { onGround: false, vsFpm: -700, altFt: 2500, groundspeedKt: 160 })
  assert.equal(t.getState().stage, 'approach')
  step(500, { onGround: false, vsFpm: -200, altFt: 50, groundspeedKt: 140 })
  step(500, { onGround: true, vsFpm: 0, altFt: 0, groundspeedKt: 135, gForce: 1.3 })
  const s = t.getState()
  assert.equal(s.stage, 'landing')
  assert.equal(s.landingVsFpm, -200)
  assert.equal(s.landingGForce, 1.3)
  run(2, { groundspeedKt: 20 })
  assert.equal(t.getState().stage, 'taxi_in')
  run(2, { groundspeedKt: 0, parkingBrake: true })
  assert.equal(t.getState().stage, 'arrived')
  assert.ok(t.getState().inTime)
  assert.ok(t.getState().blockTimeMin >= 1)
  mock.timers.reset()
})

test('flight arrives after 30 s standing still even with brake off and engines running; snapshot restores it', () => {
  mock.timers.enable({ apis: ['Date'], now: 2_000_000 })
  const t = new FlightTracker()
  t.setConnected('xplane')
  const run = (seconds: number, patch: Partial<typeof base>) => {
    for (let i = 0; i < seconds * 2; i++) { mock.timers.tick(500); t.update({ ...base, ...patch }) }
  }
  run(3, {})
  run(3, { groundspeedKt: 10, parkingBrake: false })
  run(1, { groundspeedKt: 70, parkingBrake: false })
  run(2, { onGround: false, vsFpm: 1500, altFt: 800, groundspeedKt: 150 })
  run(2, { onGround: true, vsFpm: 0, altFt: 0, groundspeedKt: 100, gForce: 1.2 })
  run(2, { groundspeedKt: 20, parkingBrake: false })
  assert.equal(t.getState().stage, 'taxi_in')
  run(20, { groundspeedKt: 0, parkingBrake: false })
  assert.equal(t.getState().stage, 'taxi_in')
  run(12, { groundspeedKt: 0, parkingBrake: false })
  assert.equal(t.getState().stage, 'arrived')

  const snap = t.exportSnapshot()!
  const t2 = new FlightTracker()
  t2.restore(JSON.parse(JSON.stringify(snap)))
  const s = t2.getState()
  assert.equal(s.stage, 'arrived')
  assert.equal(s.inTime, t.getState().inTime)
  assert.equal(s.blockTimeMin, t.getState().blockTimeMin)
  assert.equal(new FlightTracker().exportSnapshot(), null)
  mock.timers.reset()
})

test('client rating rewards a soft on-time landing and punishes a hard one', () => {
  const soft = calculateClientRating(-100, 1.05, 60, 60)
  const hard = calculateClientRating(-700, 2.2, 60, 60)
  assert.equal(soft.rating, 100)
  assert.equal(soft.timeScore, 100)
  assert.ok(hard.rating < soft.rating - 30)
  assert.ok(calculateClientRating(-100, 2.2, 60, 60, 'Nervous Flyer').rating < calculateClientRating(-100, 2.2, 60, 60).rating)
})

test('client rating rewards early arrivals and penalizes late ones', () => {
  const early = calculateClientRating(-300, 1.3, 140, 170)
  const onTime = calculateClientRating(-300, 1.3, 170, 170)
  const late = calculateClientRating(-300, 1.3, 200, 170)
  assert.equal(early.timeScore, 115)
  assert.ok(early.rating > onTime.rating && onTime.rating > late.rating)
  assert.equal(calculateClientRating(-50, 1.0, 100, 170).rating, 100)
})

test('mission generator never plans a leg past the nonstop range limit', async () => {
  const { registerHooks } = await import('node:module')
  registerHooks({ resolve: (spec, ctx, next) => {
    try { return next(spec, ctx) } catch (e) { if (spec.startsWith('.')) return next(spec + '.ts', ctx); throw e }
  } })
  const { generateMissions, nonstopLimitNm } = await import('../src/main/services/missionGen.ts')
  const { haversineNm } = await import('../src/main/utils/geo.ts')
  const ap = (ident: string, lat: number, lon: number) =>
    ({ ident, name: ident, municipality: null, iso_country: 'US', latitude_deg: lat, longitude_deg: lon, elevation_ft: 0 })
  const airports = [ap('KLAX', 33.94, -118.41), ap('KDTW', 42.21, -83.35), ap('KDEN', 39.86, -104.67)]
  const byId = Object.fromEntries(airports.map(a => [a.ident, a]))
  const db = {
    get: (sql: string, id: string) => sql.includes('FROM airports') ? byId[id] : sql.includes('cbp_') ? 1 : undefined,
    all: (sql: string) => sql.includes('FROM fleet') ? [{ tail_number: 'N307FX' }]
      : sql.includes('FROM clients') ? [] : airports.filter(a => a.ident !== 'KLAX')
  }
  const phenom = { type: 'Phenom 300', category: 'light_jet', maxPax: 7, maxRangeNm: 1971, minRunwayFt: 3188 }
  const company = { fleet: [phenom] } as any
  const pos = (id: string) => [byId[id].latitude_deg, byId[id].longitude_deg] as const
  const leg = (a: string, b: string) => haversineNm(...pos(a), ...pos(b))
  for (let i = 0; i < 50; i++) {
    for (const { revenueLeg: m } of generateMissions(db as any, 1, company, 'Phenom 300', 'KLAX', 5)) {
      const stops = [m.departure_icao, m.fuel_stop_icao, m.arrival_icao].filter(Boolean) as string[]
      for (let j = 1; j < stops.length; j++)
        assert.ok(leg(stops[j - 1], stops[j]) <= nonstopLimitNm(phenom.maxRangeNm), `${stops.join('→')} has a leg too long`)
      if (m.arrival_icao === 'KDTW') assert.equal(m.fuel_stop_icao, 'KDEN')
    }
  }
})

test('landing airport comes from the last track point, within 5 NM', async () => {
  const { landedAirport } = await import('../src/main/utils/geo.ts')
  const airports = [
    { ident: 'KDTW', latitude_deg: 42.212, longitude_deg: -83.353 },
    { ident: 'KYIP', latitude_deg: 42.238, longitude_deg: -83.530 },
  ]
  const db = { all: () => airports } as any
  assert.equal(landedAirport(db, [[33.9, -118.4, 0, 0], [42.215, -83.36, 0, 5]]), 'KDTW')
  assert.equal(landedAirport(db, [[42.24, -83.52, 0, 5]]), 'KYIP')
  assert.equal(landedAirport(db, [[41.0, -83.0, 0, 5]]), null)
  assert.equal(landedAirport(db, []), null)
})

test('route rules: cabotage, service area and fifth freedom', async () => {
  const { canFlyTrip, inServiceArea } = await import('../src/main/services/routeRules.ts')
  const p = (iso_country: string, continent: string) => ({ iso_country, continent })
  const US = p('US', 'NA'), CA = p('CA', 'NA'), CA2 = p('CA', 'NA'), MX = p('MX', 'NA'), BS = p('BS', 'NA')
  const FR = p('FR', 'EU'), FR2 = p('FR', 'EU'), DE = p('DE', 'EU'), GB = p('GB', 'EU'), GB2 = p('GB', 'EU'), AE = p('AE', 'AS'), DZ = p('DZ', 'AF')
  const flexjet = { homeMarket: ['US'] }, vista = { homeMarket: ['EU'] }
  const regional = { serviceArea: 'regional' as const }, global = { serviceArea: 'global' as const }

  assert.ok(canFlyTrip(US, BS, regional, flexjet, true))
  assert.ok(canFlyTrip(US, CA, regional, flexjet, true))
  assert.ok(!canFlyTrip(CA, CA2, regional, flexjet, true))
  assert.ok(!canFlyTrip(CA, CA2, global, flexjet, true))
  assert.ok(canFlyTrip(CA, CA2, global, flexjet, false))
  assert.ok(!canFlyTrip(CA, MX, regional, flexjet, true))
  assert.ok(canFlyTrip(FR, AE, global, flexjet, true))
  assert.ok(!canFlyTrip(FR, FR2, global, flexjet, true))
  assert.ok(!canFlyTrip(US, FR, regional, flexjet, true))
  assert.ok(!inServiceArea(DZ, regional, flexjet))

  assert.ok(canFlyTrip(FR, FR2, regional, vista, true))
  assert.ok(canFlyTrip(FR, DE, regional, vista, true))
  assert.ok(!canFlyTrip(GB, GB2, global, vista, true))
  assert.ok(canFlyTrip(GB, FR, regional, vista, true))
  assert.ok(!canFlyTrip(US, US, global, vista, true))
})

test('mission generator never offers cabotage from a foreign base', async () => {
  const { generateMissions } = await import('../src/main/services/missionGen.ts')
  const ap = (ident: string, lat: number, lon: number, iso_country: string) =>
    ({ ident, name: ident, municipality: null, iso_country, continent: 'NA', latitude_deg: lat, longitude_deg: lon, elevation_ft: 0 })
  const airports = [ap('CYYZ', 43.68, -79.63, 'CA'), ap('CYUL', 45.47, -73.74, 'CA'), ap('CYOW', 45.32, -75.67, 'CA'),
    ap('KBUF', 42.94, -78.73, 'US'), ap('KTEB', 40.85, -74.06, 'US'), ap('MMMX', 19.44, -99.07, 'MX')]
  const byId = Object.fromEntries(airports.map(a => [a.ident, a]))
  const db = {
    get: (sql: string, id: string) => sql.includes('FROM airports') ? byId[id] : /FROM fleet|cbp_|cbsa_/.test(sql) ? 1 : undefined,
    all: (sql: string) => sql.includes('FROM fleet') ? [{ tail_number: 'N1FX' }]
      : sql.includes('FROM clients') ? [] : airports.filter(a => a.ident !== 'CYYZ')
  }
  const phenom = { type: 'Phenom 300', category: 'light_jet', serviceArea: 'regional', maxPax: 7, maxRangeNm: 1971, minRunwayFt: 3188 }
  const company = { homeMarket: ['US'], fleet: [phenom] } as any
  const seen = new Set<string>()
  for (let i = 0; i < 40; i++)
    for (const { emptyLeg, revenueLeg } of generateMissions(db as any, 1, company, 'Phenom 300', 'CYYZ', 5)) {
      const dep = byId[revenueLeg.departure_icao].iso_country, arr = byId[revenueLeg.arrival_icao].iso_country
      assert.ok(!(dep === 'CA' && arr === 'CA'), `cabotage ${revenueLeg.departure_icao}->${revenueLeg.arrival_icao}`)
      assert.ok(dep === 'US' || arr === 'US', `fifth freedom ${revenueLeg.departure_icao}->${revenueLeg.arrival_icao}`)
      seen.add(revenueLeg.arrival_icao)
      if (emptyLeg) seen.add('repo')
    }
  assert.ok(seen.has('KBUF') || seen.has('KTEB'))
})

test('FAA rule blocks military-only fields, keeps joint-use and private civil fields', async () => {
  const { createRequire } = await import('node:module')
  const { militaryOnly } = createRequire(import.meta.url)('../scripts/update-restricted-airports.cjs')
  const row = (ARPT_ID: string, ICAO_ID: string, OWNERSHIP_TYPE_CODE: string, FACILITY_USE_CODE: string, JOINT_USE_FLAG: string) =>
    ({ SITE_TYPE_CODE: 'A', ARPT_ID, ICAO_ID, ARPT_NAME: ARPT_ID, OWNERSHIP_TYPE_CODE, FACILITY_USE_CODE, JOINT_USE_FLAG })
  const out = militaryOnly([
    row('ADW', 'KADW', 'MA', 'PR', ''),
    row('NKX', 'KNKX', 'MN', 'PR', ''),
    row('BIF', 'KBIF', 'MR', 'PR', ''),
    row('CHS', 'KCHS', 'MA', 'PU', 'Y'),
    row('07FA', '', 'PR', 'PR', ''),
    row('TEB', 'KTEB', 'PU', 'PU', 'N'),
  ]).map((m: { ident: string }) => m.ident)
  assert.deepEqual(out, ['KADW', 'KBIF', 'KNKX'])
})

test('hubs: explicit shares win, otherwise own FBOs split 40% of the fleet', async () => {
  const { companyHubs } = await import('../src/main/services/routeRules.ts')
  assert.deepEqual(companyHubs({ hubs: { KTEB: 0.1, KVNY: 0.08 }, ownedFbos: [{ icao: 'KSDL', name: 'x' }] }),
    [{ icao: 'KTEB', share: 0.1 }, { icao: 'KVNY', share: 0.08 }])
  assert.deepEqual(companyHubs({ ownedFbos: [{ icao: 'KTEB', name: 'a' }, { icao: 'KVNY', name: 'b' }, { icao: 'KTEB', name: 'c' }] }),
    [{ icao: 'KTEB', share: 0.2 }, { icao: 'KVNY', share: 0.2 }])
  assert.deepEqual(companyHubs({}), [])
})

test('scenery: finds airport codes in package names and keeps manual edits on rescan', async () => {
  const { extractIcaos, mergeScan } = await import('../src/main/services/scenery.ts')
  const known = new Set(['KTEB', 'KDJT'])
  assert.deepEqual(extractIcaos('lvfr-kteb_Teterboro', known), ['KTEB'])
  assert.deepEqual(extractIcaos('some-weather-pack', known), [])
  const merged = mergeScan(
    [{ icao: 'KDJT', source: 'manual' }, { icao: 'KTEB', source: 'scan', hidden: true }],
    [{ icao: 'KTEB', pack: 'a' }, { icao: 'KDJT', pack: 'b' }]
  )
  assert.deepEqual(merged.map(e => [e.icao, e.source, !!e.hidden]), [['KDJT', 'manual', false], ['KTEB', 'scan', true]])
})

test('scenery: picks the real airport when a package name also contains other idents', async () => {
  const { extractIcaos } = await import('../src/main/services/scenery.ts')
  const known = new Set(['SYLT', 'EDXW', 'EDHK', 'PACK', 'KELP', 'PASO', 'KTRK', 'KTVL'])
  assert.deepEqual(extractIcaos('sylt (edxw)', known), ['EDXW'])
  assert.deepEqual(extractIcaos('edhk lights and objects pack', known), ['EDHK'])
  assert.deepEqual(extractIcaos('orbx-kelp-el-paso', known), ['KELP'])
  assert.deepEqual(extractIcaos('orbx-ktrk-ktvl', known), ['KTRK', 'KTVL'])
})

test('trip planner: loop, ordered stops, days, and a positioning leg', async () => {
  const { planTrip } = await import('../src/main/services/tripPlanner.ts')
  const ap = (ident: string, lat: number, lon: number) =>
    ({ ident, name: ident, municipality: null, iso_country: 'US', continent: 'NA', latitude_deg: lat, longitude_deg: lon, elevation_ft: 0 })
  const airports = [ap('KTEB', 40.85, -74.06), ap('KBOS', 42.36, -71.01), ap('KPWM', 43.65, -70.31), ap('KDJT', 26.68, -80.1), ap('KIAD', 38.94, -77.46)]
  const byId = Object.fromEntries(airports.map(a => [a.ident, a]))
  const db = {
    get: (sql: string, id: string) => sql.includes('FROM airports') ? byId[id] : sql.includes('FROM runways') ? { x: 1 } : undefined,
    all: (sql: string) => sql.includes('FROM fleet') ? [{ tail_number: 'N307FX' }] : sql.includes('FROM clients') ? [] : airports,
  } as any
  const company = { fleet: [{ type: 'Phenom 300', category: 'light_jet', maxPax: 7, maxRangeNm: 1971, minRunwayFt: 3188 }] } as any
  const plan = (req: any, base = 'KTEB') => planTrip(db, 1, company, 'Phenom 300', base, req)

  const stops = plan({ start: 'KTEB', end: 'KTEB', stops: ['KBOS', 'KPWM'], legs: 3, days: 3, clientStyle: 'single' })
  assert.deepEqual(stops.legs.map(l => `${l.departure_icao}-${l.arrival_icao}`), ['KTEB-KBOS', 'KBOS-KPWM', 'KPWM-KTEB'])
  assert.ok(stops.legs.every(l => l.client_name === stops.legs[0].client_name && l.tail_number === 'N307FX'))
  assert.deepEqual(stops.legs.map(l => /Day (\d)/.exec(l.notes!)![1]), ['1', '2', '3'])

  for (let i = 0; i < 30; i++) {
    const runs = plan({ start: 'KTEB', end: null, legs: 6, clientStyle: 'mixed' }).legs.filter(l => !l.is_empty_leg).map(l => l.client_name)
    let run = 1
    runs.forEach((c, j) => { run = j && c === runs[j - 1] ? run + 1 : 1; assert.ok(run <= 2, runs.join()) })
    const flown = plan({ start: 'KTEB', end: null, legs: 6, clientStyle: 'mixed' }).legs.filter(l => !l.is_empty_leg)
    flown.forEach((l, j) => { if (j && l.client_name === flown[j - 1].client_name) assert.ok(l.pax_count < flown[j - 1].pax_count, 'same client keeps pax') })
  }

  const unordered = plan({ start: 'KTEB', end: null, stops: ['KPWM', 'KBOS'], legs: 2, clientStyle: 'single' })
  assert.deepEqual(unordered.legs.map(l => l.arrival_icao), ['KBOS', 'KPWM'])

  const loop = plan({ start: 'KTEB', end: 'KTEB', legs: 2, sceneryOnly: true, sceneryIcaos: ['KBOS'] })
  assert.deepEqual(loop.legs.map(l => l.arrival_icao), ['KBOS', 'KTEB'])

  const moved = plan({ start: 'KTEB', end: 'KDJT', legs: 1 }, 'KIAD')
  assert.equal(moved.legs[0].is_empty_leg, 1)
  assert.equal(moved.legs[0].departure_icao, 'KIAD')

  assert.throws(() => plan({ start: 'KTEB', end: 'KTEB', stops: ['KXXX'] }), /not in the airport database/)
})

test('trip planner: inserts a pickup repositioning leg to a nearby airport with a new client', async () => {
  const { planTrip } = await import('../src/main/services/tripPlanner.ts')
  const ap = (ident: string, lat: number, lon: number) =>
    ({ ident, name: ident, municipality: null, iso_country: 'US', continent: 'NA', latitude_deg: lat, longitude_deg: lon, elevation_ft: 0 })
  const airports = [ap('KTEB', 40.85, -74.06), ap('KHPN', 41.07, -73.71), ap('KBOS', 42.36, -71.01), ap('KPWM', 43.65, -70.31)]
  const byId = Object.fromEntries(airports.map(a => [a.ident, a]))
  const db = {
    get: (sql: string, id: string) => sql.includes('FROM airports') ? byId[id] : sql.includes('FROM runways') ? { x: 1 } : undefined,
    all: (sql: string) => sql.includes('FROM fleet') ? [{ tail_number: 'N1' }] : sql.includes('FROM clients') ? [] : airports,
  } as any
  const company = { fleet: [{ type: 'Phenom 300', category: 'light_jet', maxPax: 7, maxRangeNm: 1971, minRunwayFt: 3188 }] } as any
  const random = mock.method(Math, 'random', () => 0)
  try {
    const p = planTrip(db, 1, company, 'Phenom 300', 'KBOS', { start: 'KBOS', end: 'KPWM', stops: ['KTEB'], legs: 2, clientStyle: 'mixed' })
    assert.deepEqual(p.legs.map(l => `${l.departure_icao}-${l.arrival_icao}`), ['KBOS-KTEB', 'KTEB-KHPN', 'KHPN-KPWM'])
    assert.deepEqual(p.meta.map(m => m.kind), ['trip', 'pickup', 'trip'])
    assert.equal(p.legs[1].pax_count, 0)
    assert.equal(p.airports.KHPN.name, 'KHPN')
    const off = planTrip(db, 1, company, 'Phenom 300', 'KBOS', { start: 'KBOS', end: 'KPWM', stops: ['KTEB'], legs: 2, clientStyle: 'single' })
    assert.equal(off.legs.length, 2)
  } finally { random.mock.restore() }
})

test('trip planner: does not double back to an airport near one already visited', async () => {
  const { planTrip } = await import('../src/main/services/tripPlanner.ts')
  const ap = (ident: string, lat: number, lon: number) =>
    ({ ident, name: ident, municipality: null, iso_country: 'US', continent: 'NA', latitude_deg: lat, longitude_deg: lon, elevation_ft: 0 })
  const airports = [ap('KTEB', 40.85, -74.06), ap('KHPN', 41.07, -73.71), ap('KBUF', 42.94, -78.73), ap('KBOS', 42.36, -71.01)]
  const byId = Object.fromEntries(airports.map(a => [a.ident, a]))
  const db = {
    get: (sql: string, id: string) => sql.includes('FROM airports') ? byId[id] : sql.includes('FROM runways') ? { x: 1 } : undefined,
    all: (sql: string) => sql.includes('FROM fleet') ? [{ tail_number: 'N1' }] : sql.includes('FROM clients') ? [] : airports,
  } as any
  const company = { fleet: [{ type: 'Phenom 300', category: 'light_jet', maxPax: 7, maxRangeNm: 1971, minRunwayFt: 3188 }] } as any
  for (let i = 0; i < 40; i++) {
    const p = planTrip(db, 1, company, 'Phenom 300', 'KTEB', { start: 'KTEB', end: null, legs: 2, clientStyle: 'single' })
    assert.ok(!p.legs.some(l => l.arrival_icao === 'KHPN'), p.legs.map(l => l.arrival_icao).join())
  }
})

test('trip planner: scenery-only mode still skips restricted (military) airports', async () => {
  const { planTrip } = await import('../src/main/services/tripPlanner.ts')
  const ap = (ident: string, lat: number, lon: number) =>
    ({ ident, name: ident, municipality: null, iso_country: 'US', continent: 'NA', latitude_deg: lat, longitude_deg: lon, elevation_ft: 0 })
  const airports = [ap('KTEB', 40.85, -74.06), ap('KBIX', 30.41, -88.92), ap('KBOS', 42.36, -71.01)]
  const byId = Object.fromEntries(airports.map(a => [a.ident, a]))
  const db = {
    get: (sql: string, id: string) => sql.includes('restricted_airports') ? (id === 'KBIX' ? { x: 1 } : undefined)
      : sql.includes('FROM airports') ? byId[id] : sql.includes('FROM runways') ? { x: 1 } : undefined,
    all: (sql: string) => sql.includes('FROM fleet') ? [{ tail_number: 'N1' }] : sql.includes('FROM clients') ? [] : airports,
  } as any
  const company = { fleet: [{ type: 'Phenom 300', category: 'light_jet', maxPax: 7, maxRangeNm: 1971, minRunwayFt: 3188 }] } as any
  for (let i = 0; i < 20; i++) {
    const p = planTrip(db, 1, company, 'Phenom 300', 'KTEB', { start: 'KTEB', end: null, legs: 1, sceneryOnly: true, sceneryIcaos: ['KBIX', 'KBOS'] })
    assert.equal(p.legs[0].arrival_icao, 'KBOS')
  }
})

test('trip planner: re-roll keeps locked legs exactly and still forms a connected chain', async () => {
  const { planTrip } = await import('../src/main/services/tripPlanner.ts')
  const ap = (ident: string, lat: number, lon: number) =>
    ({ ident, name: ident, municipality: null, iso_country: 'US', continent: 'NA', latitude_deg: lat, longitude_deg: lon, elevation_ft: 0 })
  const airports = [ap('KTEB', 40.85, -74.06), ap('KBOS', 42.36, -71.01), ap('KBUF', 42.94, -78.73), ap('KIAD', 38.94, -77.46),
    ap('KORD', 41.98, -87.9), ap('KATL', 33.64, -84.43), ap('KMIA', 25.79, -80.29), ap('KDEN', 39.86, -104.67)]
  const byId = Object.fromEntries(airports.map(a => [a.ident, a]))
  const db = {
    get: (sql: string, id: string) => sql.includes('FROM airports') ? byId[id] : sql.includes('FROM runways') ? { x: 1 } : undefined,
    all: (sql: string) => sql.includes('FROM fleet') ? [{ tail_number: 'N1' }] : sql.includes('FROM clients') ? [] : airports,
  } as any
  const company = { fleet: [{ type: 'Phenom 300', category: 'light_jet', maxPax: 7, maxRangeNm: 1971, minRunwayFt: 3188 }] } as any
  const run = (req: any) => planTrip(db, 1, company, 'Phenom 300', 'KTEB', req)
  for (let i = 0; i < 20; i++) {
    const first = run({ start: 'KTEB', end: null, legs: 4 })
    const again = run({ start: 'KTEB', end: null, legs: 4, lockedLegs: [1, 3], previous: first })
    for (const k of [1, 3]) {
      const pick = (p: typeof first) => p.legs.filter((_, j) => p.meta[j].leg === k).map(l => ({ ...l, notes: null }))
      assert.deepEqual(pick(again), pick(first))
    }
    again.legs.forEach((l, j) => { if (j) assert.equal(l.departure_icao, again.legs[j - 1].arrival_icao, 'chain broken') })
  }
  const base = run({ start: 'KTEB', end: null, legs: 4 })
  const changed = run({ start: 'KTEB', end: null, legs: 3, lockedLegs: [1], previous: base })
  assert.ok(changed.warnings.some(w => /released/.test(w)))
})

test('trip planner: client styles, round trips and returning clients', async () => {
  const { planTrip, saveTrip } = await import('../src/main/services/tripPlanner.ts')
  const ap = (ident: string, lat: number, lon: number) =>
    ({ ident, name: ident, municipality: null, iso_country: 'US', continent: 'NA', latitude_deg: lat, longitude_deg: lon, elevation_ft: 0 })
  const airports = [ap('KTEB', 40.85, -74.06), ap('KBOS', 42.36, -71.01), ap('KBUF', 42.94, -78.73), ap('KIAD', 38.94, -77.46),
    ap('KORD', 41.98, -87.9), ap('KATL', 33.64, -84.43), ap('KMIA', 25.79, -80.29), ap('KDEN', 39.86, -104.67)]
  const byId = Object.fromEntries(airports.map(a => [a.ident, a]))
  let saved: string | null = null
  let flownNames = ['Jane Roe']
  const mk = (prefs: Record<string, string[]> = {}) => ({
    get: (sql: string, id: string) => sql.includes('FROM settings') ? { value: JSON.stringify(prefs) }
      : sql.includes('FROM airports') ? byId[id] : sql.includes('FROM runways') ? { x: 1 } : undefined,
    all: (sql: string) => sql.includes('FROM fleet') ? [{ tail_number: 'N1' }] : sql.includes('FROM clients') ? []
      : sql.includes('FROM logbook') ? flownNames.map(client_name => ({ client_name })) : airports,
    run: (sql: string, p: unknown[]) => { if (sql.includes('INTO settings')) saved = p[2] as string },
    transaction: (f: () => void) => f, save: () => {},
  }) as any
  const company = { fleet: [{ type: 'Phenom 300', category: 'light_jet', maxPax: 7, maxRangeNm: 1971, minRunwayFt: 3188 }] } as any
  const run = (req: any, prefs?: Record<string, string[]>) => planTrip(mk(prefs), 1, company, 'Phenom 300', 'KTEB', req)
  const flown = (p: ReturnType<typeof run>) => p.legs.filter((_, i) => p.meta[i].kind === 'trip')

  for (let i = 0; i < 20; i++) {
    const one = flown(run({ start: 'KTEB', end: null, legs: 5, clientStyle: 'single' }))
    assert.ok(one.every(l => l.client_name === one[0].client_name && l.pax_count === one[0].pax_count))
    const busy = flown(run({ start: 'KTEB', end: null, legs: 5, clientStyle: 'busy' }))
    busy.forEach((l, j) => { if (j) assert.notEqual(l.client_name, busy[j - 1].client_name) })
  }

  for (let i = 0; i < 20; i++) {
    const p = run({ start: 'KTEB', end: null, legs: 4, clientStyle: 'mixed', roundTrips: true })
    const f = flown(p)
    assert.equal(f[1].arrival_icao, f[0].departure_icao)
    assert.equal(f[1].client_name, f[0].client_name)
    assert.equal(f[1].pax_count, f[0].pax_count)
    assert.notEqual(f[2].client_name, f[0].client_name)
  }

  const random = mock.method(Math, 'random', () => 0)
  try {
    const p = run({ start: 'KTEB', end: null, legs: 1, clientStyle: 'single' }, { 'Jane Roe': ['KTEB', 'KBOS'] })
    assert.equal(p.legs[0].client_name, 'Jane Roe')
    assert.deepEqual(p.returning, ['Jane Roe'])
    assert.equal(p.clientPrefs['Jane Roe'][0], 'KTEB')
    assert.ok(p.clientPrefs['Jane Roe'].includes(p.legs[0].arrival_icao))
    saveTrip(mk({ 'Jane Roe': ['KTEB', 'KBOS'] }), 1, p.legs, p.clientPrefs)
    assert.equal(JSON.parse(saved!)['Jane Roe'][0], 'KTEB')

    flownNames = []
    assert.deepEqual(run({ start: 'KTEB', end: null, legs: 1, clientStyle: 'single' }, { 'Jane Roe': ['KTEB', 'KBOS'] }).returning, [])
  } finally { random.mock.restore() }
})

test('offer filters: defaults to no limit, drops unknown types, explains a shortfall', async () => {
  const { loadOfferFilters, offerShortfall } = await import('../src/main/services/missionGen.ts')
  const company = { fleet: [{ type: 'Phenom 300' }, { type: 'Praetor 500' }] } as any
  const load = (saved: Record<string, string>) =>
    loadOfferFilters({ get: (_: string, key: string) => key in saved ? { value: saved[key] } : undefined } as any, 1, company, () => ['KBOS'])
  assert.deepEqual(load({}), { types: undefined, scenery: undefined })
  assert.deepEqual(load({ offerTypes: '["Praetor 500","Concorde"]', offerSceneryOnly: 'true' }), { types: ['Praetor 500'], scenery: ['KBOS'] })
  assert.equal(load({ offerTypes: '["Concorde"]' }).types, undefined)
  assert.equal(offerShortfall(0, 5, 'KTEB', {}), null)
  assert.equal(offerShortfall(5, 5, 'KTEB', { scenery: ['KBOS'] }), null)
  assert.match(offerShortfall(2, 5, 'KTEB', { scenery: ['KBOS'] })!, /Only 2 of 5.*scenery filter/)
  assert.match(offerShortfall(0, 5, 'KTEB', { types: ['Praetor 500'] })!, /^No offers.*more aircraft types/)
})

test('pilot record stats skip missing touchdowns and unrated legs, and keep quiet months', () => {
  const leg = (id: number, created_at: string, patch: object) => ({
    id, created_at, landing_vs_fpm: -100, landing_g_force: 1.2, client_name: 'A B', client_rating: 90,
    punctuality_score: 100, pax_count: 2, is_empty_leg: 0, mission_type: 'jet_card', block_time_min: 60, ...patch,
  })
  const s = pilotStats([
    leg(2, '2027-02-01 10:00:00', { landing_vs_fpm: 0, client_name: null, client_rating: 10, is_empty_leg: 1, punctuality_score: 80 }),
    leg(1, '2026-11-30 10:00:00', { landing_vs_fpm: -300 }),
  ] as never)
  assert.equal(s.rate.count, 1)
  assert.equal(s.rate.all, 300)
  assert.equal(s.rate.recent, null)
  assert.equal(s.rating.all, 90)
  assert.equal(s.onTime, 1)
  assert.deepEqual(s.months.map(m => [m.month, m.legs]), [['2026-11', 1], ['2026-12', 0], ['2027-01', 0], ['2027-02', 1]])
  assert.deepEqual(s.recent.map(l => l.id), [2, 1])
})

test('logbook track profile measures distance and the CSV is spreadsheet safe', () => {
  const p = trackProfile([[40, -74], [41, -74, 5000, 250], [42, -74, 3000, 300]])
  assert.ok(Math.abs(p.totalNm - 120) < 1)
  assert.deepEqual([p.maxAltFt, p.maxGsKt], [5000, 300])
  assert.equal(parseTrack('not json').length, 0)
  const row = toCsv([{ departure_icao: 'KTEB', notes: '=1+1, "rough"', landing_vs_fpm: -180 } as never]).split('\r\n')[1]
  assert.ok(row.includes('"\'=1+1, ""rough"""'))
  assert.ok(row.includes(',-180,'))
})

test('player company files add to the built-ins, replace by id and skip broken ones', () => {
  const dir = mkdtempSync(join(tmpdir(), 'companies-'))
  const builtIn = readCompanies(['companies'])
  assert.ok(builtIn.length > 0)
  writeFileSync(join(dir, 'mine.json'), JSON.stringify({ ...builtIn[0], id: 'mine' }))
  writeFileSync(join(dir, 'override.json'), JSON.stringify({ ...builtIn[0], name: 'Renamed' }))
  writeFileSync(join(dir, 'broken.json'), '{ not json')
  writeFileSync(join(dir, 'empty-fleet.json'), JSON.stringify({ ...builtIn[0], id: 'bad', fleet: [] }))
  const all = readCompanies(['companies', dir])
  rmSync(dir, { recursive: true })
  assert.equal(all.length, builtIn.length + 1)
  assert.equal(all.find(c => c.id === builtIn[0].id)?.name, 'Renamed')
})

test('picking a tail covers the later legs of the trip', async () => {
  const { setTripTail } = await import('../src/main/services/tripPlanner.ts')
  const leg = (id: number, departure_icao: string, arrival_icao: string) => ({ id, departure_icao, arrival_icao, aircraft_type: 'Phenom 300', revenue_mission_id: null })
  const rows = [leg(1, 'KTEB', 'CYYZ'), leg(2, 'CYYZ', 'KBUF'), leg(3, 'KBUF', 'KTEB'), leg(4, 'KSFO', 'KLAX')]
  const changed = (from: number) => {
    const ids: number[] = []
    setTripTail({ all: () => rows, run: (_: string, p: unknown[]) => ids.push(p[1] as number) } as never, 2, from, 'N307FX')
    return ids
  }
  assert.deepEqual(changed(1), [1, 2, 3])
  assert.deepEqual(changed(2), [2, 3])
  assert.deepEqual(changed(4), [4])
})

test('customs wording separates clearing on arrival from needing an extra stop', async () => {
  const { customsStatus } = await import('../src/renderer/src/lib/customs.ts')
  const leg = (arrival_icao: string, requires_customs_stop = 0) => ({ arrival_icao, requires_customs_stop, customs_stop_icao: null })
  assert.equal(customsStatus(leg('CYYZ'), 'US', 'CA').text, 'Cleared on arrival at CYYZ')
  assert.equal(customsStatus(leg('CYKZ', 1), 'US', 'CA').text, 'No customs at CYKZ, choose a stop')
  assert.equal(customsStatus(leg('KTEB'), 'US', 'US').text, 'Not needed')
  assert.equal(customsStatus(leg('LSGG'), 'FR', 'CH').text, 'Not needed')
  assert.equal(customsStatus(leg('CYYZ'), undefined, 'CA').text, 'Not known')
})

test('an empty leg across a border is checked for customs', async () => {
  const { customsFlag } = await import('../src/main/services/missionGen.ts')
  const country: Record<string, string> = { KBUF: 'US', CYYZ: 'CA', CYKZ: 'CA' }
  const db = { get: (sql: string, id: string) => sql.includes('FROM airports') ? { iso_country: country[id] } : id === 'CYYZ' ? 1 : undefined } as any
  assert.equal(customsFlag(db, 'KBUF', 'CYYZ'), 0)
  assert.equal(customsFlag(db, 'KBUF', 'CYKZ'), 1)
})

test('cancelling a reposition leg takes its passenger leg with it', async () => {
  const { dropStrandedLegs } = await import('../src/main/services/tripPlanner.ts')
  const { DatabaseSync } = await import('node:sqlite')
  const sql = new DatabaseSync(':memory:')
  sql.exec(`CREATE TABLE missions (id INTEGER, status TEXT, revenue_mission_id INTEGER);
    INSERT INTO missions VALUES (1,'cancelled',2), (2,'queued',NULL), (3,'accepted',4), (4,'queued',NULL), (5,'queued',NULL), (6,'accepted',NULL)`)
  dropStrandedLegs({ run: (q: string) => sql.exec(q) } as any)
  assert.deepEqual(sql.prepare('SELECT status FROM missions ORDER BY id').all().map((r: any) => r.status),
    ['cancelled', 'cancelled', 'accepted', 'queued', 'cancelled', 'accepted'])
})

test('splitting a leg keeps both halves in order and moves the passenger link to the second', async () => {
  const { placeSecondHalf, relinkSplitRepositions, tripChain } = await import('../src/main/services/tripPlanner.ts')
  const { DatabaseSync } = await import('node:sqlite')
  const sql = new DatabaseSync(':memory:')
  const db = {
    run: (q: string, p: any[] = []) => sql.prepare(q).run(...p),
    all: (q: string, ...p: any[]) => sql.prepare(q).all(...p),
  } as any
  sql.exec(`CREATE TABLE missions (id INTEGER, career_id INTEGER, status TEXT, departure_icao TEXT, arrival_icao TEXT,
    is_empty_leg INTEGER, revenue_mission_id INTEGER, accepted_at TEXT)`)
  const add = (...v: any[]) => db.run('INSERT INTO missions VALUES (?,1,?,?,?,?,?,?)', v)
  const route = () => tripChain(db, 1).map((m: any) => `${m.departure_icao}-${m.arrival_icao}`)

  add(1, 'queued', 'CYXZ', 'KHXD', 0, null, null)
  add(2, 'accepted', 'KBUF', 'CYSB', 1, 1, '2026-01-01 10:00:00')
  add(3, 'accepted', 'CYSB', 'CYXZ', 1, null, '2026-01-01 10:00:00')
  placeSecondHalf(db, 2, 3)
  assert.deepEqual(route(), ['KBUF-CYSB', 'CYSB-CYXZ', 'CYXZ-KHXD'])

  db.run('UPDATE missions SET revenue_mission_id = CASE id WHEN 2 THEN 1 END')
  relinkSplitRepositions(db)
  assert.deepEqual(route(), ['KBUF-CYSB', 'CYSB-CYXZ', 'CYXZ-KHXD'])

  sql.exec('DELETE FROM missions')
  add(1, 'accepted', 'A', 'S', 0, null, '2026-01-01 10:00:00')
  add(2, 'accepted', 'B', 'C', 0, null, '2026-01-01 10:00:00')
  add(3, 'accepted', 'S', 'B', 0, null, null)
  placeSecondHalf(db, 1, 3)
  assert.deepEqual(route(), ['A-S', 'S-B', 'B-C'])
})

test('an airport data download replaces the files only when all of them are good', async () => {
  const { downloadReferenceData, referenceVersion } = await import('../src/main/services/referenceData.ts')
  const { mkdtempSync, readFileSync, readdirSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'skylife-ref-'))
  const csv = (tag: string) => 'id,name\n' + Array.from({ length: 120 }, (_, i) => `${i},${tag}`).join('\n')
  const serve = (body: (url: string) => string) => (async (url: string) => ({ ok: true, status: 200, text: async () => body(url) })) as any

  const { version } = await downloadReferenceData(dir, serve(() => csv('first')))
  assert.equal(referenceVersion(dir), version)
  await assert.rejects(downloadReferenceData(dir, serve(u => u.includes('regions') ? '<html>down</html>' : csv('second'))), /regions\.csv looks wrong/)
  assert.match(readFileSync(join(dir, 'airports.csv'), 'utf-8'), /first/)
  assert.ok(!readdirSync(dir).some(f => f.endsWith('.download')))
})

test('a saved flight waiting for an answer is not displaced by a sim already airborne', () => {
  let now = Date.parse('2026-01-01T00:00:00Z')
  const clock = mock.method(Date, 'now', () => now)
  const tracker = new FlightTracker()
  const fly = () => {
    for (let i = 0; i < 50; i++) {
      tracker.update({ lat: 40, lon: -74, altFt: 30000, headingTrue: 0, groundspeedKt: 420, iasKt: 280, vsFpm: 0, onGround: false, enginesRunning: true, parkingBrake: false, gForce: 1 })
      now += 100
    }
  }
  tracker.setConnected('msfs')
  tracker.held = true
  fly()
  assert.equal(tracker.getState().outTime, null)
  tracker.held = false
  fly()
  assert.ok(tracker.getState().outTime)
  clock.mock.restore()
})

test('a missing data folder stops startup, and daily backups keep the last five', () => {
  const dir = mkdtempSync(join(tmpdir(), 'skylife-safety-'))
  try {
    const db = join(dir, 'skylife.db')
    assert.equal(resolveDataFolder(undefined, 'fallback'), 'fallback')
    assert.throws(() => resolveDataFolder(dir, 'fallback'), /No career database/)
    writeFileSync(db, 'data')
    assert.equal(resolveDataFolder(dir, 'fallback'), dir)
    writeFileSync(db + '.before-fix.bak', 'hand made')
    for (let day = 1; day <= 7; day++) backupDatabase(db, new Date(Date.UTC(2026, 0, day)))
    const kept = readdirSync(dir).filter(f => f.endsWith('.bak')).sort()
    assert.deepEqual(kept, [3, 4, 5, 6, 7].map(d => `skylife.db.2026-01-0${d}.bak`).concat('skylife.db.before-fix.bak'))
    assert.equal(newestBackup(db), join(dir, 'skylife.db.2026-01-07.bak'))
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('an old backup weather report is not shown as current', async () => {
  const { isCurrentReport } = await import('../src/main/services/reportAge.ts')
  const now = Date.UTC(2026, 11, 12, 18, 0)
  assert.ok(isCurrentReport('2026/12/12 17:00\nMYAF 121700Z 07005KT', 3, now))
  assert.ok(!isCurrentReport('2026/10/31 10:00\nMYAF 311000Z 07005KT', 3, now))
  assert.ok(isCurrentReport('KTEB 121751Z 34007KT', 3, now))
  assert.ok(!isCurrentReport('MYAF 311000Z 07005KT', 3, now))
  assert.ok(isCurrentReport('KTEB 302350Z 34007KT', 3, Date.UTC(2026, 11, 1, 1, 0)))
  assert.ok(!isCurrentReport('no time here', 3, now))
})

test('the offered aircraft is the one at the departure airport', async () => {
  const { pickTail } = await import('../src/main/services/pickTail.ts')
  const fleet = [
    { tail_number: 'FAR', current_base: 'KVNY', latitude_deg: 34.2, longitude_deg: -118.5 },
    { tail_number: 'NEAR', current_base: 'KHPN', latitude_deg: 41.1, longitude_deg: -73.7 },
    { tail_number: 'HERE', current_base: 'KTEB', latitude_deg: 40.85, longitude_deg: -74.06 },
  ]
  const db = (tails: typeof fleet) => ({
    all: () => tails,
    get: (sql: string) => sql.includes('current_tail') ? { t: 'FAR' } : { latitude_deg: 40.85, longitude_deg: -74.06 },
  }) as never
  assert.equal(pickTail(db(fleet), 1, 'x', 'KTEB'), 'HERE')
  assert.equal(pickTail(db(fleet.slice(0, 2)), 1, 'x', 'KTEB'), 'NEAR')
  assert.equal(pickTail(db([]), 1, 'x', 'KTEB'), undefined)
})

test('the company template players copy is a valid company', () => {
  assert.deepEqual(readCompanies(['companies/template']).map(c => c.id), ['my_company'])
  assert.deepEqual(readCompanies(['companies']).map(c => c.id), ['magenta_line'])
})

test('company client types limit the trip types that are picked', async () => {
  const { pickMissionType } = await import('../src/main/services/missionGen.ts')
  for (let i = 0; i < 200; i++) {
    assert.equal(pickMissionType(['jet_card']), 'jet_card')
    assert.ok(['charter_request', 'fractional_owner'].includes(pickMissionType(['fractional_owner', 'charter_request'])))
  }
})
