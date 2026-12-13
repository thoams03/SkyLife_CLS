import type { LogbookEntry } from '../types'

const RECENT = 5

export const TYPE_LABEL: Record<string, string> = {
  vip_charter: 'VIP charter', charter_request: 'Charter', jet_card: 'Jet card', fractional_owner: 'Owner flight',
  medevac: 'Medevac', cargo: 'Cargo', ferry: 'Repositioning', empty: 'Empty legs', unknown: 'Not recorded',
}
export const GRADES = [['Greaser', '120 fpm or less'], ['Smooth', '121 to 220'], ['Firm', '221 to 360'], ['Hard', '361 to 550'], ['Severe', 'over 550']]
export const tripType = (l: LogbookEntry) => l.is_empty_leg ? 'empty' : l.mission_type ?? 'unknown'

export const toDate = (v: string) => new Date(/Z$/.test(v) ? v : `${v.replace(' ', 'T')}Z`)
export const fmtDate = (v: string | null | undefined) => v ? toDate(v).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'Never'
export const fmtMonth = (m: string) => new Date(`${m}-15`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
export const fmtMin = (m: number) => `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}m`

const avg = (v: number[]) => v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
const trend = (v: number[]) => ({ all: avg(v), recent: v.length > RECENT ? avg(v.slice(-RECENT)) : null, count: v.length })
const present = (v: (number | null)[]) => v.filter((x): x is number => x != null)

export function pilotStats(entries: LogbookEntry[]) {
  const legs = [...entries].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id)

  const touchdowns = legs.filter(l => l.landing_vs_fpm)
  const rate = (l: LogbookEntry) => Math.abs(l.landing_vs_fpm!)
  const bySoftness = [...touchdowns].sort((a, b) => rate(a) - rate(b))

  const types = new Map<string, number>()
  for (const l of legs) {
    const key = tripType(l)
    types.set(key, (types.get(key) ?? 0) + 1)
  }

  const months: { month: string; legs: number; blockMin: number }[] = []
  for (const l of legs) {
    const month = l.created_at.slice(0, 7)
    let last = months[months.length - 1]
    while (last && last.month < month) {
      const [y, m] = last.month.split('-').map(Number)
      last = { month: m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`, legs: 0, blockMin: 0 }
      months.push(last)
    }
    if (!last) months.push(last = { month, legs: 0, blockMin: 0 })
    last.legs++
    last.blockMin += l.block_time_min ?? 0
  }

  const punctuality = present(legs.map(l => l.punctuality_score))

  return {
    touchdowns,
    rate: trend(touchdowns.map(rate)),
    avgG: avg(present(touchdowns.map(l => l.landing_g_force))),
    softest: bySoftness[0] ?? null,
    hardest: bySoftness[bySoftness.length - 1] ?? null,
    rating: trend(present(legs.filter(l => l.client_name).map(l => l.client_rating))),
    punctuality: trend(punctuality),
    onTime: punctuality.filter(p => p >= 99).length,
    passengers: legs.reduce((s, l) => s + l.pax_count, 0),
    types: [...types].sort((a, b) => b[1] - a[1]),
    months,
    avgBlockMin: avg(present(legs.map(l => l.block_time_min))),
    longestBlockMin: Math.max(0, ...legs.map(l => l.block_time_min ?? 0)),
    recent: legs.slice(-RECENT).reverse(),
  }
}
