import { createSocket, Socket } from 'dgram'
import { EventEmitter } from 'events'

export interface SimRawData {
  lat: number; lon: number; altFt: number; headingTrue: number
  groundspeedKt: number; iasKt: number; vsFpm: number
  onGround: boolean; enginesRunning: boolean; parkingBrake: boolean
  gForce: number
  aglFt?: number
  simRate?: number
  isPaused?: boolean
}

const XPLANE_PORT = 49000
const LISTEN_PORT = 49001

const DATAREFS = [
  { idx: 0, path: 'sim/flightmodel/position/latitude' },
  { idx: 1, path: 'sim/flightmodel/position/longitude' },
  { idx: 2, path: 'sim/cockpit2/gauges/indicators/altitude_ft_pilot' },
  { idx: 3, path: 'sim/flightmodel/position/psi' },
  { idx: 4, path: 'sim/flightmodel/position/groundspeed' },
  { idx: 5, path: 'sim/flightmodel/position/indicated_airspeed' },
  { idx: 6, path: 'sim/flightmodel/position/vh_ind_fpm' },
  { idx: 7, path: 'sim/flightmodel/failures/onground_any' },
  { idx: 8, path: 'sim/flightmodel/engine/ENGN_running[0]' },
  { idx: 9, path: 'sim/cockpit2/controls/parking_brake_ratio' },
  { idx: 10, path: 'sim/flightmodel/forces/g_nrml' },
  { idx: 11, path: 'sim/time/paused' },
  { idx: 12, path: 'sim/time/sim_speed' },
  { idx: 13, path: 'sim/time/ground_speed' }
  ,{ idx: 14, path: 'sim/flightmodel/position/y_agl' }
]

function buildRREF(freq: number, index: number, dataref: string): Buffer {
  const buf = Buffer.alloc(413)
  buf.write('RREF\0', 0, 'ascii')
  buf.writeInt32LE(freq, 5)
  buf.writeInt32LE(index, 9)
  buf.write(dataref + '\0', 13, 'ascii')
  return buf
}

export class XPlaneConnector extends EventEmitter {
  private socket: Socket | null = null
  private values = new Float32Array(DATAREFS.length)
  private connected = false
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null
  private retryTimer: ReturnType<typeof setInterval> | null = null
  private lastPacket = 0
  private stopped = false
  private xplaneHost = '127.0.0.1'

  constructor(host = '127.0.0.1') {
    super()
    this.xplaneHost = host
  }

  startAutoScan() {
    this.stopped = false
    if (this.retryTimer) clearInterval(this.retryTimer)
    this.tryStart()
    this.retryTimer = setInterval(() => {
      if (this.connected || this.stopped) return
      if (!this.socket) {
        this.tryStart()
      } else {
        this.subscribe()
      }
    }, 5000)
  }

  private tryStart() {
    if (this.socket) return
    this.socket = createSocket('udp4')

    this.socket.on('message', (msg) => {
      this.lastPacket = Date.now()
      if (!this.connected) {
        this.connected = true
        this.emit('connected', 'xplane')
      }
      this.parseRREF(msg)
    })

    this.socket.on('error', (err: Error) => {
      console.warn('[XPlane] Socket error:', err.message)
      this.closeSocket()
    })

    this.socket.bind(LISTEN_PORT, '127.0.0.1', () => {
      this.subscribe()
    })

    this.heartbeatTimer = setInterval(() => {
      if (this.connected && Date.now() - this.lastPacket > 5000) {
        this.closeSocket()
        if (this.connected) { this.connected = false; this.emit('disconnected') }
      }
    }, 2000)
  }

  private closeSocket() {
    if (this.heartbeatTimer) { clearInterval(this.heartbeatTimer); this.heartbeatTimer = null }
    if (this.socket) {
      for (const dr of DATAREFS) {
        try { this.socket.send(buildRREF(0, dr.idx, dr.path), XPLANE_PORT, this.xplaneHost) } catch {}
      }
      try { this.socket.close() } catch {}
      this.socket = null
    }
  }

  private subscribe() {
    if (!this.socket) return
    for (const dr of DATAREFS) {
      const msg = buildRREF(10, dr.idx, dr.path)
      this.socket.send(msg, XPLANE_PORT, this.xplaneHost)
    }
  }

  private parseRREF(msg: Buffer) {
    const header = msg.toString('ascii', 0, 4)
    if (header !== 'RREF') return
    let offset = 5
    while (offset + 8 <= msg.length) {
      const idx = msg.readInt32LE(offset)
      const val = msg.readFloatLE(offset + 4)
      if (idx >= 0 && idx < this.values.length) this.values[idx] = val
      offset += 8
    }
    this.emit('data', this.buildState())
  }

  private buildState(): SimRawData {
    return {
      lat: this.values[0],
      lon: this.values[1],
      altFt: this.values[2],
      headingTrue: this.values[3],
      groundspeedKt: this.values[4] * 1.94384,
      iasKt: this.values[5],
      vsFpm: this.values[6],
      onGround: this.values[7] > 0.5,
      enginesRunning: this.values[8] > 0.5,
      parkingBrake: this.values[9] > 0.5,
      gForce: this.values[10],
      aglFt: this.values[14] * 3.28084,
      isPaused: this.values[11] > 0.5,
      simRate: Math.max(1, this.values[12] || 1) * Math.max(1, this.values[13] || 1)
    }
  }

  disconnect() {
    this.stopped = true
    if (this.retryTimer) { clearInterval(this.retryTimer); this.retryTimer = null }
    this.closeSocket()
    if (this.connected) { this.connected = false; this.emit('disconnected') }
  }
}