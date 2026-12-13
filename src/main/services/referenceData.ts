import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import Papa from 'papaparse'

const BASE = 'https://davidmegginson.github.io/ourairports-data'
export const REFERENCE_FILES = ['airports', 'runways', 'countries', 'regions']
const FILES = REFERENCE_FILES
const VERSION_FILE = 'reference-data.json'

const readMeta = (dir: string): { ourairports?: string } => {
  try { return JSON.parse(readFileSync(join(dir, VERSION_FILE), 'utf-8')) } catch { return {} }
}

export const referenceVersion = (dir: string): string | null => readMeta(dir).ourairports ?? null

export async function downloadReferenceData(
  dir: string, get: typeof fetch = fetch, onFile?: (name: string, index: number) => void
): Promise<{ version: string; rows: Record<string, number> }> {
  mkdirSync(dir, { recursive: true })
  const rows: Record<string, number> = {}
  const staged = (name: string) => join(dir, `${name}.csv.download`)
  try {
    for (const [i, name] of FILES.entries()) {
      onFile?.(name, i)
      const res = await get(`${BASE}/${name}.csv`, { signal: AbortSignal.timeout(120_000) })
      if (res.status === 429) throw new Error('The download server is busy. Try again later.')
      if (!res.ok) throw new Error(`${name}.csv: HTTP ${res.status}`)
      const text = await res.text()
      const { data, errors, meta } = Papa.parse(text, { header: true, skipEmptyLines: true })
      if (errors.length > 10 || data.length < 100 || !meta.fields?.includes('id'))
        throw new Error(`${name}.csv looks wrong (${data.length} rows, ${errors.length} parse errors)`)
      writeFileSync(staged(name), text)
      rows[name] = data.length
    }
    for (const name of FILES) renameSync(staged(name), join(dir, `${name}.csv`))
  } finally {
    for (const name of FILES) if (existsSync(staged(name))) rmSync(staged(name))
  }
  const version = new Date().toISOString().slice(0, 10)
  writeFileSync(join(dir, VERSION_FILE), JSON.stringify({ ...readMeta(dir), ourairports: version }, null, 2) + '\n')
  return { version, rows }
}
