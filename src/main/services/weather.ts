import axios from 'axios'
import { getStationList } from './stationCache'
import { haversineNm } from '../utils/geo'

import { isCurrentReport, METAR_MAX_HOURS, TAF_MAX_HOURS } from './reportAge'

export type WeatherSource = 'AWC' | 'NOAA' | 'VATSIM'

export interface MetarData {
  raw: string; station: string
  flightCategory: 'VFR' | 'MVFR' | 'IFR' | 'LIFR' | 'UNKN'
  windDir: number | null; windSpeed: number | null; windGust: number | null
  visibilitySM: number | null
  clouds: { cover: string; base: number | null }[]
  temp: number | null; dewpoint: number | null; altimeter: number | null
  source: WeatherSource
  fetchedAt: string
}
export interface TafData { raw: string; station: string; source: 'AWC' | 'NOAA'; fetchedAt: string }
export interface NearestMetarResult { metar: MetarData; taf: TafData | null; station: string; distNm: number }


function parseVisib(raw: unknown): number | null {
  if (raw == null) return null
  const s = String(raw).replace('+', '').replace('M', '').trim()
  const spaceIdx = s.indexOf(' ')
  if (spaceIdx > -1) {
    const whole = parseFloat(s.slice(0, spaceIdx))
    const frac = s.slice(spaceIdx + 1)
    const parts = frac.split('/')
    const fracVal = parts.length === 2 ? Number(parts[0]) / Number(parts[1]) : 0
    return whole + fracVal
  }
  if (s.includes('/')) {
    const parts = s.split('/')
    return Number(parts[0]) / Number(parts[1])
  }
  const n = parseFloat(s)
  return isNaN(n) ? null : n
}

function computeCategory(
  ceiling: number | null, visib: number | null
): 'VFR' | 'MVFR' | 'IFR' | 'LIFR' {
  const c = ceiling ?? 99999
  const v = visib ?? 99
  if (c < 500 || v < 1) return 'LIFR'
  if (c < 1000 || v < 3) return 'IFR'
  if (c <= 3000 || v <= 5) return 'MVFR'
  return 'VFR'
}

function parseRawMetar(raw: string, icao: string, source: WeatherSource): MetarData | null {
  const text = raw.trim().replace(/^METAR\s+/i, '').split(/\s(?:RMK|TEMPO|BECMG|NOSIG)\b/)[0]
  if (!text || text.length < 15) return null

  const windM = text.match(/\b(VRB|\d{3})(\d{2,3})(?:G(\d{2,3}))?KT\b/)
  const windDir = windM ? (windM[1] === 'VRB' ? null : parseInt(windM[1])) : null
  const windSpeed = windM ? parseInt(windM[2]) : null
  const windGust = windM?.[3] ? parseInt(windM[3]) : null

  let vis: number | null = null
  if (text.includes('CAVOK')) {
    vis = 10
  } else {
    const smM = text.match(/(?:^|\s)[MP]?(\d+(?:\s+\d+\/\d+)?|\d+\/\d+)\s*SM\b/)
    if (smM) {
      const parts = smM[1].trim().split(/\s+/)
      if (parts.length === 2) { const f = parts[1].split('/').map(Number); vis = parseInt(parts[0]) + f[0]/f[1] }
      else if (parts[0].includes('/')) { const f = parts[0].split('/').map(Number); vis = f[0]/f[1] }
      else vis = parseFloat(parts[0])
    }
    if (vis == null) {
      const metM = text.match(/(?:^|\s)(\d{4})(?=\s|$)/)
      if (metM) { const m = parseInt(metM[1]); vis = m === 9999 ? 10 : +(m / 1609.34).toFixed(1) }
    }
  }

  const cloudRx = /(FEW|SCT|BKN|OVC|VV)(\d{3})?/g
  const clouds: { cover: string; base: number | null }[] = []
  let cm: RegExpExecArray | null
  while ((cm = cloudRx.exec(text)) !== null) clouds.push({ cover: cm[1], base: cm[2] ? parseInt(cm[2]) * 100 : null })

  const tempM = text.match(/\b(M?\d{1,2})\/(M?\d{1,2})\b/)
  const parseC = (s: string) => s.startsWith('M') ? -parseInt(s.slice(1)) : parseInt(s)
  const temp = tempM ? parseC(tempM[1]) : null
  const dewpoint = tempM ? parseC(tempM[2]) : null

  let altimeter: number | null = null
  const altA = text.match(/\bA(\d{4})\b/), altQ = text.match(/\bQ(\d{4})\b/)
  if (altA) altimeter = parseInt(altA[1]) / 100
  else if (altQ) altimeter = +(parseInt(altQ[1]) * 0.029530).toFixed(2)

  const ceilingLayers = clouds.filter(c => ['BKN','OVC','OVX','VV'].includes(c.cover))
  const ceiling = ceilingLayers.length ? Math.min(...ceilingLayers.map(c => c.base ?? 99999)) : null

  return {
    raw: raw.trim(), station: icao.toUpperCase(),
    flightCategory: computeCategory(ceiling, vis),
    windDir, windSpeed, windGust, visibilitySM: vis,
    clouds, temp, dewpoint, altimeter, source,
    fetchedAt: new Date().toISOString()
  }
}

function fromAwc(m: Record<string, unknown>, station: string): MetarData {
  const vis = parseVisib(m.visib)
  const clouds: { cover: string; base: number | null }[] = []
  const add = (cover: unknown, base: unknown) => {
    if (cover && !['CLR','SKC','CAVOK'].includes(String(cover)))
      clouds.push({ cover: String(cover), base: base != null ? Number(base) : null })
  }
  if (Array.isArray(m.clouds)) for (const c of m.clouds as { cover?: string; base?: number }[]) add(c?.cover, c?.base)
  for (const n of [1,2,3,4]) add(m[`cldCvg${n}`], m[`cldBas${n}`])
  const ceilingLayers = clouds.filter(c => ['BKN','OVC','OVX','VV'].includes(c.cover))
  const ceiling = ceilingLayers.length ? Math.min(...ceilingLayers.map(c => c.base ?? 99999)) : null
  const rawFc = String(m.fltCat ?? m.fltcat ?? m.flightCategory ?? m.flight_category ?? '').toUpperCase()
  const fc = ['VFR','MVFR','IFR','LIFR'].includes(rawFc) ? rawFc as MetarData['flightCategory'] : computeCategory(ceiling, vis)
  return {
    raw: String(m.rawOb ?? m.raw_text ?? ''), station, flightCategory: fc,
    windDir: m.wdir != null && String(m.wdir) !== 'VRB' ? Number(m.wdir) : null,
    windSpeed: m.wspd != null ? Number(m.wspd) : null,
    windGust: m.wgst != null ? Number(m.wgst) : null,
    visibilitySM: vis, clouds,
    temp: m.temp != null ? Number(m.temp) : null,
    dewpoint: m.dewp != null ? Number(m.dewp) : null,
    altimeter: m.altim != null ? +(Number(m.altim) / 33.8639).toFixed(2) : null,
    source: 'AWC',
    fetchedAt: new Date().toISOString()
  }
}

const METAR_TTL_MS = 60_000
const metarCache = new Map<string, { at: number; metar: MetarData }>()

export async function fetchMetar(icao: string): Promise<MetarData | null> {
  const key = icao.toUpperCase()
  const hit = metarCache.get(key)
  if (hit && Date.now() - hit.at < METAR_TTL_MS) return hit.metar
  const metar = await fetchMetarUncached(icao)
  if (metar) metarCache.set(key, { at: Date.now(), metar })
  return metar
}

async function fetchMetarUncached(icao: string): Promise<MetarData | null> {
  try {
    const url = `https://aviationweather.gov/api/data/metar?ids=${encodeURIComponent(icao)}&format=json&hours=3`
    const { data } = await axios.get<Record<string, unknown>[]>(url, { timeout: 6000 })
    if (data?.length) return fromAwc(data[0], icao.toUpperCase())
  } catch { }

  try {
    const { data: txt } = await axios.get<string>(
      `https://tgftp.nws.noaa.gov/data/observations/metar/stations/${encodeURIComponent(icao.toUpperCase())}.TXT`,
      { timeout: 6000, responseType: 'text' }
    )
    const rawLine = isCurrentReport(txt, METAR_MAX_HOURS) ? txt.trim().split('\n').find(l => /[A-Z]{4}\s+\d{6}Z/.test(l)) ?? '' : ''
    if (rawLine) { const p = parseRawMetar(rawLine, icao, 'NOAA'); if (p) return p }
  } catch { }

  try {
    const { data: txt } = await axios.get<string>(
      `https://metar.vatsim.net/${encodeURIComponent(icao.toUpperCase())}`,
      { timeout: 5000, responseType: 'text' }
    )
    if (txt?.trim() && !/no metar/i.test(txt) && isCurrentReport(txt, METAR_MAX_HOURS)) { const p = parseRawMetar(txt.trim(), icao, 'VATSIM'); if (p) return p }
  } catch { }

  return null
}

export async function fetchTaf(icao: string): Promise<TafData | null> {
  try {
    const url = `https://aviationweather.gov/api/data/taf?ids=${encodeURIComponent(icao)}&format=json`
    const { data } = await axios.get<Record<string, unknown>[]>(url, { timeout: 6000 })
    if (data?.length) {
      const t = data[0]
      return { raw: String(t.rawTAF ?? t.raw_text ?? ''), station: icao.toUpperCase(), source: 'AWC' as const, fetchedAt: new Date().toISOString() }
    }
  } catch { }

  try {
    const { data: txt } = await axios.get<string>(
      `https://tgftp.nws.noaa.gov/data/forecasts/taf/stations/${encodeURIComponent(icao.toUpperCase())}.TXT`,
      { timeout: 6000, responseType: 'text' }
    )
    const raw = txt.trim().split('\n').filter(l => !/^\d{4}\//.test(l)).join('\n').trim()
    if (raw && isCurrentReport(txt, TAF_MAX_HOURS)) return { raw, station: icao.toUpperCase(), source: 'NOAA' as const, fetchedAt: new Date().toISOString() }
  } catch { }

  return null
}

const CANADIAN_METAR_STATIONS: [string, number, number][] = [
  ['CYYZ', 43.68, -79.63], ['CYVR', 49.19, -123.18], ['CYYC', 51.11, -114.02],
  ['CYWG', 49.91, -97.24], ['CYEG', 53.31, -113.58], ['CYOW', 45.32, -75.67],
  ['CYHZ', 44.88, -63.51], ['CYQB', 46.79, -71.39], ['CYYT', 47.62, -52.75],
  ['CYHM', 43.17, -79.94], ['CYKF', 43.46, -80.38], ['CYQG', 42.28, -82.96],
  ['CYSS', 43.01, -82.31], ['CYAM', 46.49, -84.51], ['CYTR', 44.12, -77.53],
  ['CYXU', 43.03, -81.15], ['CYGK', 44.23, -76.60], ['CYSB', 46.62, -80.80],
  ['CYQT', 48.37, -89.32], ['CYTS', 48.57, -81.38], ['CYYB', 46.36, -79.42],
  ['CYGQ', 49.69, -86.45], ['CYXL', 50.11, -91.91], ['CYMM', 56.65, -111.22],
]

export async function fetchNearestMetar(
  targetIcao: string, lat: number, lon: number
): Promise<NearestMetarResult | null> {
  try {
    const isd = getStationList()
    const allStations: [string, number, number][] = isd.length > 100
      ? isd.map(s => [s.icao, s.lat, s.lon] as [string, number, number])
      : [
          ...WINDS_STATIONS.map(([id, slat, slon]) => ['K' + id, slat, slon] as [string, number, number]),
          ...CANADIAN_METAR_STATIONS,
        ]
    const candidates = allStations
      .filter(([id]) => id.toUpperCase() !== targetIcao.toUpperCase())
      .map(([id, slat, slon]) => ({ id, dist: haversineNm(lat, lon, slat, slon) }))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 6)

    if (!candidates.length) return null

    const ids = candidates.map(c => c.id).join(',')
    const url = `https://aviationweather.gov/api/data/metar?ids=${ids}&format=json&hours=3`
    const { data } = await axios.get<Record<string, unknown>[]>(url, { timeout: 10000 })
    if (!Array.isArray(data) || !data.length) return null

    let best: { dist: number; station: string; record: Record<string, unknown> } | null = null
    for (const m of data) {
      const stId = String(m.icaoId ?? '').toUpperCase()
      const cand = candidates.find(c => c.id.toUpperCase() === stId)
      if (!cand) continue
      if (!best || cand.dist < best.dist) best = { dist: cand.dist, station: stId, record: m }
    }
    if (!best) return null

    const metar = fromAwc(best.record, best.station)
    const taf = await fetchTaf(best.station)
    return { metar, taf, station: best.station, distNm: Math.round(best.dist) }
  } catch { return null }
}

export interface SigmetData {
  id: string
  type: 'SIGMET' | 'AIRMET'
  hazard: string
  designation?: string | null
  severity: string | null
  qualifier: string | null
  altLow: number | null
  altHi: number | null
  raw: string
  validTimeTo: string | null
  coords: [number, number][]
}

const SEV_MAP: Record<number, string> = { 1: 'LT', 2: 'MOD', 3: 'SEV', 4: 'EXT', 5: 'EXT' }

export async function fetchSigmetsAirmets(
  depLat: number, depLon: number, arrLat: number, arrLon: number
): Promise<SigmetData[]> {
  try {
    const pad = 2
    const minLat = (Math.min(depLat, arrLat) - pad).toFixed(2)
    const maxLat = (Math.max(depLat, arrLat) + pad).toFixed(2)
    const minLon = (Math.min(depLon, arrLon) - pad).toFixed(2)
    const maxLon = (Math.max(depLon, arrLon) + pad).toFixed(2)
    const url = `https://aviationweather.gov/api/data/airsigmet?format=json&bbox=${minLon},${minLat},${maxLon},${maxLat}`
    const { data } = await axios.get<Record<string, unknown>[]>(url, { timeout: 10000 })
    if (!Array.isArray(data)) return []
    const minLatN = parseFloat(minLat), maxLatN = parseFloat(maxLat)
    const minLonN = parseFloat(minLon), maxLonN = parseFloat(maxLon)
    const inRoute = data.filter(d => {
      const coords = (d.coords as { lat: number; lon: number }[] | null) ?? []
      if (!coords.length) return false
      const lats = coords.map(c => c.lat), lons = coords.map(c => c.lon)
      return Math.max(...lats) >= minLatN && Math.min(...lats) <= maxLatN
          && Math.max(...lons) >= minLonN && Math.min(...lons) <= maxLonN
    })
    return inRoute.map(d => {
      const hazard = String(d.hazard ?? '')
      const rawText = String(d.rawAirSigmet ?? '')
      const desMatch = rawText.match(/SIGMET\s+([0-9]+[A-Z]?)/i) ?? rawText.match(/SIG[A-Z]*\s+([0-9]+[A-Z]?)/i)
      const designation = desMatch ? `SIGMET ${desMatch[1]}` : (d.seriesId ? `SIG ${d.seriesId}` : null)
      const sevNum = d.severity != null ? Number(d.severity) : null
      const severity = hazard === 'CONVECTIVE' ? null : (sevNum != null ? (SEV_MAP[sevNum] ?? null) : null)
      const validTimeTo = d.validTimeTo != null
        ? new Date(Number(d.validTimeTo) * 1000).toISOString()
        : null
      return {
        id: String(d.icaoId ?? d.seriesId ?? Math.random().toString(36).slice(2)),
        type: String(d.airSigmetType ?? '').toUpperCase().includes('SIGMET') ? 'SIGMET' : 'AIRMET',
        hazard,
        designation,
        severity,
        qualifier: d.alphaChar ? String(d.alphaChar) : null,
        altLow: d.altitudeLow1 != null ? Number(d.altitudeLow1) : null,
        altHi: d.altitudeHi1 != null ? Number(d.altitudeHi1) : null,
        raw: rawText,
        validTimeTo,
        coords: ((d.coords as { lat: number; lon: number }[] | null) ?? []).map(c => [c.lat, c.lon] as [number, number]),
      }
    }) as SigmetData[]
  } catch { return [] }
}

export interface WindLevel {
  altitude: number
  direction: number | null
  speed: number | null
  temp: number | null
}

export interface WindsAloftData {
  station: string
  distNm: number
  levels: WindLevel[]
  validTime: string | null
  fetchedAt: string
}

const MAX_WINDS_STATION_NM = 300

function parseWindCode(code: string, altitudeFt: number): WindLevel {
  const base: WindLevel = { altitude: altitudeFt, direction: null, speed: null, temp: null }
  if (!code || code === '////') return base

  let windPart: string
  if (/^\d{6}$/.test(code)) {
    windPart = code.slice(0, 4)
    base.temp = -parseInt(code.slice(4))
  } else {
    const m = code.match(/^(\d{4})([+-]\d+)?$/)
    if (!m) return base
    windPart = m[1]
    if (m[2]) base.temp = parseInt(m[2])
  }

  if (windPart.startsWith('99')) return base

  const dd = parseInt(windPart.slice(0, 2))
  const ss = parseInt(windPart.slice(2, 4))
  if (dd === 0 && ss === 0) return base

  if (dd > 50) {
    base.direction = (dd - 50) * 10
    base.speed = ss + 100
  } else {
    base.direction = dd * 10
    base.speed = ss
  }
  return base
}

const WINDS_STATIONS: [string, number, number][] = [
  ['ACK', 41.25, -70.06], ['AGC', 40.35, -79.93], ['ALB', 42.75, -73.80],
  ['ALS', 37.43, -105.87], ['AMA', 35.22, -101.71], ['ATL', 33.64, -84.43],
  ['ABI', 32.41, -99.68], ['ABQ', 35.04, -106.61], ['ABR', 45.45, -98.42],
  ['BAM', 40.60, -116.92], ['BCE', 37.71, -112.15], ['BDL', 41.94, -72.68],
  ['BFF', 41.87, -103.60], ['BHM', 33.56, -86.75], ['BIH', 37.37, -118.36],
  ['BIL', 45.81, -108.54], ['BLH', 33.62, -114.72], ['BNA', 36.12, -86.68],
  ['BOI', 43.56, -116.22], ['BOS', 42.36, -71.01], ['BRO', 25.91, -97.43],
  ['CLE', 41.41, -81.85], ['CLT', 35.21, -80.94], ['CVG', 39.05, -84.67],
  ['DAY', 39.90, -84.22], ['DDC', 37.76, -99.97], ['DEN', 39.86, -104.67],
  ['DFW', 32.90, -97.04], ['DTW', 42.21, -83.35], ['ELY', 39.30, -114.84],
  ['GGW', 48.21, -106.62], ['GJT', 39.12, -108.53], ['GRB', 44.49, -88.13],
  ['GRR', 42.88, -85.52], ['GSO', 36.10, -79.94], ['IAH', 29.98, -95.34],
  ['IND', 39.72, -86.29], ['JAX', 30.49, -81.69], ['JFK', 40.64, -73.78],
  ['LAS', 36.08, -115.15], ['LAX', 33.94, -118.41], ['LBF', 41.12, -100.96],
  ['MFR', 42.37, -122.87], ['MIA', 25.80, -80.29], ['MOB', 30.69, -88.24],
  ['MSP', 44.88, -93.22], ['MSY', 29.99, -90.26], ['OKC', 35.39, -97.60],
  ['OMA', 41.30, -95.90], ['ORD', 41.97, -87.91], ['ORF', 36.90, -76.01],
  ['PDX', 45.59, -122.60], ['PHX', 33.44, -112.01], ['PIT', 40.49, -80.23],
  ['PVD', 41.72, -71.43], ['SAT', 29.53, -98.47], ['SEA', 47.45, -122.31],
  ['SFO', 37.62, -122.38], ['SLC', 40.79, -111.98], ['STC', 45.55, -94.06],
  ['STL', 38.75, -90.37], ['TLH', 30.40, -84.35], ['TUL', 36.20, -95.89],
  ['YKM', 46.57, -120.54],
]

export async function fetchWindsAloft(icao: string, depLat: number, depLon: number): Promise<WindsAloftData | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
    const url = 'https://aviationweather.gov/api/data/windtemp?region=us&level=low&fcst=06'
    const { data: text } = await axios.get<string>(url, { timeout: 8000, responseType: 'text' })
    const lines = text.split('\n').map(l => l.trimEnd())

    const headerIdx = lines.findIndex(l => /^FT\s/.test(l))
    if (headerIdx === -1) return null

    const header = lines[headerIdx]
    const columns = [...header.matchAll(/\d+/g)].map(m => ({ altitude: parseInt(m[0]), end: m.index! + m[0].length }))

    const stationMap = new Map<string, string>()
    for (let i = headerIdx + 1; i < lines.length; i++) {
      const id = lines[i].slice(0, 3)
      if (/^[A-Z]{3}$/.test(id) && (lines[i][3] ?? ' ') === ' ') stationMap.set(id, lines[i])
    }

    const shortId = icao.length === 4 ? icao.slice(1).toUpperCase() : icao.toUpperCase()
    let stationLine = icao.toUpperCase().startsWith('K') ? stationMap.get(shortId) : undefined
    let usedStation = stationLine ? shortId : null
    let distNm = 0

    if (!stationLine && depLat != null && depLon != null) {
      let bestDist = Infinity
      for (const [sid, slat, slon] of WINDS_STATIONS) {
        if (!stationMap.has(sid)) continue
        const d = haversineNm(depLat, depLon, slat, slon)
        if (d < bestDist) { bestDist = d; usedStation = sid }
      }
      if (bestDist > MAX_WINDS_STATION_NM) return null
      distNm = Math.round(bestDist)
      if (usedStation) stationLine = stationMap.get(usedStation)
    }

    if (!stationLine || !usedStation) return null

    const levels: WindLevel[] = columns.flatMap((col, i) => {
      const start = i === 0 ? 3 : columns[i - 1].end
      const code = stationLine!.slice(start, col.end).trim()
      return code ? [parseWindCode(code, col.altitude)] : []
    })

    const validLine = lines.find(l => /VALID\s+\d{6}Z/.test(l))
    const validTime = validLine?.match(/VALID\s+(\d{6}Z)/)?.[1] ?? null

    return { station: usedStation, distNm, levels, validTime, fetchedAt: new Date().toISOString() }
    } catch {
      if (attempt === 0) await new Promise<void>(r => setTimeout(r, 400))
    }
  }
  return null
}