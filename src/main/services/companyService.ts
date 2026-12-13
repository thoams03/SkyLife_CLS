import { app } from 'electron'
import { join, dirname } from 'path'
import { mkdirSync, copyFileSync, existsSync } from 'fs'
import type { CompanyConfig } from '../../renderer/src/types'
import { getDb } from '../database/db'
import { readCompanies } from './companyFiles'

function getCompaniesPath(): string {
  if (app.isPackaged) return join(process.resourcesPath, 'companies')
  return join(__dirname, '../../companies')
}

function userCompaniesPath(): string {
  const dir = join(dirname(getDb().dbPath), 'companies')
  try {
    mkdirSync(dir, { recursive: true })
    for (const [from, to] of [['README.txt', 'README.txt'], [join('template', 'template.json'), join('template', 'template.json')]]) {
      if (existsSync(join(dir, to))) continue
      mkdirSync(dirname(join(dir, to)), { recursive: true })
      copyFileSync(join(getCompaniesPath(), from), join(dir, to))
    }
  } catch (e) {
    console.warn('[companies] could not prepare the custom folder:', (e as Error).message)
  }
  return dir
}

let _cache: CompanyConfig[] | null = null

export function loadAllCompanies(): CompanyConfig[] {
  _cache ??= readCompanies([getCompaniesPath(), userCompaniesPath()])
  return _cache
}

export function loadCompany(id: string): CompanyConfig | null {
  return loadAllCompanies().find(c => c.id === id) ?? null
}