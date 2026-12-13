import { EventEmitter } from 'events'
import type { SimRawData } from './xplane'

export class SimConnectConnector extends EventEmitter {
  private connected = false
  private handle: unknown = null
  private retryTimer: ReturnType<typeof setInterval> | null = null
  private stopped = false
  private paused = false

  async startAutoScan() {
    this.stopped = false
    if (this.retryTimer) { clearInterval(this.retryTimer); this.retryTimer = null }
    await this.tryConnect()
    if (!this.connected && !this.stopped) {
      this.retryTimer = setInterval(async () => {
        if (!this.connected && !this.stopped) await this.tryConnect()
      }, 5000)
    }
  }

  private connecting = false

  private async tryConnect() {
    if (this.connecting || this.connected) return
    this.connecting = true
    try {
      require('regedit').setExternalVBSLocation(require('path').join(process.resourcesPath ?? '', 'app.asar.unpacked', 'node_modules', 'regedit', 'vbs'))
      const { open, Protocol, SimConnectDataType, SimConnectPeriod } = require('node-simconnect')

      let result: { recvOpen: unknown; handle: unknown } | null = null
      for (const proto of [Protocol.SunRise, Protocol.KittyHawk]) {
        const opening = open('SkyLife', proto) as Promise<{ recvOpen: { applicationName: string }; handle: { close: () => void } }>
        try {
          result = await Promise.race([
            opening,
            new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000))
          ])
          if (result) break
        } catch {
          opening.then(r => { try { r.handle.close() } catch { } }, () => {})
        }
      }
      if (!result) return

      const { recvOpen, handle } = result as { recvOpen: { applicationName: string }; handle: Record<string, (...a: unknown[]) => unknown> }
      this.handle = handle
      console.log('[SimConnect] Connected to:', recvOpen.applicationName)

      if (this.retryTimer) { clearInterval(this.retryTimer); this.retryTimer = null }

      const DEF_ID = 1, REQ_ID = 1
      const vars: [string, string, unknown][] = [
        ['PLANE LATITUDE','degrees',SimConnectDataType.FLOAT64],
        ['PLANE LONGITUDE','degrees',SimConnectDataType.FLOAT64],
        ['INDICATED ALTITUDE','feet',SimConnectDataType.FLOAT64],
        ['PLANE HEADING DEGREES TRUE','degrees',SimConnectDataType.FLOAT64],
        ['GPS GROUND SPEED','meters per second',SimConnectDataType.FLOAT64],
        ['AIRSPEED INDICATED','knots',SimConnectDataType.FLOAT64],
        ['VERTICAL SPEED','feet per minute',SimConnectDataType.FLOAT64],
        ['SIM ON GROUND','bool',SimConnectDataType.INT32],
        ['GENERAL ENG COMBUSTION:1','bool',SimConnectDataType.INT32],
        ['BRAKE PARKING POSITION','bool',SimConnectDataType.INT32],
        ['G FORCE','gforce',SimConnectDataType.FLOAT64],
        ['SIMULATION RATE','number',SimConnectDataType.FLOAT64],
        ['PLANE ALT ABOVE GROUND','feet',SimConnectDataType.FLOAT64]
      ]
      for (const [name, unit, type] of vars) {
        handle.addToDataDefinition(DEF_ID, name, unit, type)
      }
      handle.requestDataOnSimObject(REQ_ID, DEF_ID, 0, SimConnectPeriod.SIM_FRAME)

      const PAUSE_EVENT_ID = 1
      this.paused = false
      handle.subscribeToSystemEvent(PAUSE_EVENT_ID, 'Pause')
      handle.on('event', (e: { clientEventId: number; data: number }) => {
        if (e.clientEventId === PAUSE_EVENT_ID) this.paused = e.data !== 0
      })

      handle.on('simObjectData', (d: { data: { readFloat64:()=>number; readInt32:()=>number } }) => {
        const r = d.data
        const raw: SimRawData = {
          lat: r.readFloat64(), lon: r.readFloat64(), altFt: r.readFloat64(),
          headingTrue: r.readFloat64(),
          groundspeedKt: r.readFloat64() * 1.94384,
          iasKt: r.readFloat64(), vsFpm: r.readFloat64(),
          onGround: r.readInt32() === 1,
          enginesRunning: r.readInt32() === 1,
          parkingBrake: r.readInt32() === 1,
          gForce: r.readFloat64(),
          simRate: r.readFloat64(),
          aglFt: r.readFloat64(),
          isPaused: this.paused
        }
        this.emit('data', raw)
      })

      handle.on('close', () => {
        console.log('[SimConnect] Disconnected')
        this.connected = false
        this.emit('disconnected')
        if (!this.stopped) {
          if (this.retryTimer) { clearInterval(this.retryTimer); this.retryTimer = null }
          this.retryTimer = setInterval(async () => {
            if (!this.connected && !this.stopped) await this.tryConnect()
          }, 5000)
        }
      })

      handle.on('error', (e: Error) => {
        console.error('[SimConnect] Handle error:', e?.message)
      })

      this.connected = true
      this.emit('connected', 'msfs')
    } catch (e) {
    } finally {
      this.connecting = false
    }
  }

  stop() {
    this.stopped = true
    if (this.retryTimer) { clearInterval(this.retryTimer); this.retryTimer = null }
    try { if (this.handle) (this.handle as { close:()=>void }).close() } catch {}
    this.handle = null
    this.connected = false
  }

  isConnected() { return this.connected }
}