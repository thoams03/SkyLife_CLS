export const METAR_MAX_HOURS = 3
export const TAF_MAX_HOURS = 30

export function isCurrentReport(text: string, maxHours: number, now = Date.now()): boolean {
  let issued: number | undefined
  const full = text.match(/(\d{4})\/(\d\d)\/(\d\d) (\d\d):(\d\d)/)
  if (full) issued = Date.UTC(+full[1], +full[2] - 1, +full[3], +full[4], +full[5])
  else {
    const z = text.match(/\b(\d\d)(\d\d)(\d\d)Z\b/)
    if (!z) return false
    const d = new Date(now)
    for (const back of [0, 1]) {
      const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, +z[1], +z[2], +z[3])
      if (new Date(t).getUTCDate() === +z[1] && t <= now + 3_600_000) { issued = t; break }
    }
  }
  return issued !== undefined && now - issued <= maxHours * 3_600_000
}
