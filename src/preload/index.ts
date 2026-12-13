import { contextBridge, ipcRenderer } from 'electron'

const invokeNow = ipcRenderer.invoke.bind(ipcRenderer)
const ready = invokeNow('app:ready')
ipcRenderer.invoke = (channel, ...args) => ready.then(() => invokeNow(channel, ...args))

type TrackPoint = number[]
type SimState = Record<string, unknown> & { trackPoints: TrackPoint[]; trackRev: number }
type SimBroadcast = Record<string, unknown> & { trackRev: number; trackLen: number; trackTail: TrackPoint[] }

let track: TrackPoint[] = []
let trackRev = -1

async function getFullSimState(): Promise<SimState> {
  const s = await ipcRenderer.invoke('sim:getState') as SimState
  track = s.trackPoints
  trackRev = s.trackRev
  return s
}

async function mergeBroadcast(b: SimBroadcast): Promise<SimState> {
  const { trackLen, trackTail, ...rest } = b
  const tailStart = trackLen - trackTail.length
  if (b.trackRev !== trackRev || trackLen < track.length || tailStart > track.length) {
    await getFullSimState()
  } else if (trackLen > track.length) {
    track = track.concat(trackTail.slice(track.length - tailStart))
  }
  return { ...rest, trackPoints: track }
}

const skylifeAPI = {
  window: {
    minimize: () => ipcRenderer.send('window:minimize'),
    maximize: () => ipcRenderer.send('window:maximize'),
    close: () => ipcRenderer.send('window:close')
  },
  company: {
    list: () => ipcRenderer.invoke('company:list')
  },
  career: {
    list: () => ipcRenderer.invoke('career:list'),
    create: (data: unknown) => ipcRenderer.invoke('career:create', data),
    delete: (slot: number) => ipcRenderer.invoke('career:delete', slot),
    get: (slot: number) => ipcRenderer.invoke('career:get', slot)
  },
  settings: {
    get: (key: string, careerId?: number) => ipcRenderer.invoke('settings:get', key, careerId),
    set: (key: string, value: string, careerId?: number) => ipcRenderer.invoke('settings:set', key, value, careerId)
  },
  trip: {
    plan: (careerId: number, req: unknown) => ipcRenderer.invoke('trip:plan', careerId, req),
    accept: (careerId: number) => ipcRenderer.invoke('trip:accept', careerId)
  },
  scenery: {
    get: () => ipcRenderer.invoke('scenery:get'),
    scan: () => ipcRenderer.invoke('scenery:scan'),
    setPath: (path: string) => ipcRenderer.invoke('scenery:setPath', path),
    pickPath: () => ipcRenderer.invoke('scenery:pickPath'),
    add: (icao: string) => ipcRenderer.invoke('scenery:add', icao),
    mapPack: (pack: string, icao: string) => ipcRenderer.invoke('scenery:mapPack', pack, icao),
    unmapPack: (pack: string) => ipcRenderer.invoke('scenery:unmapPack', pack),
    remove: (icao: string, restore?: boolean) => ipcRenderer.invoke('scenery:remove', icao, restore)
  },
  missions: {
    setCustomsStop: (missionId: number, customsIcao: string | null, careerId: number) => ipcRenderer.invoke('missions:setCustomsStop', missionId, customsIcao, careerId),
    splitAtCustomsStop: (missionId: number, careerId: number) => ipcRenderer.invoke('missions:splitAtCustomsStop', missionId, careerId),
    pending: (careerId: number) => ipcRenderer.invoke('missions:pending', careerId),
    active: (careerId: number) => ipcRenderer.invoke('missions:active', careerId),
    queue: (careerId: number) => ipcRenderer.invoke('missions:queue', careerId),
    generate: (careerId: number) => ipcRenderer.invoke('missions:generate', careerId),
    accept: (missionId: number, careerId: number) => ipcRenderer.invoke('missions:accept', missionId, careerId),
    acceptPair: (emptyLegId: number, revenueLegId: number, careerId: number) => ipcRenderer.invoke('missions:acceptPair', emptyLegId, revenueLegId, careerId),
    cancel: (missionId: number, careerId: number) => ipcRenderer.invoke('missions:cancel', missionId, careerId),
    setTail: (missionId: number, tailNumber: string, careerId: number) => ipcRenderer.invoke('missions:setTail', missionId, tailNumber, careerId),
    nextLeg: (careerId: number, missionId: number, arrivalIcao: string, revenueMissionId: number | null) =>
      ipcRenderer.invoke('missions:nextLeg', careerId, missionId, arrivalIcao, revenueMissionId)
  },
  airportInfo: (ident: string) => ipcRenderer.invoke('airports:info', ident),
  sim: {
    getState: () => getFullSimState(),
    disconnect: () => ipcRenderer.invoke('sim:disconnect'),
    resetFlight: () => ipcRenderer.invoke('sim:resetFlight'),
    previewDebrief: (careerId: number, missionId: number|null) => ipcRenderer.invoke('sim:previewDebrief', careerId, missionId),
    completeFlight: (careerId: number, missionId: number|null) => ipcRenderer.invoke('sim:completeFlightLogbook', careerId, missionId),
    onStateUpdate: (cb: (state: unknown) => void) => {
      const handler = (_: Electron.IpcRendererEvent, b: SimBroadcast) => { mergeBroadcast(b).then(cb) }
      ipcRenderer.on('sim:stateUpdate', handler)
      return () => ipcRenderer.removeListener('sim:stateUpdate', handler)
    }
  },
  weather: {
    metar: (icao: string) => ipcRenderer.invoke('weather:metar', icao),
    taf: (icao: string) => ipcRenderer.invoke('weather:taf', icao),
    sigmets: (depLat: number, depLon: number, arrLat: number, arrLon: number) =>
      ipcRenderer.invoke('weather:sigmets', depLat, depLon, arrLat, arrLon),
    windsAloft: (icao: string, lat: number, lon: number) => ipcRenderer.invoke('weather:windsAloft', icao, lat, lon),
    nearestMetar: (icao: string, lat: number, lon: number) => ipcRenderer.invoke('weather:nearestMetar', icao, lat, lon)
  },
  simbrief: {
    fetch: (pilotId: string) => ipcRenderer.invoke('simbrief:fetch', pilotId),
    openUrl: (params: Record<string, unknown>) => ipcRenderer.invoke('simbrief:openUrl', params)
  },  airports: {
    search: (query: string) => ipcRenderer.invoke('airports:search', query),
    byIdent: (ident: string) => ipcRenderer.invoke('airports:byIdent', ident),
    runways: (ident: string) => ipcRenderer.invoke('airports:runways', ident),
    isCustoms: (ident: string) => ipcRenderer.invoke('airports:isCustoms', ident),
    nearestCustoms: (arrIcao: string, arrCountry: string) => ipcRenderer.invoke('airports:nearestCustoms', arrIcao, arrCountry)
  },
  logbook: {
    list: (careerId: number, limit?: number, offset?: number) =>
      ipcRenderer.invoke('logbook:list', careerId, limit, offset),
    updateNotes: (id: number, notes: string) =>
      ipcRenderer.invoke('logbook:updateNotes', id, notes),
    personalBests: (careerId: number) =>
      ipcRenderer.invoke('logbook:personalBests', careerId),
    track: (id: number) =>
      ipcRenderer.invoke('logbook:track', id),
    profileStats: (careerId: number) =>
      ipcRenderer.invoke('logbook:profileStats', careerId)
  },
  fbo: {
    list: (icao: string) => ipcRenderer.invoke('fbo:list', icao),
    getEditable: (icao: string) => ipcRenderer.invoke('fbo:getEditable', icao),
    save: (icao: string, fbos: string[]) => ipcRenderer.invoke('fbo:save', icao, fbos),
    reset: (icao: string) => ipcRenderer.invoke('fbo:reset', icao)
  },
  clients: {
    listAll: (careerId: number) =>
      ipcRenderer.invoke('clients:listAll', careerId),
    get:     (careerId: number, clientName: string) =>
      ipcRenderer.invoke('clients:get', careerId, clientName),
    flights: (careerId: number, clientName: string) =>
      ipcRenderer.invoke('clients:flights', careerId, clientName)
  },
  fleet: {
    list: (careerId: number) => ipcRenderer.invoke('fleet:list', careerId),
    getWithConfig: (careerId: number) => ipcRenderer.invoke('fleet:getWithConfig', careerId),
    tailHistory: (careerId: number, tailNumber: string) => ipcRenderer.invoke('fleet:tailHistory', careerId, tailNumber),
    simulate: (careerId: number) => ipcRenderer.invoke('fleet:simulate', careerId),
    triggerMaintenance: (careerId: number, tailNumber: string) => ipcRenderer.invoke('fleet:triggerMaintenance', careerId, tailNumber),
    performInstantService: (careerId: number, tailNumber: string) => ipcRenderer.invoke('fleet:performInstantService', careerId, tailNumber),
    generateFerryMission: (careerId: number, tailNumber: string) => ipcRenderer.invoke('fleet:generateFerryMission', careerId, tailNumber),
  },
  flight: {
    setCareer: (id: number | null) => ipcRenderer.invoke('flight:setCareer', id),
    pendingSnapshot: () => ipcRenderer.invoke('flight:pendingSnapshot'),
    resumeSnapshot: () => ipcRenderer.invoke('flight:resumeSnapshot'),
    discardSnapshot: () => ipcRenderer.invoke('flight:discardSnapshot')
  },
  app: {
    version: () => ipcRenderer.invoke('app:version'),
    userData: () => ipcRenderer.invoke('app:userData'),
    dataFolder: () => ipcRenderer.invoke('app:dataFolder'),
    moveDataFolder: () => ipcRenderer.invoke('app:moveDataFolder'),
    airportDataInfo: () => ipcRenderer.invoke('reference:info'),
    updateAirportData: () => ipcRenderer.invoke('reference:update'),
    onAirportDataProgress: (cb: (p: { step: number; total: number; text: string }) => void) => {
      const listener = (_: unknown, p: { step: number; total: number; text: string }) => cb(p)
      ipcRenderer.on('reference:progress', listener)
      return () => { ipcRenderer.removeListener('reference:progress', listener) }
    },
  },
  dev: process.env.NODE_ENV === 'development' ? {
    seedData: (careerId: number) => ipcRenderer.invoke('dev:seedData', careerId)
  } : {} as Record<string, never>
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('skylife', skylifeAPI)
  } catch (error) {
    console.error(error)
  }
} else {
  (window as unknown as { skylife: typeof skylifeAPI }).skylife = skylifeAPI
}

