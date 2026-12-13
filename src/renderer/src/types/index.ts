export interface Career {
  id: number
  slot: number
  pilot_name: string
  company_id: string
  company_name: string
  rank: string
  current_aircraft_type: string
  current_tail: string | null
  current_base: string | null
  home_base?: string | null
  total_flight_hours: number
  total_block_hours: number
  total_legs: number
  simbrief_pilot_id: string | null
  created_at: string
  last_flown_at: string | null
  is_active: number
}

export interface Airport {
  ident: string
  name: string
  municipality: string | null
  iso_country: string
  latitude_deg: number
  longitude_deg: number
  elevation_ft: number | null
  type: string
}

export interface CompanyConfig {
  id: string
  name: string
  callsign?: string
  homeMarket?: string[]
  hubs?: Record<string, number>
  domiciles: string[]
  fleet: FleetConfig[]
  maintenanceBases: MaintenanceBase[]
  logoPath?: string
  accentColor?: string
  preferredFbos?: Record<string, string>
  ownedFbos?: { icao: string; name: string }[]
  clientTypes?: MissionType[]
}

export interface FleetConfig {
  type: string
  icao: string
  category: AircraftCategory
  serviceArea?: 'regional' | 'global'
  maxPax: number
  maxRangeNm: number
  minRunwayFt: number
  maxZFW_lbs: number
  maxPayload_lbs: number
  tails: string[]
}

export interface MaintenanceBase {
  icao: string
  intervalHours: number
}

export type AircraftCategory =
  | 'turboprop'
  | 'light_jet'
  | 'midsize'
  | 'super_midsize'
  | 'large'
  | 'long_range'
  | 'ultra_long_range'
  | 'airliner'

export type MissionType =
  | 'vip_charter'
  | 'charter_request'
  | 'jet_card'
  | 'fractional_owner'
  | 'medevac'
  | 'cargo'
  | 'ferry'

export type MissionStatus = 'pending' | 'accepted' | 'in_progress' | 'completed' | 'cancelled'

export interface Mission {
  id: number
  career_id: number
  mission_type: MissionType
  status: MissionStatus
  client_name: string | null
  pax_count: number
  departure_icao: string
  arrival_icao: string
  fuel_stop_icao: string | null
  aircraft_type: string
  tail_number: string
  estimated_block_time_min: number | null
  estimated_dist_nm: number | null
  requires_customs_stop: number
  customs_stop_icao: string | null
  is_empty_leg: number
  revenue_mission_id: number | null
  generated_at: string
  accepted_at: string | null
  dep_window_start?: string | null
  dep_window_min?: number | null
  dep_lead_min?: number | null
}

export type FlightStageDetail =
  | 'parked' | 'taxi_out' | 'takeoff' | 'climb' | 'cruise'
  | 'descent' | 'approach' | 'landing' | 'taxi_in' | 'arrived'

export interface FlightState {
  simType: 'msfs' | 'xplane' | null
  connected: boolean
  lat: number; lon: number; altFt: number
  headingTrue: number
  groundspeedKt: number; iasKt: number; vsFpm: number
  onGround: boolean; enginesRunning: boolean; parkingBrake: boolean
  gForce: number
  stage: FlightStageDetail
  outTime: string | null; offTime: string | null; onTime: string | null; inTime: string | null
  trackPoints: [number, number][]
  flightTimeMin: number
  blockTimeMin: number
  landingVsFpm: number | null
  landingGForce: number | null
  simRate?: number
  isPaused?: boolean
  simGuardWarning?: string | null
}

export interface LogbookEntry {
  id: number
  career_id: number
  mission_id: number | null
  aircraft_type: string
  tail_number: string
  departure_icao: string
  arrival_icao: string
  out_time: string | null
  off_time: string | null
  on_time: string | null
  in_time: string | null
  block_time_min: number | null
  flight_time_min: number | null
  is_empty_leg: number
  pax_count: number
  client_name: string | null
  flight_track?: string | null
  mission_type: string | null
  simbrief_ofp_id: string | null
  dispatch_signed: number
  dispatch_signed_at: string | null
  notes: string | null
  landing_vs_fpm: number | null
  landing_g_force: number | null
  client_rating: number | null
  punctuality_score: number | null
  sim_guard_warning: string | null
  dep_fbo: string | null
  arr_fbo: string | null
  created_at: string
  pax_manifest?: string | null
  planned_block_min?: number | null
  planned_dist_nm?: number | null
}

export interface LogbookRoute {
  id: number
  departure_icao: string
  arrival_icao: string
  client_name: string | null
  aircraft_type: string
  created_at: string
  track: [number, number][]
}

export interface LogbookProfileStats {
  totalLegs: number
  gradeSmooth: number
  gradeFirm: number
  gradeHard: number
  visitedAirports: string[]
  firstDeparture: string | null
  routes: LogbookRoute[]
}

export interface Client {
  id: number
  career_id: number
  first_name: string
  last_name: string
  client_type: string
  preferred_airports: string | null
  total_flights: number
  first_flown: string | null
  last_flown: string | null
  satisfaction_score?: number
  archetype?: string
  referred_by_id?: number | null
  total_block_hours?: number
}

export interface FleetTail {
  id: number
  career_id: number
  tail_number: string
  aircraft_type: string
  current_base: string
  current_lat: number | null
  current_lon: number | null
  status: 'available' | 'in_flight' | 'maintenance' | 'aog'
  next_maintenance_at: string | null
  last_maintenance_at: string | null
  maintenance_base: string | null
  total_hours: number
  hours_since_maint: number
  aog_reason: string | null
  aog_until: string | null
}

export interface EditableFbos {
  icao: string
  fbos: string[]
  source: 'user' | 'none'
}

export interface TripRequest {
  aircraftType?: string
  clientStyle?: 'single' | 'one' | 'mixed' | 'busy'
  roundTrips?: boolean
  lockedLegs?: number[]
  start?: string
  end?: string | null
  stops?: string[]
  legs?: number
  days?: number
  sceneryOnly?: boolean
}

export interface TripLeg {
  departure_icao: string
  arrival_icao: string
  estimated_dist_nm: number
  estimated_block_time_min: number
  is_empty_leg: number
  requires_customs_stop: number
  client_name: string
  pax_count: number
  notes: string | null
}

export interface TripPlan {
  legs: TripLeg[]
  meta: { day: number; leg: number; kind: 'position' | 'pickup' | 'trip'; fuel: boolean }[]
  returning: string[]
  legCount: number
  longestLegNm: number
  nonstopFactor: number
  aircraftType: string
  airports: Record<string, { name: string; lat: number; lon: number }>
  days: number
  warnings: string[]
  totalNm: number
  totalBlockMin: number
}
