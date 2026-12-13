import type { SkyDB } from '../database/db'
import { haversineNm } from '../utils/geo'

type Tail = { tail_number: string; current_base: string; latitude_deg: number | null; longitude_deg: number | null }

export function pickTail(db: SkyDB, careerId: number, type: string, base: string): string | undefined {
  const tails = db.all<Tail>(
    `SELECT f.tail_number, f.current_base, a.latitude_deg, a.longitude_deg FROM fleet f
     LEFT JOIN airports a ON a.ident = f.current_base
     WHERE f.career_id=? AND f.aircraft_type=? AND f.status='available'`, careerId, type)
  const here = tails.filter(t => t.current_base === base)
  if (here.length) {
    const own = db.get<{ t: string | null }>('SELECT current_tail t FROM careers WHERE id=?', careerId)?.t
    return (here.find(t => t.tail_number === own) ?? here[Math.floor(Math.random() * here.length)]).tail_number
  }
  const at = db.get<{ latitude_deg: number; longitude_deg: number }>('SELECT latitude_deg, longitude_deg FROM airports WHERE ident=?', base)
  const away = (t: Tail) => at && t.latitude_deg != null && t.longitude_deg != null
    ? haversineNm(at.latitude_deg, at.longitude_deg, t.latitude_deg, t.longitude_deg) : Infinity
  return [...tails].sort((a, b) => away(a) - away(b))[0]?.tail_number
}
