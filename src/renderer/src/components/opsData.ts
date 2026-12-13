import { useEffect, useState } from 'react'
import type { CompanyConfig, LogbookEntry, LogbookProfileStats, Mission } from '../types'

export interface AirportInfo { ident: string; name: string; iso_country: string; latitude_deg: number; longitude_deg: number; elevation_ft: number | null }
export interface Metar {
  raw: string; flightCategory: string; windDir: number | null; windSpeed: number | null; windGust: number | null
  visibilitySM: number | null; clouds?: { cover: string; base: number | null }[]; temp: number | null; altimeter: number | null
}
export interface Runway { id: number; length_ft: number | null; width_ft: number | null; le_ident: string | null; he_ident: string | null; le_heading_degT: number | null; he_heading_degT: number | null }
export interface Wx { metar: Metar; station: string; distNm: number }
export interface FleetRow { tail_number: string; aircraft_type: string; current_base: string; current_lat: number | null; current_lon: number | null; status: string }
export interface ClientRow { first_name: string; last_name: string; client_type: string; archetype?: string; satisfaction_score?: number; total_flights: number; last_flown: string | null }

async function weatherFor(icao: string, at?: AirportInfo): Promise<Wx | null> {
  const metar = await window.skylife.weather.metar(icao) as Metar | null
  if (metar) return { metar, station: icao, distNm: 0 }
  if (!at) return null
  const near = await (window.skylife.weather as unknown as {
    nearestMetar: (i: string, lat: number, lon: number) => Promise<Wx | null>
  }).nearestMetar(icao, at.latitude_deg, at.longitude_deg)
  return near
}

export function useLegData(leg: Mission | null, allIcaos: string[], refreshMs?: number) {
  const [airports, setAirports] = useState<Record<string, AirportInfo>>({})
  const [wx, setWx] = useState<{ dep?: Wx | null; arr?: Wx | null }>({})
  const [runways, setRunways] = useState<{ dep: Runway[]; arr: Runway[] }>({ dep: [], arr: [] })
  const key = allIcaos.join(',')
  const dep = leg?.departure_icao, arr = leg?.arrival_icao

  useEffect(() => {
    let live = true
    Promise.all(allIcaos.map(i => window.skylife.airportInfo(i) as Promise<AirportInfo | null>)).then(list => {
      if (!live) return
      setAirports(prev => ({ ...prev, ...Object.fromEntries(list.filter(Boolean).map(a => [(a as AirportInfo).ident, a as AirportInfo])) }))
    })
    return () => { live = false }
  }, [key])

  useEffect(() => {
    let live = true
    setWx({}); setRunways({ dep: [], arr: [] })
    if (!dep || !arr) return
    const run = async () => {
      const [d, a] = await Promise.all([dep, arr].map(i => window.skylife.airportInfo(i) as Promise<AirportInfo | null>))
      weatherFor(dep, d ?? undefined).then(w => live && setWx(p => ({ ...p, dep: w }))).catch(() => live && setWx(p => ({ ...p, dep: null })))
      weatherFor(arr, a ?? undefined).then(w => live && setWx(p => ({ ...p, arr: w }))).catch(() => live && setWx(p => ({ ...p, arr: null })))
      Promise.all([dep, arr].map(i => window.skylife.airports.runways(i) as Promise<Runway[]>))
        .then(([rd, ra]) => live && setRunways({ dep: rd, arr: ra }))
    }
    run()
    return () => { live = false }
  }, [dep, arr])

  useEffect(() => {
    if (!refreshMs || !arr) return
    let live = true
    const id = setInterval(() => {
      (window.skylife.airportInfo(arr) as Promise<AirportInfo | null>)
        .then(a => weatherFor(arr, a ?? undefined))
        .then(w => { if (live && w) setWx(p => ({ ...p, arr: w })) })
        .catch(() => {})
    }, refreshMs)
    return () => { live = false; clearInterval(id) }
  }, [arr, refreshMs])

  return { airports, wx, runways }
}

export interface CareerData {
  company: CompanyConfig | null
  fleet: FleetRow[]
  pilotTail: string | null
  recent: LogbookEntry[]
  stats: LogbookProfileStats | null
  bests: { smoothestVs: number | null; avgRating: number | null } | null
  clients: ClientRow[]
}

export function useCareerData(careerId: number | undefined): CareerData {
  const [data, setData] = useState<CareerData>({ company: null, fleet: [], pilotTail: null, recent: [], stats: null, bests: null, clients: [] })

  useEffect(() => {
    if (!careerId) return
    let live = true
    const put = (patch: Partial<CareerData>) => { if (live) setData(d => ({ ...d, ...patch })) }
    const fleetApi = window.skylife.fleet as unknown as { getWithConfig: (id: number) => Promise<{ fleet: FleetRow[]; company: CompanyConfig | null; pilotTail: string | null }> }
    fleetApi.getWithConfig(careerId).then(f => put({ fleet: f.fleet, company: f.company, pilotTail: f.pilotTail })).catch(() => {})
    window.skylife.logbook.list(careerId, 6).then(r => put({ recent: r as LogbookEntry[] })).catch(() => {})
    window.skylife.logbook.profileStats(careerId).then(stats => put({ stats })).catch(() => {})
    window.skylife.logbook.personalBests(careerId).then(bests => put({ bests })).catch(() => {})
    window.skylife.clients.listAll(careerId).then(c => put({ clients: c as ClientRow[] })).catch(() => {})
    return () => { live = false }
  }, [careerId])

  return data
}
