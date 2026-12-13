import axios from 'axios'
import Papa from 'papaparse'
import path from 'path'
import { app } from 'electron'
import fs from 'fs'


export interface StationInfo { icao: string; lat: number; lon: number }

const ISD_URL = 'https://www.ncei.noaa.gov/pub/data/noaa/isd-history.csv'
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000

let _stations: StationInfo[] = []

function cachePath(): string {
  return path.join(app.getPath('userData'), 'isd-stations.json')
}

function parseIsd(csv: string): StationInfo[] {
  const stations: StationInfo[] = []
  const minEndYear = new Date().getFullYear() - 1
  const rows = Papa.parse<string[]>(csv, { skipEmptyLines: true }).data
  for (let i = 1; i < rows.length; i++) {
    const parts = rows[i].map(s => s.trim())
    if (parts.length < 11) continue
    const icao = parts[5]
    if (!icao || icao.length !== 4 || !/^[A-Z]{4}$/.test(icao)) continue
    const endYear = parseInt(parts[10]?.slice(0, 4) ?? '0')
    if (endYear < minEndYear) continue
    const lat = parseFloat(parts[6]), lon = parseFloat(parts[7])
    if (isNaN(lat) || isNaN(lon)) continue
    stations.push({ icao, lat, lon })
  }
  return stations
}

function downloadInBackground(): void {
  axios.get<string>(ISD_URL, { timeout: 45000, responseType: 'text' })
    .then(({ data: csv }) => {
      const stations = parseIsd(csv)
      if (stations.length < 100) return
      _stations = stations
      fs.promises.writeFile(cachePath(), JSON.stringify({ fetchedAt: Date.now(), stations }))
        .then(() => console.log(`[stationCache] Refreshed: ${stations.length} ICAO stations cached`))
        .catch(() => { })
    })
    .catch(err => console.warn('[stationCache] Download failed (will retry next run):', err.message))
}

export function initStationCache(): void {
  const cp = cachePath()
  let cacheAge = Infinity

  try {
    if (fs.existsSync(cp)) {
      const { fetchedAt, stations } = JSON.parse(fs.readFileSync(cp, 'utf-8'))
      if (Array.isArray(stations) && stations.length > 100) {
        _stations = stations
        cacheAge = Date.now() - (fetchedAt ?? 0)
        console.log(`[stationCache] Loaded ${stations.length} stations from disk cache`)
      }
    }
  } catch { }

  if (cacheAge > CACHE_TTL_MS) {
    downloadInBackground()
  }
}

export function getStationList(): StationInfo[] { return _stations }