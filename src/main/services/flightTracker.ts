import { EventEmitter } from 'events'
import type { SimRawData } from '../connectors/xplane'

export type FlightStage = 'parked'|'taxi_out'|'takeoff'|'climb'|'cruise'|'descent'|'approach'|'landing'|'taxi_in'|'arrived'

export type TrackPoint = [number,number,number,number]

export interface FlightState {
  simType: 'msfs'|'xplane'|null
  connected: boolean
  lat: number; lon: number; altFt: number
  headingTrue: number
  groundspeedKt: number; iasKt: number; vsFpm: number
  onGround: boolean; enginesRunning: boolean; parkingBrake: boolean
  gForce: number
  stage: FlightStage
  outTime: string|null; offTime: string|null; onTime: string|null; inTime: string|null
  trackPoints: TrackPoint[]
  trackRev: number
  flightTimeMin: number
  blockTimeMin: number
  landingVsFpm: number | null
  landingGForce: number | null
  simRate: number
  isPaused: boolean
  simGuardWarning: string | null
}

export interface FlightSnapshot {
  v: 1
  savedAt: string
  state: Pick<FlightState, 'stage' | 'outTime' | 'offTime' | 'onTime' | 'inTime' | 'trackPoints' | 'landingVsFpm' | 'landingGForce' | 'simGuardWarning'>
  blockMs: number
  flightMs: number
  peakCruiseAltFt: number
  trackIntervalScale: number
}

export type FlightStateBroadcast =Omit<FlightState, 'trackPoints'> & {
  trackLen: number
  trackTail: TrackPoint[]
}

function nowIso() { return new Date().toISOString() }

const MAX_SAMPLE_GAP_MS = 2000
const CONNECTION_WARMUP_MS = 2000
const AIRBORNE_CONFIRM_MS = 500
const TAXI_OUT_CONFIRM_MS = 1500
const CRUISE_DESCENT_CONFIRM_MS = 2000
const LEVEL_OFF_MS = 60_000
const RESUME_CLIMB_MS = 15_000
const GENTLE_DESCENT_MS = 30_000
const AIRBORNE_AFTER_TOUCHDOWN_MS = 10_000
const TOUCHDOWN_CAPTURE_MS = 500
const TOUCHDOWN_BUFFER_MS = 3000
const MAX_TRACK_POINTS = 4320
const TRACK_TAIL_POINTS = 10

export class FlightTracker extends EventEmitter {
  private state: FlightState = {
    simType: null, connected: false, lat:0, lon:0, altFt:0,
    headingTrue:0, groundspeedKt:0, iasKt:0, vsFpm:0,
    onGround:true, enginesRunning:false, parkingBrake:true, gForce:1,
    stage: 'parked', outTime:null, offTime:null, onTime:null, inTime:null,
    trackPoints:[], trackRev: 0, flightTimeMin:0, blockTimeMin:0,
    landingVsFpm:null, landingGForce:null,
    simRate: 1.0, isPaused: false, simGuardWarning: null
  }
  private simClockMs = 0
  held = false
  private lastSampleAt: number|null = null
  private warmupRemainingMs = 0
  private blockMs = 0
  private flightMs = 0
  private offGroundSince: number|null = null
  private landingSince: number|null = null
  private peakCruiseAltFt = 0
  private aglFt = 0
  private wentAround = false
  private arrivedAtMs: number|null = null
  private lastTrackRecord = -Infinity
  private trackIntervalScale = 1
  private lastBroadcastAt = 0
  private readonly broadcastIntervalMs = 1000
  private touchdownBuffer: { t: number; vsFpm: number; gForce: number; onGround: boolean }[] = []
  private conditionSince = new Map<string, number>()

  private sustained(key: string, cond: boolean, ms: number): boolean {
    if (!cond) { this.conditionSince.delete(key); return false }
    const since = this.conditionSince.get(key) ?? this.simClockMs
    this.conditionSince.set(key, since)
    return this.simClockMs - since >= ms
  }

  private get airborne(): boolean {
    return this.offGroundSince !== null && this.simClockMs - this.offGroundSince >= AIRBORNE_CONFIRM_MS
  }

  setConnected(simType: 'msfs'|'xplane') {
    this.state.connected = true
    this.state.simType = simType
    this.warmupRemainingMs = CONNECTION_WARMUP_MS
    this.lastSampleAt = null
    this.broadcast()
  }

  setDisconnected() {
    this.state.connected = false
    this.lastSampleAt = null
    this.broadcast()
  }

  update(d: SimRawData) {
    if (this.held) return
    const prev = { ...this.state }
    const wallNow = Date.now()
    const dt = this.lastSampleAt === null ? 0 : Math.min(Math.max(wallNow - this.lastSampleAt, 0), MAX_SAMPLE_GAP_MS)
    this.lastSampleAt = wallNow
    const paused = !!d.isPaused
    const rate = d.simRate && d.simRate > 0 ? d.simRate : 1
    const simDt = paused ? 0 : dt * rate
    this.simClockMs += simDt
    this.aglFt = d.aglFt ?? d.altFt

    if (!d.onGround) { if (this.offGroundSince === null) this.offGroundSince = this.simClockMs }
    else this.offGroundSince = null

    if (rate > 1.05 && this.state.outTime && !this.state.inTime) {
      this.state.simGuardWarning = `Time Acceleration (${rate.toFixed(1)}x) Active`
    }

    Object.assign(this.state, {
      lat: d.lat, lon: d.lon, altFt: d.altFt,
      headingTrue: d.headingTrue, groundspeedKt: d.groundspeedKt,
      iasKt: d.iasKt, vsFpm: d.vsFpm,
      onGround: d.onGround, enginesRunning: d.enginesRunning, parkingBrake: d.parkingBrake,
      gForce: d.gForce,
      simRate: rate,
      isPaused: paused
    })

    if (!paused && ['climb', 'cruise', 'descent', 'approach', 'landing'].includes(this.state.stage)) {
      this.touchdownBuffer.push({ t: this.simClockMs, vsFpm: d.vsFpm, gForce: d.gForce, onGround: d.onGround })
      while (this.touchdownBuffer.length && this.simClockMs - this.touchdownBuffer[0].t > TOUCHDOWN_BUFFER_MS) {
        this.touchdownBuffer.shift()
      }
    }

    if (this.state.outTime && !this.state.inTime) this.blockMs += simDt
    if (this.state.offTime && !this.state.onTime) this.flightMs += simDt
    this.state.blockTimeMin = Math.round(this.blockMs / 60000)
    this.state.flightTimeMin = Math.round(this.flightMs / 60000)

    this.recordTrackPoint(d)

    if (this.warmupRemainingMs > 0) this.warmupRemainingMs -= dt
    else this.advanceStage(prev)

    const stageChanged = prev.stage !== this.state.stage
    if (stageChanged) this.conditionSince.clear()
    if (stageChanged || paused !== prev.isPaused || wallNow - this.lastBroadcastAt >= this.broadcastIntervalMs) {
      this.broadcast()
    }
  }

  private recordTrackPoint(d: SimRawData) {
    const taxiing = this.state.stage === 'taxi_out' || this.state.stage === 'taxi_in'
    if (this.state.stage === 'parked' || this.state.stage === 'arrived' || (d.onGround && !taxiing)) return
    const interval = (d.onGround ? 10000 : 5000) * this.trackIntervalScale
    if (this.simClockMs - this.lastTrackRecord < interval) return
    const pts = this.state.trackPoints
    if (pts.length >= MAX_TRACK_POINTS) {
      this.state.trackPoints = pts.filter((_, i) => i % 2 === 0)
      this.state.trackRev++
      this.trackIntervalScale *= 2
    }
    this.state.trackPoints.push([d.lat, d.lon, d.altFt, d.groundspeedKt])
    this.lastTrackRecord = this.simClockMs
  }

  private advanceStage(prev: FlightState) {
    const s = this.state

    if (this.wentAround && (s.stage === 'climb' || s.stage === 'cruise') && !s.onGround &&
        this.sustained('backToApproach', s.vsFpm <= -300 && this.aglFt < 3000, 10_000)) {
      s.stage = 'approach'
      return
    }

    switch (s.stage) {
      case 'parked': {
        if (this.airborne && s.groundspeedKt > 40) {
          s.stage = 'climb'
          if (!s.outTime) s.outTime = nowIso()
          if (!s.offTime) s.offTime = nowIso()
          break
        }
        if (this.sustained('taxiOut', s.groundspeedKt > 1.2, TAXI_OUT_CONFIRM_MS)) {
          s.stage = 'taxi_out'
          if (!s.outTime) s.outTime = nowIso()
        }
        break
      }
      case 'taxi_out':
        if ((this.airborne && s.groundspeedKt > 40) || s.groundspeedKt > 55) {
          s.stage = 'takeoff'; if (!s.offTime) s.offTime = nowIso()
        }
        break
      case 'takeoff':
        if (this.airborne && s.vsFpm > 150) {
          s.stage = 'climb'
        } else if (this.sustained('airborneNoClimb', this.airborne, AIRBORNE_AFTER_TOUCHDOWN_MS)) {
          s.stage = 'climb'
        } else if (s.onGround && s.groundspeedKt < 30) {
          s.stage = 'taxi_out'
          s.offTime = null
          this.flightMs = 0
        }
        break
      case 'climb':
        if (s.onGround) { this.touchdown(prev); break }
        if (this.sustained('levelOff', Math.abs(s.vsFpm) < 300, LEVEL_OFF_MS)) {
          s.stage = 'cruise'
          this.peakCruiseAltFt = s.altFt
        } else if (this.sustained('climbToDescent', s.vsFpm <= -800, RESUME_CLIMB_MS)) {
          s.stage = 'descent'
        }
        break
      case 'cruise':
        if (s.onGround) { this.touchdown(prev); break }
        if (this.sustained('resumeClimb', s.vsFpm > 500, RESUME_CLIMB_MS)) {
          s.stage = 'climb'
          break
        }
        if (s.altFt > this.peakCruiseAltFt) this.peakCruiseAltFt = s.altFt
        if (this.sustained('cruiseDescent',
          this.airborne && s.vsFpm <= -800 && this.peakCruiseAltFt - s.altFt > 350, CRUISE_DESCENT_CONFIRM_MS)) {
          s.stage = 'descent'
          break
        }
        if (this.sustained('gentleDescent',
          s.vsFpm <= -300 && this.peakCruiseAltFt - s.altFt > 1000, GENTLE_DESCENT_MS)) {
          s.stage = 'descent'
        }
        break
      case 'descent':
        if (s.onGround) { this.touchdown(prev); break }
        if (this.aglFt < 3000) s.stage = 'approach'
        break
      case 'approach':
        if (s.onGround) this.touchdown(prev)
        else if (this.sustained('goAround', s.vsFpm > 500, RESUME_CLIMB_MS)) {
          s.stage = 'climb'
          this.wentAround = true
        }
        break
      case 'landing':
        if (s.onGround) {
          if (this.landingSince !== null && this.simClockMs - this.landingSince < TOUCHDOWN_CAPTURE_MS) {
            this.captureTouchdownMetrics(prev)
          }
          if (s.groundspeedKt < 30) s.stage = 'taxi_in'
        }
        if (this.sustained('airborneAfterTouchdown', this.airborne, AIRBORNE_AFTER_TOUCHDOWN_MS)) {
          s.stage = 'climb'
          this.wentAround = true
          s.onTime = null
          s.landingVsFpm = null; s.landingGForce = null
          this.landingSince = null
          this.touchdownBuffer = []
        }
        break
      case 'taxi_in':
        const stopped = s.onGround && s.groundspeedKt < 2
        if (this.sustained('stoppedLong', stopped, 30_000) || (stopped && (!s.enginesRunning || s.parkingBrake))) {
          s.stage = 'arrived'
          if (!s.inTime) s.inTime = nowIso()
          this.arrivedAtMs = this.simClockMs
        }
        break
      case 'arrived':
        if (this.sustained('movedOn', s.onGround && s.enginesRunning && s.groundspeedKt > 3, TAXI_OUT_CONFIRM_MS)) {
          s.stage = 'taxi_in'
          s.inTime = null
          if (this.arrivedAtMs !== null) this.blockMs += this.simClockMs - this.arrivedAtMs
        }
        break
    }
  }

  private touchdown(prev: FlightState) {
    const s = this.state
    s.stage = 'landing'
    if (!s.onTime) s.onTime = nowIso()
    this.landingSince = this.simClockMs
    this.captureTouchdownMetrics(prev)
  }

  private captureTouchdownMetrics(prev: FlightState) {
    const s = this.state
    const buf = this.touchdownBuffer
    if (buf.length > 0) {
      const contactIdx = buf.findIndex(b => b.onGround)
      if (contactIdx > 0) {
        s.landingVsFpm = Math.round(buf[contactIdx - 1].vsFpm)

        const contactT = buf[contactIdx].t
        const impactWindow = buf.filter(b => b.t >= contactT - 200 && b.t <= contactT + 500)
        const peakG = Math.max(...impactWindow.map(b => b.gForce), s.gForce)
        s.landingGForce = Math.round(peakG * 10) / 10
      } else {
        const lastT = buf[buf.length - 1].t
        const recent = buf.filter(b => lastT - b.t <= 500)
        s.landingVsFpm = Math.round(recent[0].vsFpm)
        s.landingGForce = Math.round(Math.max(...recent.map(b => b.gForce)) * 10) / 10
      }
    } else {
      s.landingVsFpm = Math.round(prev.vsFpm)
      s.landingGForce = Math.round(s.gForce * 10) / 10
    }
  }

  resetFlight() {
    this.state.stage = 'parked'
    this.state.outTime = null; this.state.offTime = null
    this.state.onTime = null; this.state.inTime = null
    this.state.trackPoints = []
    this.state.trackRev++
    this.state.flightTimeMin = 0; this.state.blockTimeMin = 0
    this.state.landingVsFpm = null; this.state.landingGForce = null
    this.state.gForce = 1
    this.state.simRate = 1.0
    this.state.simGuardWarning = null
    this.blockMs = 0; this.flightMs = 0
    this.touchdownBuffer = []
    this.conditionSince.clear()
    this.landingSince = null
    this.offGroundSince = null
    this.peakCruiseAltFt = 0
    this.wentAround = false
    this.arrivedAtMs = null
    this.lastTrackRecord = -Infinity
    this.trackIntervalScale = 1
    this.warmupRemainingMs = 0
    this.lastBroadcastAt = 0
    this.broadcast()
  }

  getState(): FlightState { return { ...this.state, trackPoints: [...this.state.trackPoints] } }

  exportSnapshot(): FlightSnapshot | null {
    const s = this.state
    if (!s.outTime) return null
    const { stage, outTime, offTime, onTime, inTime, trackPoints, landingVsFpm, landingGForce, simGuardWarning } = s
    return {
      v: 1, savedAt: nowIso(),
      state: { stage, outTime, offTime, onTime, inTime, trackPoints, landingVsFpm, landingGForce, simGuardWarning },
      blockMs: this.blockMs, flightMs: this.flightMs,
      peakCruiseAltFt: this.peakCruiseAltFt, trackIntervalScale: this.trackIntervalScale
    }
  }

  restore(snap: FlightSnapshot) {
    Object.assign(this.state, snap.state)
    this.blockMs = snap.blockMs
    this.flightMs = snap.flightMs
    this.peakCruiseAltFt = snap.peakCruiseAltFt
    this.trackIntervalScale = snap.trackIntervalScale
    this.state.blockTimeMin = Math.round(this.blockMs / 60000)
    this.state.flightTimeMin = Math.round(this.flightMs / 60000)
    this.state.trackRev++
    this.broadcast()
  }

  private broadcast() {
    this.lastBroadcastAt = Date.now()
    const { trackPoints, ...rest } = this.state
    const payload: FlightStateBroadcast = {
      ...rest,
      trackLen: trackPoints.length,
      trackTail: trackPoints.slice(-TRACK_TAIL_POINTS)
    }
    this.emit('stateChange', payload)
  }
}

export const flightTracker = new FlightTracker()
