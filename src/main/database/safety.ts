import { copyFileSync, existsSync, readdirSync, unlinkSync } from 'fs'
import { basename, dirname, join } from 'path'

const KEEP_DAILY = 5

export function resolveDataFolder(configured: string | undefined, fallback: string): string {
  if (!configured) return fallback
  if (!existsSync(join(configured, 'skylife.db'))) throw new Error(`No career database was found in your data folder:\n${configured}`)
  return configured
}

const dailyBackups = (dbPath: string): string[] => {
  const name = basename(dbPath)
  return readdirSync(dirname(dbPath))
    .filter(f => f.startsWith(`${name}.`) && /^\d{4}-\d{2}-\d{2}\.bak$/.test(f.slice(name.length + 1)))
    .sort()
    .map(f => join(dirname(dbPath), f))
}

export const newestBackup = (dbPath: string): string | null =>
  dailyBackups(dbPath).pop() ?? (existsSync(`${dbPath}.bak`) ? `${dbPath}.bak` : null)

export function backupDatabase(dbPath: string, now = new Date()): void {
  const path = `${dbPath}.${now.toISOString().slice(0, 10)}.bak`
  if (!existsSync(path)) copyFileSync(dbPath, path)
  for (const old of dailyBackups(dbPath).slice(0, -KEEP_DAILY)) unlinkSync(old)
}
