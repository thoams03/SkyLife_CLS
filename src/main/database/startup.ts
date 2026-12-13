import { getDb } from './db'
import { buildPaxManifest } from '../services/logbook'
import { loadCompany } from '../services/companyService'
import { sendStrandedTailsHome, rebalanceToHubs } from '../services/fleetSimulator'

const DONE_KEY = 'startup_cleanup_v1'

export function runStartupCleanup(): void {
  const db = getDb()
  if (db.get('SELECT 1 FROM settings WHERE key = ? AND career_id = 0', DONE_KEY)) return
  db.transaction(() => {
    const logs = db.all<{ id: number; mission_id: number | null; pax_count: number; client_name: string }>(
      'SELECT id, mission_id, pax_count, client_name FROM logbook WHERE client_name IS NOT NULL AND pax_count > 0'
    )
    for (const log of logs) {
      db.run('UPDATE logbook SET pax_manifest = ? WHERE id = ?', [buildPaxManifest(log.mission_id ?? log.id, log.pax_count, log.client_name), log.id])
    }
    db.run(`UPDATE careers
       SET current_base = (SELECT arrival_icao FROM logbook WHERE career_id = careers.id ORDER BY created_at DESC, id DESC LIMIT 1),
           current_tail = (SELECT tail_number FROM logbook WHERE career_id = careers.id ORDER BY created_at DESC, id DESC LIMIT 1)
       WHERE EXISTS (SELECT 1 FROM logbook WHERE career_id = careers.id)`)
    db.run(`UPDATE fleet
       SET current_base = (
         SELECT arrival_icao FROM logbook l
         WHERE l.career_id = fleet.career_id AND l.tail_number = fleet.tail_number
         ORDER BY l.created_at DESC, l.id DESC LIMIT 1)
       WHERE tail_number = (SELECT current_tail FROM careers WHERE id = fleet.career_id)`)
    db.run('DELETE FROM clients WHERE id NOT IN (SELECT MIN(id) FROM clients GROUP BY career_id, first_name, last_name)')
    db.run('CREATE UNIQUE INDEX IF NOT EXISTS idx_clients_name ON clients(career_id, first_name, last_name)')
    db.run(`INSERT OR IGNORE INTO clients (career_id, first_name, last_name, client_type, total_flights, first_flown, last_flown)
       SELECT career_id,
              CASE WHEN instr(client_name,' ')>0 THEN substr(client_name,1,instr(client_name,' ')-1) ELSE client_name END,
              CASE WHEN instr(client_name,' ')>0 THEN substr(client_name,instr(client_name,' ')+1) ELSE '' END,
              'charter', count(*), min(created_at), max(created_at)
       FROM logbook WHERE client_name IS NOT NULL AND trim(client_name) != ''
       GROUP BY career_id, client_name`)
    db.run(`UPDATE clients SET
         total_flights = (SELECT count(*) FROM logbook WHERE career_id = clients.career_id AND client_name = clients.first_name || ' ' || clients.last_name),
         last_flown = (SELECT max(created_at) FROM logbook WHERE career_id = clients.career_id AND client_name = clients.first_name || ' ' || clients.last_name)
       WHERE EXISTS (SELECT 1 FROM logbook WHERE career_id = clients.career_id AND client_name = clients.first_name || ' ' || clients.last_name)`)
    db.run(`DELETE FROM missions WHERE status = 'pending' AND is_empty_leg = 0
         AND departure_icao != (SELECT current_base FROM careers WHERE id = career_id)`)
    db.run(`DELETE FROM missions WHERE status = 'pending' AND is_empty_leg = 1
         AND revenue_mission_id NOT IN (SELECT id FROM missions WHERE status = 'pending')`)
    db.run("INSERT OR REPLACE INTO settings (key, career_id, value) VALUES (?, 0, datetime('now'))", [DONE_KEY])
  })()
}

const FLEET_RULES_KEY = 'fleet_rules_cleanup_v3'

export function runFleetRulesCleanup(): void {
  const db = getDb()
  if (db.get('SELECT 1 FROM settings WHERE key = ? AND career_id = 0', FLEET_RULES_KEY)) return
  db.transaction(() => {
    for (const c of db.all<{ id: number; company_id: string }>('SELECT id, company_id FROM careers')) {
      const company = loadCompany(c.company_id)
      if (!company) continue
      const r = sendStrandedTailsHome(db, c.id, company)
      const toHubs = rebalanceToHubs(db, c.id, company)
      console.log(`[fleet rules] career ${c.id}: ${r.moved.length} tails ferried home, ${r.missionsDeleted} pending missions dropped, ${toHubs.length} repositioned to hubs`)
    }
    db.run("INSERT OR REPLACE INTO settings (key, career_id, value) VALUES (?, 0, datetime('now'))", [FLEET_RULES_KEY])
  })()
  db.save()
}

export function syncCompanyFleets(): void {
  const db = getDb()
  db.transaction(() => {
    for (const c of db.all<{ id: number; company_id: string; current_base: string }>('SELECT id, company_id, current_base FROM careers')) {
      const company = loadCompany(c.company_id)
      if (!company) continue
      const bases = company.maintenanceBases?.map(b => b.icao) ?? []
      let i = 0
      for (const ft of company.fleet) for (const tail of ft.tails) {
        const base = bases.length ? bases[i++ % bases.length] : c.current_base
        db.run(`INSERT OR IGNORE INTO fleet (career_id, tail_number, aircraft_type, current_base, status) VALUES (?,?,?,?,'available')`,
          [c.id, tail, ft.type, base])
      }
    }
  })()
  db.save()
}

export function dropUnofferedOffers(): void {
  const db = getDb()
  db.transaction(() => {
    for (const c of db.all<{ id: number; company_id: string }>('SELECT id, company_id FROM careers')) {
      const types = loadCompany(c.company_id)?.clientTypes
      if (!types) continue
      db.run(`DELETE FROM missions WHERE career_id = ? AND status = 'pending' AND is_empty_leg = 0
           AND mission_type NOT IN (${types.map(() => '?').join(',')})`, [c.id, ...types])
      db.run(`DELETE FROM missions WHERE career_id = ? AND status = 'pending' AND is_empty_leg = 1
           AND revenue_mission_id NOT IN (SELECT id FROM missions WHERE status = 'pending')`, [c.id])
    }
  })()
  db.save()
}
