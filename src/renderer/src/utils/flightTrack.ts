import type { LogbookEntry } from '../types'

export type TrackPoint = [number, number, number?, number?]

export function parseTrack(raw: string | null): TrackPoint[] {
  if (!raw) return []
  try {
    return (JSON.parse(raw) as TrackPoint[]).filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
  } catch {
    return []
  }
}

function nmBetween(a: TrackPoint, b: TrackPoint) {
  const r = Math.PI / 180
  const h = Math.sin((b[0] - a[0]) * r / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin((b[1] - a[1]) * r / 2) ** 2
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function trackProfile(track: TrackPoint[]) {
  const nm: number[] = []
  track.forEach((p, i) => nm.push(i ? nm[i - 1] + nmBetween(track[i - 1], p) : 0))
  const max = (k: 2 | 3) => {
    const v = track.map(p => p[k]).filter((x): x is number => Number.isFinite(x))
    return v.length ? Math.max(...v) : null
  }
  return { nm, totalNm: nm[nm.length - 1] ?? 0, maxAltFt: max(2), maxGsKt: max(3) }
}

export function minutesBetween(from: string | null, to: string | null) {
  if (!from || !to) return null
  const m = (Date.parse(to) - Date.parse(from)) / 60000
  return Number.isFinite(m) && m >= 0 ? Math.round(m) : null
}

const CSV_COLUMNS: [string, keyof LogbookEntry][] = [
  ['Logged (UTC)', 'created_at'], ['From', 'departure_icao'], ['To', 'arrival_icao'], ['Aircraft', 'aircraft_type'], ['Tail', 'tail_number'],
  ['Client', 'client_name'], ['Passengers', 'pax_count'], ['Trip type', 'mission_type'], ['Empty leg', 'is_empty_leg'],
  ['Out', 'out_time'], ['Off', 'off_time'], ['On', 'on_time'], ['In', 'in_time'], ['Block min', 'block_time_min'], ['Flight min', 'flight_time_min'],
  ['Landing fpm', 'landing_vs_fpm'], ['Landing G', 'landing_g_force'], ['Client rating', 'client_rating'], ['Punctuality', 'punctuality_score'],
  ['Departure FBO', 'dep_fbo'], ['Arrival FBO', 'arr_fbo'], ['Remarks', 'notes'],
]

export function toCsv(entries: LogbookEntry[]) {
  const cell = (v: unknown) => {
    if (v == null) return ''
    const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v)
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return [CSV_COLUMNS.map(c => c[0]), ...entries.map(e => CSV_COLUMNS.map(c => cell(e[c[1]])))].map(r => r.join(',')).join('\r\n')
}
