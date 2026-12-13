import { existsSync, readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import type { SkyDB } from '../database/db'

export interface SceneryEntry {
  icao: string
  source: 'scan' | 'manual'
  pack?: string
  hidden?: boolean
}

const LIST_KEY = 'sceneryList'
const PATH_KEY = 'sceneryCommunityPath'
const SCANNED_KEY = 'sceneryScannedAt'
const UNMAPPED_KEY = 'sceneryUnmapped'
const PACKMAP_KEY = 'sceneryPackMap'

export function extractIcaos(text: string, known: Set<string>): string[] {
  const up = text.toUpperCase()
  const bracketed = [...up.matchAll(/\(([A-Z0-9]{4})\)/g)].map(m => m[1]).filter(t => known.has(t))
  if (bracketed.length) return [...new Set(bracketed)]
  const all = [...new Set(up.split(/[^A-Z0-9]+/).filter(t => known.has(t)))]
  const region = (c: string) => (c[0] === 'K' ? 'K' : c.slice(0, 2))
  return all.filter(c => region(c) === region(all[0]))
}

export const parseCodes = (raw: string) => raw.toUpperCase().split(/[\s,]+/).filter(Boolean)

export function detectCommunityPaths(): string[] {
  const local = process.env.LOCALAPPDATA ?? ''
  const roaming = process.env.APPDATA ?? ''
  const found: string[] = []
  for (const cfg of [
    join(roaming, 'Microsoft Flight Simulator', 'UserCfg.opt'),
    join(roaming, 'Microsoft Flight Simulator 2024', 'UserCfg.opt'),
    join(local, 'Packages', 'Microsoft.FlightSimulator_8wekyb3d8bbwe', 'LocalCache', 'UserCfg.opt'),
    join(local, 'Packages', 'Microsoft.Limitless_8wekyb3d8bbwe', 'LocalCache', 'UserCfg.opt'),
  ]) {
    try {
      const m = readFileSync(cfg, 'utf8').match(/InstalledPackagesPath\s+"([^"]+)"/)
      if (m) found.push(join(m[1], 'Community'))
    } catch { }
  }
  found.push(
    join(local, 'Packages', 'Microsoft.FlightSimulator_8wekyb3d8bbwe', 'LocalCache', 'Packages', 'Community'),
    join(local, 'Packages', 'Microsoft.Limitless_8wekyb3d8bbwe', 'LocalCache', 'Packages', 'Community'),
    join(roaming, 'Microsoft Flight Simulator', 'Packages', 'Community'),
    join(roaming, 'Microsoft Flight Simulator 2024', 'Packages', 'Community'),
  )
  return [...new Set(found)].filter(p => existsSync(p))
}

export function scanCommunity(dir: string, known: Set<string>, packMap: Record<string, string> = {}) {
  const hits: { icao: string; pack: string }[] = []
  const unmapped: string[] = []
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    if (!d.isDirectory()) continue
    if (d.name in packMap) {
      for (const icao of parseCodes(packMap[d.name])) hits.push({ icao, pack: d.name })
      continue
    }
    let title = ''
    let isScenery = false
    try {
      const m = JSON.parse(readFileSync(join(dir, d.name, 'manifest.json'), 'utf8').replace(/^﻿/, ''))
      if (m.content_type && String(m.content_type).toUpperCase() !== 'SCENERY') continue
      isScenery = String(m.content_type ?? '').toUpperCase() === 'SCENERY'
      title = String(m.title ?? '')
    } catch { }
    const found = extractIcaos(`${d.name} ${title}`, known)
    for (const icao of found) hits.push({ icao, pack: d.name })
    if (isScenery && !found.length) unmapped.push(d.name)
  }
  return { hits, unmapped }
}

export function mergeScan(prev: SceneryEntry[], hits: { icao: string; pack: string }[]): SceneryEntry[] {
  const hidden = new Set(prev.filter(e => e.hidden).map(e => e.icao))
  const manual = prev.filter(e => e.source === 'manual')
  const manualIds = new Set(manual.map(e => e.icao))
  const scanned = new Map<string, SceneryEntry>()
  for (const h of hits) {
    if (manualIds.has(h.icao) || scanned.has(h.icao)) continue
    scanned.set(h.icao, { icao: h.icao, source: 'scan', pack: h.pack, ...(hidden.has(h.icao) && { hidden: true }) })
  }
  return [...manual, ...scanned.values()].sort((a, b) => a.icao.localeCompare(b.icao))
}

function getSetting(db: SkyDB, key: string): string | null {
  return db.get<{ value: string }>('SELECT value FROM settings WHERE key = ? AND career_id = 0', key)?.value ?? null
}
function setSetting(db: SkyDB, key: string, value: string) {
  db.run(
    `INSERT INTO settings (key, career_id, value, updated_at) VALUES (?, 0, ?, datetime('now'))
     ON CONFLICT(key, career_id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [key, value]
  )
}

function knownIdents(db: SkyDB): Set<string> {
  return new Set(
    db.all<{ ident: string }>(`SELECT ident FROM airports WHERE type IN ('large_airport','medium_airport','small_airport')`)
      .map(r => r.ident).filter(i => /^[A-Z]{4}$/.test(i))
  )
}

function loadJson<T>(db: SkyDB, key: string, fallback: T): T {
  try { return JSON.parse(getSetting(db, key) ?? '') } catch { return fallback }
}
const loadList = (db: SkyDB) => loadJson<SceneryEntry[]>(db, LIST_KEY, [])
const saveList = (db: SkyDB, list: SceneryEntry[]) =>
  setSetting(db, LIST_KEY, JSON.stringify(list.sort((a, b) => a.icao.localeCompare(b.icao))))

export function getSceneryState(db: SkyDB) {
  const custom = getSetting(db, PATH_KEY) ?? ''
  const names = new Map(db.all<{ ident: string; name: string }>('SELECT ident, name FROM airports').map(r => [r.ident, r.name]))
  return {
    customPath: custom,
    resolvedPath: custom || detectCommunityPaths()[0] || '',
    scannedAt: getSetting(db, SCANNED_KEY),
    unmapped: loadJson<string[]>(db, UNMAPPED_KEY, []),
    ignored: Object.entries(loadJson<Record<string, string>>(db, PACKMAP_KEY, {})).filter(([, v]) => !v).map(([k]) => k),
    entries: loadList(db).map(e => ({ ...e, name: names.get(e.icao) ?? '' })),
  }
}

export const setCommunityPath = (db: SkyDB, path: string) => setSetting(db, PATH_KEY, path)

export function runScan(db: SkyDB): { success: boolean; error?: string; found?: number } {
  const dir = getSetting(db, PATH_KEY) || detectCommunityPaths()[0]
  if (!dir || !existsSync(dir)) return { success: false, error: 'Community folder not found. Choose it manually.' }
  try {
    const { hits, unmapped } = scanCommunity(dir, knownIdents(db), loadJson(db, PACKMAP_KEY, {}))
    saveList(db, mergeScan(loadList(db), hits))
    setSetting(db, UNMAPPED_KEY, JSON.stringify(unmapped))
    setSetting(db, SCANNED_KEY, new Date().toISOString())
    return { success: true, found: new Set(hits.map(h => h.icao)).size }
  } catch (e) {
    return { success: false, error: (e as Error).message }
  }
}

export function addManualAirport(db: SkyDB, raw: string): { success: boolean; error?: string } {
  const icao = raw.trim().toUpperCase()
  if (!db.get('SELECT 1 FROM airports WHERE ident = ?', icao)) return { success: false, error: `${icao || 'That code'} is not in the airport database.` }
  saveList(db, [...loadList(db).filter(e => e.icao !== icao), { icao, source: 'manual' }])
  return { success: true }
}

export function removeAirport(db: SkyDB, icao: string, restore = false) {
  saveList(db, loadList(db)
    .filter(e => e.icao !== icao || e.source === 'scan')
    .map(e => (e.icao === icao ? { ...e, hidden: !restore } : e)))
}

export function mapPack(db: SkyDB, pack: string, raw: string): { success: boolean; error?: string } {
  const codes = parseCodes(raw)
  const bad = codes.find(c => !db.get('SELECT 1 FROM airports WHERE ident = ?', c))
  if (bad) return { success: false, error: `${bad} is not in the airport database.` }
  const rest = loadList(db).filter(e => e.pack !== pack && !codes.includes(e.icao))
  saveList(db, [...rest, ...codes.map(icao => ({ icao, source: 'manual' as const, pack }))])
  setSetting(db, PACKMAP_KEY, JSON.stringify({ ...loadJson(db, PACKMAP_KEY, {}), [pack]: codes.join(' ') }))
  setSetting(db, UNMAPPED_KEY, JSON.stringify(loadJson<string[]>(db, UNMAPPED_KEY, []).filter(p => p !== pack)))
  return { success: true }
}

export function unmapPack(db: SkyDB, pack: string) {
  const { [pack]: _, ...rest } = loadJson<Record<string, string>>(db, PACKMAP_KEY, {})
  setSetting(db, PACKMAP_KEY, JSON.stringify(rest))
  saveList(db, loadList(db).filter(e => e.pack !== pack))
}
