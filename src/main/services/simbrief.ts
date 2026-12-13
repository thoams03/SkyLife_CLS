import axios from 'axios'

export interface RouteWaypoint { ident: string; lat: number; lon: number; type: string }

export interface SimbriefOFP {
  ofpId: string | null
  origin: { icao: string; name: string }
  destination: { icao: string; name: string }
  alternate: { icao: string; name: string } | null
  route: string
  aircraft: { icao: string; reg: string }
  fuel: { block: number; ramp: number; trip: number; reserve: number; alternate: number; contingency: number; unit: string }
  weights: { pax: number; payload: number; zfw: number; tow: number; maxTow: number; unit: string }
  times: { enroute: number; blockTime: number; schedOut: number | null }
  cruiseAlt: string
  costIndex: number
  fetchedAt: string
  waypoints: RouteWaypoint[]
}

function num(v: unknown): number { return isNaN(Number(v)) ? 0 : Number(v) }
function str(v: unknown): string { return v == null ? '' : String(v) }

export async function fetchSimbriefOFP(pilotId: string): Promise<SimbriefOFP | null> {
  try {
    const url = `https://www.simbrief.com/api/xml.fetcher.php?userid=${encodeURIComponent(pilotId)}&json=1&client=SkyLife`
    const { data } = await axios.get<Record<string, unknown>>(url, { timeout: 10000 })
    const gd = data.general as Record<string, unknown>
    const orig = data.origin as Record<string, unknown>
    const dest = data.destination as Record<string, unknown>
    const alt = data.alternate as Record<string, unknown>
    const ac = data.aircraft as Record<string, unknown>
    const fuel = data.fuel as Record<string, unknown>
    const weights = data.weights as Record<string, unknown>
    const times = data.times as Record<string, unknown>

    const navlogData = data.navlog as Record<string, unknown>
    const fixes = (navlogData?.fix ?? []) as Record<string, unknown>[]
    const waypoints: RouteWaypoint[] = fixes
      .filter(f => f.pos_lat != null && f.pos_long != null)
      .map(f => ({
        ident: str(f.ident),
        lat: num(f.pos_lat),
        lon: num(f.pos_long),
        type: str(f.type)
      }))

    const rawAlt = num(gd?.initial_altitude)
    const cruiseAlt = rawAlt > 1000 ? String(Math.round(rawAlt / 100)) : str(gd?.initial_altitude)

    const params = data.params as Record<string, unknown> | undefined
    return {
      ofpId: params?.request_id != null ? str(params.request_id) : null,
      origin: { icao: str(orig?.icao_code), name: str(orig?.name) },
      destination: { icao: str(dest?.icao_code), name: str(dest?.name) },
      alternate: alt ? { icao: str(alt.icao_code), name: str(alt.name) } : null,
      route: str(gd?.route),
      aircraft: { icao: str(ac?.icao), reg: str(ac?.reg) },
      fuel: {
        block: num(fuel?.plan_block ?? fuel?.plan_ramp),
        ramp: num(fuel?.plan_ramp),
        trip: num(fuel?.enroute_burn),
        reserve: num(fuel?.reserve),
        alternate: num(fuel?.alternate ?? fuel?.plan_altn_burn ?? fuel?.altn_burn),
        contingency: num(fuel?.contingency),
        unit: str(fuel?.units || 'lbs')
      },
      weights: {
        pax: num(weights?.pax_count),
        payload: num(weights?.payload),
        zfw: num(weights?.est_zfw),
        tow: num(weights?.est_tow),
        maxTow: num(weights?.max_tow),
        unit: str(weights?.units || 'lbs')
      },
      times: {
        enroute: num(times?.est_time_enroute),
        blockTime: num(times?.sched_block),
        schedOut: times?.sched_out != null ? num(times.sched_out) : null,
      },
      cruiseAlt,
      costIndex: num(gd?.costindex),
      fetchedAt: new Date().toISOString(),
      waypoints
    }
  } catch (e) {
    console.error('[simbrief] fetch error:', e)
    return null
  }
}

export function buildSimbriefUrl(params: {
  dep: string; arr: string; alt?: string; route?: string; aircraft?: string; pax?: number
}): string {
  const base = 'https://www.simbrief.com/system/dispatch.php'
  const p = new URLSearchParams({
    orig: params.dep, dest: params.arr,
    ...(params.alt ? { altn: params.alt } : {}),
    ...(params.route ? { route: params.route } : {}),
    ...(params.aircraft ? { type: params.aircraft } : {}),
    ...(params.pax != null ? { pax: String(params.pax) } : {})
  })
  return `${base}?${p.toString()}`
}