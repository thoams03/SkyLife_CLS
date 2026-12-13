import { app } from 'electron'
import { join } from 'path'
import { readFileSync, writeFileSync, existsSync, unlinkSync } from 'fs'
import { writeFile, rename } from 'fs/promises'
import { flightTracker, type FlightSnapshot } from './flightTracker'

const MAX_AGE_MS = 12 * 3_600_000
const SAVE_EVERY_MS = 30_000

const file = () => join(app.getPath('userData'), 'active-flight.json')
const remove = () => { try { unlinkSync(file()) } catch { } }

let pending: (FlightSnapshot & { careerId?: number | null }) | null = null

let activeCareer: number | null = null
let flightCareer: number | null = null
export const setActiveCareer = (id: number | null) => { activeCareer = id }
export const flightOwner = () => flightCareer
const snapshot = () => {
  const snap = flightTracker.exportSnapshot()
  return snap && { ...snap, careerId: flightCareer }
}

export function loadPendingSnapshot(): void {
  try {
    if (!existsSync(file())) return
    const snap = JSON.parse(readFileSync(file(), 'utf-8')) as FlightSnapshot
    if (snap.v !== 1 || Date.now() - new Date(snap.savedAt).getTime() > MAX_AGE_MS) { remove(); return }
    pending = snap
    flightTracker.held = true
  } catch (e) {
    console.warn('[flight] Snapshot unreadable, ignoring:', (e as Error).message)
    remove()
  }
}

export function getPendingSummary() {
  return pending && {
    careerId: pending.careerId ?? null,
    stage: pending.state.stage,
    departedAt: pending.state.outTime,
    savedAt: pending.savedAt,
    blockTimeMin: Math.round(pending.blockMs / 60000)
  }
}

export function resumeSnapshot(): boolean {
  const snap = pending
  pending = null
  flightTracker.held = false
  if (!snap || flightTracker.getState().outTime) { remove(); return false }
  flightTracker.restore(snap)
  flightCareer = snap.careerId ?? null
  return true
}

export function discardSnapshot(): void {
  pending = null
  flightTracker.held = false
  remove()
}

export function startFlightSnapshots(): void {
  let lastStage = ''
  let lastSaveAt = 0
  const save = async () => {
    const snap = snapshot()
    if (!snap) return remove()
    await writeFile(file() + '.tmp', JSON.stringify(snap))
    await rename(file() + '.tmp', file())
  }
  flightTracker.on('stateChange', async (b: { stage: string }) => {
    if (pending) return
    flightCareer = flightTracker.getState().outTime ? flightCareer ?? activeCareer : null
    if (b.stage === lastStage && Date.now() - lastSaveAt < SAVE_EVERY_MS) return
    lastStage = b.stage
    lastSaveAt = Date.now()
    try { await save() } catch (e) { console.warn('[flight] Snapshot write failed:', (e as Error).message) }
  })
  app.on('before-quit', () => {
    if (pending) return
    try {
      const snap = snapshot()
      if (snap) writeFileSync(file(), JSON.stringify(snap))
    } catch { }
  })
}
