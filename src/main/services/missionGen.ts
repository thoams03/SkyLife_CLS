import type { SkyDB } from '../database/db'
import { randomClientName } from './nameDatabase'
import type { CompanyConfig, MissionType } from '../../renderer/src/types'
import { haversineNm } from '../utils/geo'
import { SCHENGEN_COUNTRIES } from '../utils/schengen'
import { CRUISE_SPEEDS } from './fleetSimulator'
import { pickTail } from './pickTail'
import { canFlyTrip, inServiceArea, nonstopLimitNm, type Place } from './routeRules'
export { NONSTOP_FACTOR, nonstopLimitNm } from './routeRules'
function midpoint(lat1: number, lon1: number, lat2: number, lon2: number) {
  return { lat:(lat1+lat2)/2, lon:(lon1+lon2)/2 }
}
export function estimateBlockMin(distNm: number, category: string): number {
  return Math.round((distNm/(CRUISE_SPEEDS[category]??440))*60+20)
}

const MISSION_WEIGHTS: {type:MissionType;weight:number}[] = [
  {type:'charter_request',weight:35},{type:'jet_card',weight:30},
  {type:'vip_charter',weight:20},{type:'fractional_owner',weight:15}
]
export function pickMissionType(offered?: MissionType[]): MissionType {
  const weights = MISSION_WEIGHTS.filter(w=>offered?.includes(w.type)??true)
  const total = weights.reduce((s,w)=>s+w.weight,0)
  let r = Math.random()*total
  for (const {type,weight} of weights) { r-=weight; if(r<=0) return type }
  return weights[0].type
}
export function pickPax(type: MissionType, maxPax: number): number {
  const ranges: Record<string,[number,number]> = {
    vip_charter:[1,Math.min(2,maxPax)], jet_card:[1,Math.min(4,maxPax)],
    charter_request:[2,maxPax], fractional_owner:[1,Math.min(3,maxPax)],
    medevac:[1,2], cargo:[0,0], ferry:[0,0]
  }
  const [lo,hi] = ranges[type]??[1,maxPax]
  return Math.floor(Math.random()*(hi-lo+1))+lo
}

export function pickClientName(db: SkyDB, careerId: number): string {
  if (Math.random() < 0.30) {
    const existing = db.all<{first_name:string;last_name:string}>(
      'SELECT first_name, last_name FROM clients WHERE career_id = ? ORDER BY last_flown DESC LIMIT 20', careerId
    )
    if (existing.length > 0) {
      const c = existing[Math.floor(Math.random()*existing.length)]
      return `${c.first_name} ${c.last_name}`
    }
  }
  const { first, last } = randomClientName()
  return `${first} ${last}`
}

export interface AirportRow {
  ident:string; name:string; municipality:string|null
  iso_country:string; continent:string; latitude_deg:number; longitude_deg:number; elevation_ft:number|null
}
const airportFilter = (scenery?: string[]) => scenery
  ? `a.ident IN (${scenery.map(()=>'?').join(',')})`
  : "a.type IN ('medium_airport','large_airport') AND a.icao_code IS NOT NULL"

export function findSuitableAirports(db: SkyDB, depLat: number, depLon: number,
  maxRangeNm: number, minRunwayFt: number, depIdent: string, allowFuelStop = false, scenery?: string[]): AirportRow[] {
  const maxSearchRange = nonstopLimitNm(maxRangeNm) * (allowFuelStop ? 2 : 1)
  const latSpread = Math.min(maxSearchRange / 55, 80)
  const lonSpread = Math.min(maxSearchRange / 35, 140)
  const rows = db.all<AirportRow>(`
    SELECT DISTINCT a.ident,a.name,a.municipality,a.iso_country,a.continent,a.latitude_deg,a.longitude_deg,a.elevation_ft
    FROM airports a
    WHERE ${airportFilter(scenery)}
      AND a.ident != ?
      AND a.ident NOT IN (SELECT ident FROM restricted_airports)
      AND a.latitude_deg BETWEEN ? AND ? AND a.longitude_deg BETWEEN ? AND ?
      AND EXISTS(SELECT 1 FROM runways r WHERE r.airport_ident=a.ident AND r.length_ft>=? AND r.closed=0)
    ORDER BY RANDOM()
    LIMIT 1200
  `, ...(scenery??[]), depIdent, depLat-latSpread, depLat+latSpread, depLon-lonSpread, depLon+lonSpread, minRunwayFt)
  return rows.filter(r=>r.latitude_deg!=null&&r.longitude_deg!=null&&
    haversineNm(depLat,depLon,r.latitude_deg,r.longitude_deg)<=maxSearchRange)
}
export function checkCustoms(db: SkyDB, depCountry: string, arrCountry: string, _depIdent: string, arrIdent: string) {
  if (depCountry === arrCountry) return { needsStop: false }
  if (SCHENGEN_COUNTRIES.has(depCountry) && SCHENGEN_COUNTRIES.has(arrCountry)) {
    return { needsStop: false }
  }

  if (arrCountry === 'US' || arrIdent.startsWith('K') || arrIdent.startsWith('PH') || arrIdent.startsWith('PA') || arrIdent.startsWith('TJ')) {
    const isCBP = !!db.get('SELECT 1 as x FROM cbp_airports WHERE airport_code = ?', arrIdent)
    return { needsStop: !isCBP }
  }

  if (arrCountry === 'CA' || arrIdent.startsWith('C')) {
    const isCBSA = !!db.get('SELECT 1 as x FROM cbsa_airports WHERE airport_code = ?', arrIdent)
    return { needsStop: !isCBSA }
  }

  if (SCHENGEN_COUNTRIES.has(arrCountry)) {
    const isEU = !!db.get('SELECT 1 as x FROM eu_customs_airports WHERE airport_code = ?', arrIdent)
    const isIntlAirport = !!db.get(
      "SELECT 1 FROM airports WHERE ident = ? AND (type = 'large_airport' OR type = 'medium_airport' OR iata_code IS NOT NULL)",
      arrIdent
    )
    return { needsStop: !(isEU || isIntlAirport) }
  }

  const isIntlHub = !!db.get(
    "SELECT 1 FROM airports WHERE ident = ? AND (type = 'large_airport' OR type = 'medium_airport' OR iata_code IS NOT NULL)",
    arrIdent
  )
  return { needsStop: !isIntlHub }
}
export function customsFlag(db: SkyDB, depIcao: string, arrIcao: string): number {
  const country = (i: string) => db.get<{ iso_country: string }>('SELECT iso_country FROM airports WHERE ident = ?', i)?.iso_country ?? ''
  return checkCustoms(db, country(depIcao), country(arrIcao), depIcao, arrIcao).needsStop ? 1 : 0
}
export function findFuelStop(db: SkyDB, depLat: number, depLon: number, arrLat: number, arrLon: number,
  maxRangeNm: number, minRunwayFt: number, depIdent: string, arrIdent: string,
  allowed: (a: Place) => boolean = () => true, scenery?: string[]): string|null {
  const mid=midpoint(depLat,depLon,arrLat,arrLon)
  const candidates=db.all<AirportRow>(`
    SELECT DISTINCT a.ident,a.iso_country,a.continent,a.latitude_deg,a.longitude_deg FROM airports a
    WHERE ${airportFilter(scenery)} AND a.ident NOT IN (SELECT ident FROM restricted_airports)
      AND a.ident NOT IN(?,?) AND a.latitude_deg BETWEEN ? AND ? AND a.longitude_deg BETWEEN ? AND ?
      AND EXISTS(SELECT 1 FROM runways r WHERE r.airport_ident=a.ident AND r.length_ft>=? AND r.closed=0)
    LIMIT 200
  `,...(scenery??[]),depIdent,arrIdent,mid.lat-10,mid.lat+10,mid.lon-15,mid.lon+15,minRunwayFt)
  const suitable=candidates.filter(c=>allowed(c)&&
    haversineNm(depLat,depLon,c.latitude_deg,c.longitude_deg)<=nonstopLimitNm(maxRangeNm)&&
    haversineNm(c.latitude_deg,c.longitude_deg,arrLat,arrLon)<=nonstopLimitNm(maxRangeNm))
  if(!suitable.length)return null
  return suitable[Math.floor(Math.random()*suitable.length)].ident
}

export interface GeneratedMission {
  career_id:number; mission_type:MissionType; status:'pending'
  client_name:string; pax_count:number
  departure_icao:string; arrival_icao:string; fuel_stop_icao:string|null
  aircraft_type:string; tail_number:string
  estimated_block_time_min:number; estimated_dist_nm:number
  requires_customs_stop:number; customs_stop_icao:string|null
  is_empty_leg:number; revenue_mission_id:number|null; notes:string|null
}
export interface MissionPair { emptyLeg:GeneratedMission|null; revenueLeg:GeneratedMission }

export interface OfferFilters { types?: string[]; scenery?: string[] }

export function loadOfferFilters(db: SkyDB, careerId: number, company: CompanyConfig, sceneryIcaos: () => string[]): OfferFilters {
  const read=(key:string,id:number)=>db.get<{value:string}>('SELECT value FROM settings WHERE key=? AND career_id=?',key,id)?.value
  let saved: unknown
  try { saved=JSON.parse(read('offerTypes',careerId)??'null') } catch { saved=null }
  const types=Array.isArray(saved)?company.fleet.map(f=>f.type).filter(t=>(saved as unknown[]).includes(t)):[]
  return {
    types: types.length&&types.length<company.fleet.length?types:undefined,
    scenery: read('offerSceneryOnly',0)==='true'?sceneryIcaos():undefined,
  }
}

export function offerShortfall(got: number, want: number, base: string, f: OfferFilters): string|null {
  if(got>=want||(!f.types&&!f.scenery)) return null
  if(f.scenery&&!f.scenery.length) return 'You have no scenery airports yet. Scan your Community folder in Settings, or turn off the scenery filter.'
  const found=got?`Only ${got} of ${want} offers fit your filters from ${base}.`:`No offers fit your filters from ${base}.`
  const fixes=[
    f.scenery&&'turn off the scenery filter or add scenery in Settings',
    f.types&&'select more aircraft types',
  ].filter(Boolean).join(', or ')
  return `${found} To see more, ${fixes}.`
}

export function generateMissions(
  db: SkyDB, careerId: number, company: CompanyConfig,
  currentAircraftType: string, currentBase: string, count=5, filters: OfferFilters={}
): MissionPair[] {
  const ready=company.fleet.map(f=>f.type).filter(t=>(filters.types?.includes(t)??true)&&db.get(
    "SELECT 1 FROM fleet WHERE career_id=? AND aircraft_type=? AND status='available'",careerId,t))
  const others=ready.filter(t=>t!==currentAircraftType).sort(()=>Math.random()-0.5)
  const order=ready.includes(currentAircraftType)?[currentAircraftType,...others]:others
  if(!order.length) return []
  const slots=new Map<string,number>()
  for(let i=0;i<count;i++) slots.set(order[i%order.length],(slots.get(order[i%order.length])??0)+1)
  const types=[...slots.keys()]
  const pairs=types.flatMap((t,i)=>generateForType(db,careerId,company,t,currentBase,slots.get(t)!,i<types.length-1,filters.scenery))
  for(const t of order.slice(types.length)) if(pairs.length<count)
    pairs.push(...generateForType(db,careerId,company,t,currentBase,count-pairs.length,true,filters.scenery))
  return pairs.sort(()=>Math.random()-0.5).slice(0,count)
}

function generateForType(
  db: SkyDB, careerId: number, company: CompanyConfig,
  currentAircraftType: string, currentBase: string, count: number, emptyOnLast: boolean, scenery?: string[]
): MissionPair[] {
  const fleet=company.fleet.find(f=>f.type===currentAircraftType)
  if(!fleet) return []
  const availTails=db.all<{tail_number:string}>(
    "SELECT tail_number FROM fleet WHERE career_id=? AND aircraft_type=? AND status='available'",
    careerId, currentAircraftType
  )
  if(!availTails.length) return []
  const depAirport=db.get<AirportRow>('SELECT * FROM airports WHERE ident=? OR icao_code=?',currentBase,currentBase)
  if(!depAirport?.latitude_deg||!depAirport?.longitude_deg) return []

  const pairs: MissionPair[]=[]
  const usedDests=new Set<string>()
  let attempts=0

  while(pairs.length<count&&attempts<count*10) {
    attempts++
    const wantEmptyLeg = (emptyOnLast||pairs.length<count-1) && Math.random()<0.35

    const tailReg=pickTail(db,careerId,currentAircraftType,depAirport.ident)!
    if(wantEmptyLeg) {
      const pickupCandidates=findSuitableAirports(
        db,depAirport.latitude_deg,depAirport.longitude_deg,
        fleet.maxRangeNm*0.45,fleet.minRunwayFt,depAirport.ident,false,scenery)
        .filter(p=>canFlyTrip(depAirport,p,fleet,company,false))
      if(!pickupCandidates.length) continue
      const pickup=pickupCandidates[Math.floor(Math.random()*pickupCandidates.length)]
      if(usedDests.has(pickup.ident)) continue

      const emptyDist=haversineNm(depAirport.latitude_deg,depAirport.longitude_deg,pickup.latitude_deg,pickup.longitude_deg)
      const remainingRange=fleet.maxRangeNm-emptyDist
      if(remainingRange<150) continue

      const revCandidates=findSuitableAirports(
        db,pickup.latitude_deg,pickup.longitude_deg,
        remainingRange,fleet.minRunwayFt,pickup.ident,false,scenery)
        .filter(a=>!usedDests.has(a.ident)&&a.ident!==depAirport.ident&&canFlyTrip(pickup,a,fleet,company,true))
      if(!revCandidates.length) continue
      const dest=revCandidates[Math.floor(Math.random()*revCandidates.length)]
      usedDests.add(pickup.ident); usedDests.add(dest.ident)

      const revDist=haversineNm(pickup.latitude_deg,pickup.longitude_deg,dest.latitude_deg,dest.longitude_deg)
      const type=pickMissionType(company.clientTypes)
      const clientName=pickClientName(db,careerId)
      const pax=pickPax(type,fleet.maxPax)
      const customs=checkCustoms(db,pickup.iso_country,dest.iso_country,pickup.ident,dest.ident)


      const revLeg: GeneratedMission={
        career_id:careerId, mission_type:type, status:'pending',
        client_name:clientName, pax_count:pax,
        departure_icao:pickup.ident, arrival_icao:dest.ident, fuel_stop_icao:null,
        aircraft_type:fleet.type, tail_number:tailReg,
        estimated_block_time_min:estimateBlockMin(revDist,fleet.category),
        estimated_dist_nm:Math.round(revDist),
        requires_customs_stop:customs.needsStop?1:0, customs_stop_icao:null,
        is_empty_leg:0, revenue_mission_id:null, notes:null
      }
      const emptyLeg: GeneratedMission={
        career_id:careerId, mission_type:'ferry', status:'pending',
        client_name:'', pax_count:0,
        departure_icao:depAirport.ident, arrival_icao:pickup.ident, fuel_stop_icao:null,
        aircraft_type:fleet.type, tail_number:tailReg,
        estimated_block_time_min:estimateBlockMin(emptyDist,fleet.category),
        estimated_dist_nm:Math.round(emptyDist),
        requires_customs_stop:customsFlag(db,depAirport.ident,pickup.ident), customs_stop_icao:null,
        is_empty_leg:1, revenue_mission_id:null,
        notes:`Repositioning to pick up ${clientName}`
      }
      pairs.push({emptyLeg,revenueLeg:revLeg})
    } else {
      const candidates=findSuitableAirports(
        db,depAirport.latitude_deg,depAirport.longitude_deg,
        fleet.maxRangeNm,fleet.minRunwayFt,depAirport.ident, true, scenery)
        .filter(a=>canFlyTrip(depAirport,a,fleet,company,true))
      if(!candidates.length) break
      const arr=candidates[Math.floor(Math.random()*candidates.length)]
      if(usedDests.has(arr.ident)) continue
      usedDests.add(arr.ident)
      const dist=haversineNm(depAirport.latitude_deg,depAirport.longitude_deg,arr.latitude_deg,arr.longitude_deg)
      let fuelStop: string|null=null
      if(dist>nonstopLimitNm(fleet.maxRangeNm)) {
        fuelStop=findFuelStop(db,depAirport.latitude_deg,depAirport.longitude_deg,
          arr.latitude_deg,arr.longitude_deg,fleet.maxRangeNm,fleet.minRunwayFt,depAirport.ident,arr.ident,
          a=>inServiceArea(a,fleet,company),scenery)
        if(!fuelStop) continue
      }
      const customs=checkCustoms(db,depAirport.iso_country,arr.iso_country,depAirport.ident,arr.ident)
      const type=pickMissionType(company.clientTypes)
      const clientName=pickClientName(db,careerId)
      const pax=pickPax(type,fleet.maxPax)
      const blockMin=fuelStop?estimateBlockMin(dist,fleet.category)+45:estimateBlockMin(dist,fleet.category)
      pairs.push({
        emptyLeg:null,
        revenueLeg:{
          career_id:careerId, mission_type:type, status:'pending',
          client_name:clientName, pax_count:pax,
          departure_icao:depAirport.ident, arrival_icao:arr.ident, fuel_stop_icao:fuelStop,
          aircraft_type:fleet.type, tail_number:tailReg,
          estimated_block_time_min:blockMin, estimated_dist_nm:Math.round(dist),
          requires_customs_stop:customs.needsStop?1:0, customs_stop_icao:null,
          is_empty_leg:0, revenue_mission_id:null, notes:null
        }
      })
    }
  }
  return pairs
}

export function saveMissions(db: SkyDB, pairs: MissionPair[]): void {
  db.transaction(()=>{
    for(const {emptyLeg,revenueLeg} of pairs) {
      db.run(`INSERT INTO missions
        (career_id,mission_type,status,client_name,pax_count,
         departure_icao,arrival_icao,fuel_stop_icao,
         aircraft_type,tail_number,estimated_block_time_min,estimated_dist_nm,
         requires_customs_stop,customs_stop_icao,is_empty_leg,revenue_mission_id,notes)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [revenueLeg.career_id,revenueLeg.mission_type,revenueLeg.status,
         revenueLeg.client_name,revenueLeg.pax_count,
         revenueLeg.departure_icao,revenueLeg.arrival_icao,revenueLeg.fuel_stop_icao,
         revenueLeg.aircraft_type,revenueLeg.tail_number,
         revenueLeg.estimated_block_time_min,revenueLeg.estimated_dist_nm,
         revenueLeg.requires_customs_stop,revenueLeg.customs_stop_icao,
         0,null,revenueLeg.notes])
      if(emptyLeg) {
        const revId=db.get<{id:number}>('SELECT last_insert_rowid() as id')?.id??null
        db.run(`INSERT INTO missions
          (career_id,mission_type,status,client_name,pax_count,
           departure_icao,arrival_icao,fuel_stop_icao,
           aircraft_type,tail_number,estimated_block_time_min,estimated_dist_nm,
           requires_customs_stop,customs_stop_icao,is_empty_leg,revenue_mission_id,notes)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [emptyLeg.career_id,emptyLeg.mission_type,emptyLeg.status,
           emptyLeg.client_name,emptyLeg.pax_count,
           emptyLeg.departure_icao,emptyLeg.arrival_icao,emptyLeg.fuel_stop_icao,
           emptyLeg.aircraft_type,emptyLeg.tail_number,
           emptyLeg.estimated_block_time_min,emptyLeg.estimated_dist_nm,
           emptyLeg.requires_customs_stop,null,1,revId,emptyLeg.notes])
      }
    }
  })()
  db.save()
}