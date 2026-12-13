import type { FlightState, LogbookProfileStats, EditableFbos, TripRequest, TripPlan } from './types'

declare global {
  interface Window {
    skylife: {
      window: {
        minimize: () => void
        maximize: () => void
        close: () => void
      }
      company: {
        list: () => Promise<unknown[]>
      }
      career: {
        list: () => Promise<unknown[]>
        create: (data: unknown) => Promise<{ success: boolean; error?: string }>
        delete: (slot: number) => Promise<{ success: boolean }>
        get: (slot: number) => Promise<unknown>
      }
      settings: {
        get: (key: string, careerId?: number) => Promise<string | null>
        set: (key: string, value: string, careerId?: number) => Promise<{ success: boolean }>
      }
      trip: {
        plan: (careerId: number, req: TripRequest) => Promise<{ success: boolean; error?: string; plan?: TripPlan }>
        accept: (careerId: number) => Promise<{ success: boolean; error?: string }>
      }
      scenery: {
        get: () => Promise<{ customPath: string; resolvedPath: string; scannedAt: string | null; unmapped: string[]; ignored: string[]; entries: { icao: string; name: string; source: 'scan' | 'manual'; pack?: string; hidden?: boolean }[] }>
        scan: () => Promise<{ success: boolean; error?: string; found?: number }>
        setPath: (path: string) => Promise<{ success: boolean }>
        pickPath: () => Promise<string | null>
        add: (icao: string) => Promise<{ success: boolean; error?: string }>
        mapPack: (pack: string, icao: string) => Promise<{ success: boolean; error?: string }>
        unmapPack: (pack: string) => Promise<{ success: boolean }>
        remove: (icao: string, restore?: boolean) => Promise<{ success: boolean }>
      }
      missions: {
        pending: (careerId: number) => Promise<unknown[]>
        active: (careerId: number) => Promise<unknown>
        queue: (careerId: number) => Promise<unknown[]>
        generate: (careerId: number) => Promise<{ success: boolean; count?: number; error?: string; note?: string | null }>
        accept: (missionId: number, careerId: number) => Promise<{ success: boolean; error?: string }>
        acceptPair: (emptyLegId: number, revenueLegId: number, careerId: number) => Promise<{ success: boolean; error?: string }>
        cancel: (missionId: number, careerId: number) => Promise<{ success: boolean; error?: string }>
        setTail: (missionId: number, tailNumber: string, careerId: number) => Promise<{ success: boolean; error?: string }>
        setCustomsStop: (missionId: number, customsIcao: string | null, careerId: number) => Promise<{ success: boolean; error?: string }>
        splitAtCustomsStop: (missionId: number, careerId: number) => Promise<{ success: boolean; error?: string }>
        nextLeg: (careerId: number, missionId: number, arrivalIcao: string, revenueMissionId: number | null) => Promise<unknown>
      }
      airportInfo: (ident: string) => Promise<unknown>
      airports: {
        search: (query: string) => Promise<unknown[]>
        byIdent: (ident: string) => Promise<unknown>
        runways: (ident: string) => Promise<unknown[]>
        isCustoms: (ident: string) => Promise<{ isCBP: boolean; isCBSA: boolean }>
        nearestCustoms: (arrIcao: string, arrCountry: string) => Promise<unknown[]>
      }
      sim: {
        getState: () => Promise<FlightState>
        disconnect: () => Promise<{ success: boolean }>
        resetFlight: () => Promise<{ success: boolean }>
        previewDebrief?: (careerId: number, missionId: number | null) => Promise<{ client_name: string | null; client_rating: number; punctuality_score: number }>
        completeFlight: (careerId: number, missionId: number | null) => Promise<{ success: boolean; rankUp: string | null }>
        onStateUpdate: (cb: (state: FlightState) => void) => () => void
      }
      weather: {
        metar: (icao: string) => Promise<unknown>
        taf: (icao: string) => Promise<unknown>
        sigmets: (depLat: number, depLon: number, arrLat: number, arrLon: number) => Promise<unknown[]>
        windsAloft: (icao: string, lat: number, lon: number) => Promise<unknown>
        nearestMetar: (icao: string, lat: number, lon: number) => Promise<unknown>
      }
      simbrief: {
        fetch: (pilotId: string) => Promise<unknown>
        openUrl: (params: Record<string, unknown>) => Promise<{ success: boolean }>
      }
      logbook: {
        list: (careerId: number, limit?: number, offset?: number) => Promise<unknown[]>
        updateNotes: (id: number, notes: string) => Promise<{ success: boolean }>
        personalBests: (careerId: number) => Promise<{ smoothestVs: number | null; longestFlightMin: number; totalLegs: number; avgRating: number | null }>
        track: (id: number) => Promise<string | null>
        profileStats: (careerId: number) => Promise<LogbookProfileStats>
      }
      flight: {
        setCareer: (id: number | null) => Promise<void>
        pendingSnapshot: () => Promise<{ pilot: string | null; stage: string; departedAt: string | null; savedAt: string; blockTimeMin: number } | null>
        resumeSnapshot: () => Promise<{ success: boolean }>
        discardSnapshot: () => Promise<{ success: boolean }>
      }
      fbo: {
        list: (icao: string) => Promise<unknown[]>
        getEditable: (icao: string) => Promise<EditableFbos>
        save: (icao: string, fbos: string[]) => Promise<EditableFbos>
        reset: (icao: string) => Promise<EditableFbos>
      }
      clients: {
        list: (careerId: number) => Promise<unknown[]>
        listAll: (careerId: number) => Promise<unknown[]>
        get: (careerId: number, clientName: string) => Promise<unknown>
        flights: (careerId: number, clientName: string) => Promise<unknown[]>
      }
      fleet: {
        list: (careerId: number) => Promise<unknown[]>
        getWithConfig: (careerId: number) => Promise<unknown>
        simulate: (careerId: number) => Promise<{ success: boolean }>
      }
      app: {
        version: () => Promise<string>
        userData: () => Promise<string>
        dataFolder: () => Promise<string>
        moveDataFolder: () => Promise<{ success: boolean; canceled: boolean; path: string | null }>
        airportDataInfo: () => Promise<{ applied: string | null; downloaded: string | null }>
        updateAirportData: () => Promise<{ success: boolean; installed?: boolean; error?: string }>
        onAirportDataProgress: (cb: (p: { step: number; total: number; text: string }) => void) => () => void
      }
      dev: Record<string, never> | {
        seedData: (careerId: number) => Promise<{ success: boolean; error?: string }>
      }
    }
  }
}

export {}
