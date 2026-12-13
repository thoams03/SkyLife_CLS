import { create } from 'zustand'
import type { Mission } from '../types'

interface MissionStore {
  dispatchSigned: boolean
  checkDispatchSigned: (careerId: number) => Promise<void>
  pending: Mission[]
  active: Mission | null
  nextLeg: Mission | null
  queue: Mission[]
  isLoading: boolean
  isGenerating: boolean
  genNote: { careerId: number; text: string } | null
  loadMissions: (careerId: number) => Promise<void>
  generateMissions: (careerId: number) => Promise<void>
  acceptMission: (missionId: number, careerId: number) => Promise<void>
  acceptMissionPair: (emptyLegId: number, revenueLegId: number, careerId: number) => Promise<void>
  cancelMission: (missionId: number, careerId: number) => Promise<void>
}

export const useMissionStore = create<MissionStore>((set, get) => ({
  pending: [],
  active: null,
  nextLeg: null,
  queue: [],
  dispatchSigned: false,
  isLoading: false,
  isGenerating: false,
  genNote: null,

  checkDispatchSigned: async (careerId: number) => {
    const { active } = get()
    if (!active) { set({ dispatchSigned: false }); return }
    const val = await window.skylife.settings.get(`dispatch_signed_${active.id}`, careerId)
    set({ dispatchSigned: !!val })
  },

  loadMissions: async (careerId: number) => {
    set({ isLoading: true })
    try {
      const [pending, active, queue] = await Promise.all([
        window.skylife.missions.pending(careerId),
        window.skylife.missions.active(careerId),
        window.skylife.missions.queue(careerId)
      ])
      const activeMission = active as Mission | null
      let nextLeg: Mission | null = null
      if (activeMission) {
        nextLeg = await (window.skylife.missions as unknown as {
          nextLeg: (cId: number, mId: number, arr: string, rev: number | null) => Promise<Mission | null>
        }).nextLeg(careerId, activeMission.id, activeMission.arrival_icao, activeMission.revenue_mission_id) ?? null
      }
      set({ pending: pending as Mission[], active: activeMission, nextLeg, queue: queue as Mission[] })
    } finally {
      set({ isLoading: false })
    }
  },

  generateMissions: async (careerId: number) => {
    set({ isGenerating: true })
    try {
      const r = await window.skylife.missions.generate(careerId)
      const text = r.note ?? r.error
      set({ genNote: text ? { careerId, text } : null })
      await get().loadMissions(careerId)
    } finally {
      set({ isGenerating: false })
    }
  },

  acceptMission: async (missionId: number, careerId: number) => {
    await window.skylife.missions.accept(missionId, careerId)
    await get().loadMissions(careerId)
  },

  acceptMissionPair: async (emptyLegId: number, revenueLegId: number, careerId: number) => {
    await window.skylife.missions.acceptPair(emptyLegId, revenueLegId, careerId)
    await get().loadMissions(careerId)
  },

  cancelMission: async (missionId: number, careerId: number) => {
    await window.skylife.missions.cancel(missionId, careerId)
    await get().loadMissions(careerId)
  }
}))
