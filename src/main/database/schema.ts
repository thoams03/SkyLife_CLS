export const SCHEMA = `
  CREATE TABLE IF NOT EXISTS careers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slot INTEGER NOT NULL UNIQUE CHECK(slot >= 1 AND slot <= 5),
    pilot_name TEXT NOT NULL,
    company_id TEXT NOT NULL,
    company_name TEXT NOT NULL,
    rank TEXT NOT NULL DEFAULT 'First Officer',
    current_aircraft_type TEXT NOT NULL,
    current_tail TEXT,
    current_base TEXT,
    home_base TEXT,
    total_flight_hours REAL NOT NULL DEFAULT 0,
    total_block_hours REAL NOT NULL DEFAULT 0,
    total_legs INTEGER NOT NULL DEFAULT 0,
    simbrief_pilot_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_flown_at TEXT,
    is_active INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS airports (
    id INTEGER PRIMARY KEY,
    ident TEXT NOT NULL UNIQUE,
    type TEXT NOT NULL,
    name TEXT NOT NULL,
    latitude_deg REAL,
    longitude_deg REAL,
    elevation_ft INTEGER,
    continent TEXT,
    iso_country TEXT,
    iso_region TEXT,
    municipality TEXT,
    scheduled_service TEXT,
    icao_code TEXT,
    iata_code TEXT,
    gps_code TEXT,
    local_code TEXT
  );
  CREATE TABLE IF NOT EXISTS runways (
    id INTEGER PRIMARY KEY,
    airport_ref INTEGER,
    airport_ident TEXT NOT NULL,
    length_ft INTEGER,
    width_ft INTEGER,
    surface TEXT,
    lighted INTEGER DEFAULT 0,
    closed INTEGER DEFAULT 0,
    le_ident TEXT, le_latitude_deg REAL, le_longitude_deg REAL,
    le_elevation_ft INTEGER, le_heading_degT REAL, le_displaced_threshold_ft INTEGER,
    he_ident TEXT, he_latitude_deg REAL, he_longitude_deg REAL,
    he_elevation_ft INTEGER, he_heading_degT REAL, he_displaced_threshold_ft INTEGER
  );
  CREATE TABLE IF NOT EXISTS countries (
    id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
    continent TEXT, wikipedia_link TEXT, keywords TEXT
  );
  CREATE TABLE IF NOT EXISTS regions (
    id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, local_code TEXT,
    name TEXT NOT NULL, continent TEXT, iso_country TEXT, wikipedia_link TEXT, keywords TEXT
  );
  CREATE TABLE IF NOT EXISTS cbp_airports (
    airport_code TEXT PRIMARY KEY, description TEXT, city TEXT, state TEXT, usda INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS cbsa_airports (airport_code TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS eu_customs_airports (airport_code TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS restricted_airports (ident TEXT PRIMARY KEY, reason TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS missions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    career_id INTEGER NOT NULL, mission_type TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
    client_id INTEGER, client_name TEXT, pax_count INTEGER NOT NULL DEFAULT 0,
    departure_icao TEXT NOT NULL, arrival_icao TEXT NOT NULL, fuel_stop_icao TEXT,
    aircraft_type TEXT NOT NULL, tail_number TEXT NOT NULL,
    estimated_block_time_min INTEGER, estimated_dist_nm REAL,
    requires_customs_stop INTEGER DEFAULT 0, customs_stop_icao TEXT, notes TEXT,
    generated_at TEXT NOT NULL DEFAULT (datetime('now')),
    accepted_at TEXT, completed_at TEXT,
    is_empty_leg INTEGER NOT NULL DEFAULT 0, revenue_mission_id INTEGER,
    FOREIGN KEY (career_id) REFERENCES careers(id)
  );
  CREATE TABLE IF NOT EXISTS clients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    career_id INTEGER NOT NULL, first_name TEXT NOT NULL, last_name TEXT NOT NULL,
    client_type TEXT NOT NULL, preferred_airports TEXT,
    total_flights INTEGER DEFAULT 0, first_flown TEXT, last_flown TEXT,
    FOREIGN KEY (career_id) REFERENCES careers(id)
  );
  CREATE TABLE IF NOT EXISTS logbook (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    career_id INTEGER NOT NULL, mission_id INTEGER,
    aircraft_type TEXT NOT NULL, tail_number TEXT NOT NULL,
    departure_icao TEXT NOT NULL, arrival_icao TEXT NOT NULL,
    out_time TEXT, off_time TEXT, on_time TEXT, in_time TEXT,
    block_time_min INTEGER, flight_time_min INTEGER,
    is_empty_leg INTEGER DEFAULT 0, pax_count INTEGER DEFAULT 0,
    client_name TEXT, flight_track TEXT, simbrief_ofp_id TEXT,
    dispatch_signed INTEGER DEFAULT 0, dispatch_signed_at TEXT, notes TEXT,
    landing_vs_fpm INTEGER, landing_g_force REAL,
    dep_fbo TEXT, arr_fbo TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (career_id) REFERENCES careers(id),
    FOREIGN KEY (mission_id) REFERENCES missions(id)
  );
  CREATE TABLE IF NOT EXISTS fleet (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    career_id INTEGER NOT NULL, tail_number TEXT NOT NULL, aircraft_type TEXT NOT NULL,
    current_base TEXT NOT NULL, current_lat REAL, current_lon REAL,
    status TEXT NOT NULL DEFAULT 'available',
    next_maintenance_at TEXT, last_maintenance_at TEXT, maintenance_base TEXT,
    total_hours REAL DEFAULT 0, hours_since_maint REAL DEFAULT 0, aog_reason TEXT, aog_until TEXT,
    FOREIGN KEY (career_id) REFERENCES careers(id), UNIQUE(career_id, tail_number)
  );
  CREATE TABLE IF NOT EXISTS fleet_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    career_id INTEGER NOT NULL, tail_number TEXT NOT NULL,
    departure_icao TEXT NOT NULL, arrival_icao TEXT NOT NULL,
    departed_at TEXT, arrived_at TEXT, mission_type TEXT,
    is_empty_leg INTEGER DEFAULT 0, block_time_min INTEGER,
    FOREIGN KEY (career_id) REFERENCES careers(id)
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT NOT NULL,
    career_id INTEGER NOT NULL DEFAULT 0,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (key, career_id)
  );
  CREATE TABLE IF NOT EXISTS import_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, table_name TEXT NOT NULL,
    record_count INTEGER NOT NULL, imported_at TEXT NOT NULL DEFAULT (datetime('now')),
    status TEXT NOT NULL DEFAULT 'complete'
  );
  CREATE INDEX IF NOT EXISTS idx_airports_ident ON airports(ident);
  CREATE INDEX IF NOT EXISTS idx_airports_type ON airports(type);
  CREATE INDEX IF NOT EXISTS idx_airports_country ON airports(iso_country);
  CREATE INDEX IF NOT EXISTS idx_runways_airport ON runways(airport_ident);
  CREATE INDEX IF NOT EXISTS idx_missions_career ON missions(career_id);
  CREATE INDEX IF NOT EXISTS idx_logbook_career ON logbook(career_id);
  CREATE INDEX IF NOT EXISTS idx_fleet_career ON fleet(career_id);
  CREATE INDEX IF NOT EXISTS idx_clients_career ON clients(career_id);
`
