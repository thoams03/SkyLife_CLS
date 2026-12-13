import type { CompanyConfig, FleetConfig } from '../../renderer/src/types'
import type { SkyDB } from '../database/db'

export const NONSTOP_FACTOR = 0.8
export const nonstopLimitNm = (maxRangeNm: number) => maxRangeNm * NONSTOP_FACTOR

export const EU_MARKET = [
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV',
  'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'NO', 'IS', 'LI', 'CH'
]

const HOME_CONTINENT: Record<string, string> = { US: 'NA', EU: 'EU' }

export interface Place { iso_country: string; continent: string }

export function homeMarket(company: Pick<CompanyConfig, 'homeMarket'>): Set<string> {
  return new Set((company.homeMarket ?? ['US']).flatMap(m => m === 'EU' ? EU_MARKET : [m]))
}

export function inServiceArea(p: Place, ft: Pick<FleetConfig, 'serviceArea'>, company: Pick<CompanyConfig, 'homeMarket'>): boolean {
  if (ft.serviceArea !== 'regional') return true
  const continent = HOME_CONTINENT[(company.homeMarket ?? ['US'])[0]]
  return p.continent === continent || homeMarket(company).has(p.iso_country)
}

export function canFlyTrip(dep: Place, arr: Place, ft: Pick<FleetConfig, 'serviceArea'>,
  company: Pick<CompanyConfig, 'homeMarket'>, revenue: boolean): boolean {
  if (!inServiceArea(dep, ft, company) || !inServiceArea(arr, ft, company)) return false
  if (!revenue) return true
  const market = homeMarket(company)
  if (dep.iso_country === arr.iso_country && !market.has(dep.iso_country)) return false
  if (ft.serviceArea === 'regional' && !market.has(dep.iso_country) && !market.has(arr.iso_country)) return false
  return true
}

export function companyHubs(company: Pick<CompanyConfig, 'hubs' | 'ownedFbos'>): { icao: string; share: number }[] {
  if (company.hubs && Object.keys(company.hubs).length) return Object.entries(company.hubs).map(([icao, share]) => ({ icao, share }))
  const owned = [...new Set((company.ownedFbos ?? []).map(f => f.icao))]
  return owned.map(icao => ({ icao, share: 0.4 / owned.length }))
}

export const domicileIcaos = (company: Pick<CompanyConfig, 'domiciles'>) =>
  (company.domiciles ?? []).map(d => d.split(' ')[0].trim()).filter(Boolean)

export interface RestrictedList {
  military?: { ident: string }[]; namePatterns?: string[]; civilNameHints?: string[]; dualUseAllow?: string[]
}
const FAA_COUNTRIES = ['US', 'PR', 'GU', 'VI', 'AS', 'MP', 'UM']

export function syncRestrictedAirports(db: SkyDB, list: RestrictedList): number {
  const civil = list.civilNameHints ?? []
  const notCivil = civil.map(() => ' AND name NOT LIKE ?').join('')
  db.transaction(() => {
    db.run('DELETE FROM restricted_airports')
    for (const m of list.military ?? []) db.run(
      `INSERT OR IGNORE INTO restricted_airports (ident, reason)
       SELECT ident, 'military' FROM airports WHERE ? IN (ident, icao_code, gps_code, local_code)
       UNION SELECT ?, 'military'`, [m.ident, m.ident])
    for (const p of list.namePatterns ?? []) db.run(
      `INSERT OR IGNORE INTO restricted_airports (ident, reason)
       SELECT ident, 'military (name)' FROM airports
       WHERE name LIKE ? AND iso_country NOT IN (${FAA_COUNTRIES.map(() => '?').join(',')})${notCivil}`,
      [p, ...FAA_COUNTRIES, ...civil])
    for (const a of list.dualUseAllow ?? []) db.run('DELETE FROM restricted_airports WHERE ident = ?', [a])
  })()
  return db.get<{ n: number }>('SELECT COUNT(*) n FROM restricted_airports')?.n ?? 0
}
