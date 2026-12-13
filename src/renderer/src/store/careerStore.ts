import { create } from 'zustand'
import type { Career, LogbookEntry } from '../types'

interface CareerStore {
  careers: (Career | null)[]
  activeCareer: Career | null
  isLoading: boolean
  lastEntry: LogbookEntry | null
  loadCareers: () => Promise<void>
  setActiveCareer: (career: Career | null) => void
  deleteCareer: (slot: number) => Promise<void>
  refreshActive: () => Promise<void>
  loadLastEntry: (careerId: number) => Promise<void>
}

export const useCareerStore = create<CareerStore>((set, get) => ({
  careers: [null, null, null, null, null],
  activeCareer: null,
  isLoading: false,
  lastEntry: null,

  loadCareers: async () => {
    set({ isLoading: true })
    try {
      const data = await window.skylife.career.list() as Career[]
      const slots: (Career | null)[] = [null, null, null, null, null]
      for (const c of data) slots[c.slot - 1] = c
      set({ careers: slots })
    } catch (err) {
      console.error('Failed to load careers:', err)
    } finally {
      set({ isLoading: false })
    }
  },

  setActiveCareer: (career) => {
    window.skylife.flight.setCareer(career?.id ?? null)
    set({ activeCareer: career })
  },

  deleteCareer: async (slot) => {
    await window.skylife.career.delete(slot)
    const { activeCareer } = get()
    if (activeCareer?.slot === slot) set({ activeCareer: null })
    await get().loadCareers()
  },

  refreshActive: async () => {
    const { activeCareer } = get()
    if (!activeCareer) return
    const fresh = await window.skylife.career.get(activeCareer.slot) as Career | null
    set({ activeCareer: fresh })
  },

  loadLastEntry: async (careerId) => {
    try {
      const entries = await window.skylife.logbook.list(careerId, 1, 0) as LogbookEntry[]
      set({ lastEntry: entries[0] ?? null })
    } catch (err) {
      console.error('Failed to load last entry:', err)
    }
  },
}))
