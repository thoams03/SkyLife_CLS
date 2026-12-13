import type { SkyDB } from '../database/db'
const EARTH_RADIUS_NM = 3440.065

export function haversineNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => d * Math.PI / 180
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1)
  const a = Math.sin(dLat/2)**2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon/2)**2
  return EARTH_RADIUS_NM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

export function landedAirport(db: SkyDB, track: [number, number, ...number[]][]): string | null {
  const last = track[track.length - 1]
  if (!last) return null
  const [lat, lon] = last
  const near = db.all<{ ident: string; latitude_deg: number; longitude_deg: number }>(
    `SELECT ident, latitude_deg, longitude_deg FROM airports
     WHERE latitude_deg BETWEEN ? AND ? AND longitude_deg BETWEEN ? AND ? AND type NOT IN ('heliport','closed','seaplane_base')`,
    lat - 0.1, lat + 0.1, lon - 0.15, lon + 0.15)
  let best: string | null = null, bestNm = 5
  for (const a of near) {
    const d = haversineNm(lat, lon, a.latitude_deg, a.longitude_deg)
    if (d < bestNm) { bestNm = d; best = a.ident }
  }
  return best
}
