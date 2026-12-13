import { dirname, join } from 'path'
import { existsSync, readFileSync, writeFileSync, renameSync } from 'fs'
import { getDb } from '../database/db'
import { loadCompany } from './companyService'

export interface FboEntry {
  name:  string
  chain: 'Signature' | 'Atlantic' | 'Million Air' | 'Jet Aviation' | 'Avflight' | 'Modern' | 'Other'
}

export const USER_FBOS_FILE = 'fbos.user.json'

type Fbo = { name: string }
type UserFbos = { version: 1; airports: Record<string, { name: string }[]> }

function userFbosPath(): string {
  return join(dirname(getDb().dbPath), USER_FBOS_FILE)
}

function loadUserFbos(): UserFbos {
  const path = userFbosPath()
  if (!existsSync(path)) return { version: 1, airports: {} }
  try {
    const file = JSON.parse(readFileSync(path, 'utf-8')) as Partial<UserFbos>
    return { version: 1, airports: file.airports ?? {} }
  } catch (e) {
    throw new Error(`${USER_FBOS_FILE} could not be read: ${(e as Error).message}`)
  }
}

function writeUserFbos(file: UserFbos): void {
  const sorted: UserFbos['airports'] = {}
  for (const icao of Object.keys(file.airports).sort()) sorted[icao] = file.airports[icao]
  const path = userFbosPath()
  writeFileSync(path + '.tmp', JSON.stringify({ version: 1, airports: sorted }, null, 2) + '\n')
  renameSync(path + '.tmp', path)
}

function readUser(codes: string[]): { code: string; fbos: Fbo[] } | null {
  let airports: UserFbos['airports']
  try { airports = loadUserFbos().airports } catch (e) {
    console.warn('[fbo]', (e as Error).message)
    return null
  }
  for (const code of codes) {
    const list = airports[code]
    if (list) return { code, fbos: list.map(f => ({ name: f.name })) }
  }
  return null
}


const CHAIN_MAP: [RegExp, FboEntry['chain']][] = [
  [/signature/i,         'Signature'   ],
  [/atlantic/i,          'Atlantic'    ],
  [/million\s*air/i,     'Million Air' ],
  [/jet\s*aviation/i,    'Jet Aviation'],
  [/avflight/i,          'Avflight'    ],
  [/modern\s*aviation/i, 'Modern'      ],
]

function detectChain(name: string): FboEntry['chain'] {
  for (const [re, chain] of CHAIN_MAP) {
    if (re.test(name)) return chain
  }
  return 'Other'
}

function airportCodes(code: string): string[] {
  const row = getDb().get<{ ident: string; icao_code: string | null; gps_code: string | null }>(
    'SELECT ident, icao_code, gps_code FROM airports WHERE ident = ? OR icao_code = ? OR gps_code = ?', code, code, code
  )
  return [...new Set([row?.icao_code, row?.gps_code, row?.ident, code].filter((c): c is string => !!c))]
}

export function listFbos(icao: string): FboEntry[] {
  return getEditableFbos(icao).fbos.map(name => ({ name, chain: detectChain(name) }))
}

export interface EditableFbos {
  icao: string
  fbos: string[]
  source: 'user' | 'none'
}

export function getEditableFbos(icao: string): EditableFbos {
  const upper = icao.trim().toUpperCase()
  const edited = readUser(airportCodes(upper))
  if (edited) return { icao: edited.code, fbos: edited.fbos.map(f => f.name), source: 'user' }
  return { icao: upper, fbos: [], source: 'none' }
}

export function saveUserFbos(icao: string, fbos: string[]): EditableFbos {
  const upper = icao.trim().toUpperCase()
  if (!/^[A-Z0-9]{2,7}$/.test(upper)) throw new Error(`"${icao}" is not an airport code`)
  const seen = new Set<string>()
  const clean: { name: string }[] = []
  for (const raw of fbos) {
    const name = raw.trim()
    if (!name || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    clean.push({ name })
  }
  const file = loadUserFbos()
  for (const code of airportCodes(upper)) delete file.airports[code]
  file.airports[upper] = clean
  writeUserFbos(file)
  return getEditableFbos(upper)
}

export function resetUserFbos(icao: string): EditableFbos {
  const upper = icao.trim().toUpperCase()
  const file = loadUserFbos()
  for (const code of airportCodes(upper)) delete file.airports[code]
  writeUserFbos(file)
  return getEditableFbos(upper)
}

export function defaultFbo(icao: string, companyId: string | null): string | null {
  const company = companyId ? loadCompany(companyId) : null
  const owned = company?.ownedFbos?.find(f => f.icao === icao)?.name
  if (owned) return owned
  const list = getEditableFbos(icao).fbos
  const preferred = company?.preferredFbos?.[icao]
  if (preferred && list.includes(preferred)) return preferred
  return list[0] ?? null
}
