import { readdirSync, readFileSync, existsSync } from 'fs'
import { join } from 'path'
import type { CompanyConfig } from '../../renderer/src/types'

const CLIENT_TYPES = ['charter_request', 'jet_card', 'vip_charter', 'fractional_owner']

function problem(c: any): string | null {
  const text = (v: unknown) => typeof v === 'string' && v.trim() !== ''
  const list = (v: unknown, ok: (x: any) => boolean) => Array.isArray(v) && v.length > 0 && v.every(ok)
  if (!text(c?.id) || !text(c.name)) return '"id" and "name" are required'
  if (!list(c.domiciles, text)) return '"domiciles" must list at least one airport code'
  if (!Array.isArray(c.maintenanceBases) || !c.maintenanceBases.every((b: any) => text(b?.icao))) return '"maintenanceBases" must be a list of { icao, intervalHours }'
  const aircraft = (f: any) => text(f?.type) && text(f.icao) && text(f.category) && list(f.tails, text) &&
    ['maxPax', 'maxRangeNm', 'minRunwayFt', 'maxZFW_lbs', 'maxPayload_lbs'].every(k => typeof f[k] === 'number')
  if (!list(c.fleet, aircraft)) return '"fleet" needs at least one aircraft with type, icao, category, tails and all five limits'
  if (c.clientTypes !== undefined && !list(c.clientTypes, t => CLIENT_TYPES.includes(t))) return `"clientTypes" must list at least one of: ${CLIENT_TYPES.join(', ')}`
  return null
}

export function readCompanies(dirs: string[]): CompanyConfig[] {
  const byId = new Map<string, CompanyConfig>()
  for (const dir of dirs) {
    if (!existsSync(dir)) continue
    for (const f of readdirSync(dir).filter(f => f.toLowerCase().endsWith('.json'))) {
      try {
        const c = JSON.parse(readFileSync(join(dir, f), 'utf-8').replace(/^﻿/, ''))
        const why = problem(c)
        if (why) console.warn(`[companies] skipped ${f}: ${why}`)
        else byId.set(c.id, c as CompanyConfig)
      } catch (e) {
        console.warn(`[companies] skipped ${f}:`, (e as Error).message)
      }
    }
  }
  return [...byId.values()]
}
