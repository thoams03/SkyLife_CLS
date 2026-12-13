import { create } from 'zustand'
import type { FlightStageDetail } from '../types'

export type { FlightStageDetail as FlightStage }

export interface SimState {
  connected: boolean
  simType: 'msfs'|'xplane'|null
  lat: number; lon: number; altFt: number
  headingTrue: number; groundspeedKt: number; iasKt: number; vsFpm: number
  onGround: boolean; enginesRunning: boolean; parkingBrake: boolean
  stage: FlightStageDetail
  outTime: string|null; offTime: string|null; onTime: string|null; inTime: string|null
  trackPoints: [number,number][]; flightTimeMin: number; blockTimeMin: number
}

interface SimStore extends SimState {
  init: () => () => void
  _set: (s: Partial<SimState>) => void
}

const DEFAULT: SimState = {
  connected: false, simType: null,
  lat: 0, lon: 0, altFt: 0, headingTrue: 0, groundspeedKt: 0, iasKt: 0, vsFpm: 0,
  onGround: true, enginesRunning: false, parkingBrake: true,
  stage: 'parked',
  outTime: null, offTime: null, onTime: null, inTime: null,
  trackPoints: [], flightTimeMin: 0, blockTimeMin: 0
}

export const useSimStore = create<SimStore>((set) => ({
  ...DEFAULT,
  _set: (s) => set(s),
  init: () => {
    window.skylife.sim.getState().then((s: unknown) => {
      const state = s as Record<string, unknown>
      if (state) set({
        connected: state.connected as boolean,
        simType: state.simType as 'msfs'|'xplane'|null,
        lat: Number(state.lat ?? 0), lon: Number(state.lon ?? 0),
        altFt: Number(state.altFt ?? 0),
        headingTrue: Number(state.headingTrue ?? 0),
        groundspeedKt: Number(state.groundspeedKt ?? 0),
        iasKt: Number(state.iasKt ?? 0), vsFpm: Number(state.vsFpm ?? 0),
        onGround: Boolean(state.onGround ?? true),
        enginesRunning: Boolean(state.enginesRunning ?? false),
        parkingBrake: Boolean(state.parkingBrake ?? true),
        stage: (state.stage ?? 'parked') as FlightStageDetail,
        outTime: state.outTime as string|null,
        offTime: state.offTime as string|null,
        onTime: state.onTime as string|null,
        inTime: state.inTime as string|null,
        trackPoints: (state.trackPoints ?? []) as [number,number][],
        flightTimeMin: Number(state.flightTimeMin ?? 0),
        blockTimeMin: Number(state.blockTimeMin ?? 0),
      })
    })
    const unsub = window.skylife.sim.onStateUpdate((s: unknown) => {
      const state = s as Record<string, unknown>
      if (!state) return
      set({
        connected: state.connected as boolean,
        simType: state.simType as 'msfs'|'xplane'|null,
        lat: Number(state.lat ?? 0), lon: Number(state.lon ?? 0),
        altFt: Number(state.altFt ?? 0),
        headingTrue: Number(state.headingTrue ?? 0),
        groundspeedKt: Number(state.groundspeedKt ?? 0),
        iasKt: Number(state.iasKt ?? 0), vsFpm: Number(state.vsFpm ?? 0),
        onGround: Boolean(state.onGround ?? true),
        enginesRunning: Boolean(state.enginesRunning ?? false),
        parkingBrake: Boolean(state.parkingBrake ?? true),
        stage: (state.stage ?? 'parked') as FlightStageDetail,
        outTime: state.outTime as string|null,
        offTime: state.offTime as string|null,
        onTime: state.onTime as string|null,
        inTime: state.inTime as string|null,
        trackPoints: (state.trackPoints ?? []) as [number,number][],
        flightTimeMin: Number(state.flightTimeMin ?? 0),
        blockTimeMin: Number(state.blockTimeMin ?? 0),
      })
    })
    return () => { unsub() }
  }
}))