import React, { useEffect, useState, useCallback, useRef } from 'react'
import { MapContainer, WMSTileLayer, Polyline, CircleMarker, Tooltip, Polygon } from 'react-leaflet'
import { Fit } from '../components/RouteParts'
import { planLine } from '../utils/planLine'
import BaseTiles from '../components/BaseTiles'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Cloud, FileText, CheckCircle, Loader2, Globe, Wind, Eye,
  AlertTriangle, ExternalLink, RefreshCw, Plane, Users,
  Clock, Navigation2, Thermometer, ChevronDown, Building2,
  MapPin, Navigation, Scale, Pencil,
} from 'lucide-react'
import FboEditor from '../components/FboEditor'
import { customsStatus } from '../lib/customs'
import { useCareerStore } from '../store/careerStore'
import { useMissionStore } from '../store/missionStore'
import TripOverview from '../components/TripOverview'
import { windowText } from '../components/OpsParts'
import { useSimStore } from '../store/simStore'
import { useSettingsStore, fmtTemp, fmtAltimeter, fmtDateTime, fmtClock, clockLabel } from '../store/settingsStore'
import type { Mission } from '../types'
import { generateManifest } from '../utils/names'

interface AirportInfo { ident: string; name: string; municipality: string | null; iso_country: string; iso_region: string | null; latitude_deg: number; longitude_deg: number; elevation_ft: number | null }
interface MetarData { raw: string; station: string; flightCategory: string; windDir: number | null; windSpeed: number | null; windGust: number | null; visibilitySM: number | null; temp: number | null; dewpoint: number | null; altimeter: number | null; source?: string }
interface TafData { raw: string; station: string; source?: string }
interface SigmetData { id: string; type: string; hazard: string; designation?: string | null; severity: string | null; qualifier: string | null; altLow: number | null; altHi: number | null; raw: string; validTimeTo: string | null; coords: [number, number][] }
interface RouteWaypoint { ident: string; lat: number; lon: number; type: string }
interface FboEntry { name: string; chain: 'Signature' | 'Atlantic' | 'Million Air' | 'Other' }
interface FleetTail {
  id: number; tail_number: string; aircraft_type: string; current_base: string
  status: 'available' | 'in_flight' | 'maintenance' | 'aog'
  aog_reason: string | null; aog_until: string | null
  next_maintenance_at: string | null; total_hours: number
}
interface SimbriefOFP {
  origin: { icao: string; name: string }; destination: { icao: string; name: string }
  alternate: { icao: string; name: string } | null
  route: string
  fuel: { block: number; ramp: number; trip: number; reserve: number; alternate: number; contingency: number; unit: string }
  weights: { pax: number; payload: number; zfw: number; tow: number; maxTow: number; unit: string }
  times: { enroute: number; blockTime?: number; schedOut?: number | null }; cruiseAlt: string; fetchedAt: string
  waypoints: RouteWaypoint[]
}
interface CustomsOption { ident: string; name: string; municipality: string | null; iso_country: string; distNm: number }


const FC_COLOR: Record<string, string> = {
  VFR: 'var(--sl-green)', MVFR: 'var(--sl-mvfr)', IFR: 'var(--sl-red)', LIFR: 'var(--sl-lifr)', UNKN: 'var(--sl-wire-base)',
}
const FC_BADGE: Record<string, React.CSSProperties> = {
  VFR:  { color: 'var(--sl-green)', background: 'rgb(var(--c-good) / 0.12)',   border: '1px solid rgb(var(--c-good) / 0.28)'  },
  MVFR: { color: 'var(--sl-mvfr)', background: 'var(--sl-mvfr-faint)', border: '1px solid var(--sl-mvfr-border)' },
  IFR:  { color: 'var(--sl-red)', background: 'rgb(var(--c-bad) / 0.12)',   border: '1px solid rgb(var(--c-bad) / 0.28)'  },
  LIFR: { color: 'var(--sl-lifr)', background: 'var(--sl-lifr-faint)', border: '1px solid var(--sl-lifr-border)' },
  UNKN: { color: 'var(--sl-tx-3)', background: 'rgb(var(--c-ink) / 0.04)', border: '1px solid var(--sl-wire-dim)' },
}

function fmtWind(d: number | null, s: number | null, g: number | null) {
  if (s == null) return 'None'
  const dir = d != null ? `${String(d).padStart(3, '0')}°` : 'VRB'
  return `${dir} @ ${s}${g ? `G${g}` : ''}kt`
}
function fmtMin(m: number | null) { if (m == null) return 'None'; return `${Math.floor(m / 60)}h ${(m % 60).toString().padStart(2, '0')}m` }
function fmtSec(s: number) { return fmtMin(Math.round(s / 60)) }
function fmtNum(n: number | undefined | null) { return (n ?? 0).toLocaleString() }

const slide = (delay = 0) => ({
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.3, delay, ease: [0.25, 0.46, 0.45, 0.94] as [number, number, number, number] },
})

const MISSION_LABELS: Record<string, string> = {
  vip_charter: 'VIP Charter', charter_request: 'Charter', jet_card: 'Jet Card',
  fractional_owner: 'Owner Flight', medevac: 'Medevac', cargo: 'Cargo', ferry: 'Repositioning',
}
const MISSION_BADGE: Record<string, string> = {
  vip_charter: 'badge badge-gold', charter_request: 'badge badge-blue',
  jet_card: 'badge badge-purple', fractional_owner: 'badge badge-green',
  medevac: 'badge badge-red', cargo: 'badge badge-amber', ferry: 'badge badge-ghost',
}
function missionLabel(type: string) { return MISSION_LABELS[type] ?? type.replace(/_/g, ' ') }

function fmtDob(dob: string): string {
  const [y, m, d] = dob.split('-').map(Number)
  return `${String(m).padStart(2,'0')}/${String(d).padStart(2,'0')}/${y}`
}

function haversineNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 3440.065, toRad = (d: number) => d * Math.PI / 180
  const dLat = toRad(lat2-lat1), dLon = toRad(lon2-lon1)
  const a = Math.sin(dLat/2)**2 + Math.cos(toRad(lat1))*Math.cos(toRad(lat2))*Math.sin(dLon/2)**2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a))
}

const ADVISORY_MAP_COLOR: Record<string, { stroke: string; fill: string }> = {
  SIGMET:  { stroke: 'var(--sl-red)', fill: 'var(--sl-red)' },
  TANGO:   { stroke: 'var(--sl-amber)', fill: 'var(--sl-amber)' },
  ZULU:    { stroke: 'var(--sl-blue)', fill: 'var(--sl-blue)' },
  SIERRA:  { stroke: 'var(--sl-purple)', fill: 'var(--sl-purple)' },
  DEFAULT: { stroke: 'var(--sl-tx-3)', fill: 'var(--sl-tx-3)' },
}
function advisoryMapColor(item: SigmetData) {
  if (item.type === 'SIGMET') return ADVISORY_MAP_COLOR.SIGMET
  const q = (item.qualifier ?? '').toUpperCase()
  if (q === 'T' || q.includes('TANGO'))  return ADVISORY_MAP_COLOR.TANGO
  if (q === 'Z' || q.includes('ZULU'))   return ADVISORY_MAP_COLOR.ZULU
  if (q === 'S' || q.includes('SIERRA')) return ADVISORY_MAP_COLOR.SIERRA
  return ADVISORY_MAP_COLOR.DEFAULT
}

function RouteMap({ stops, waypoints, advisories = [] }: { stops: AirportInfo[]; waypoints: RouteWaypoint[]; advisories?: SigmetData[] }) {
  if (stops.length < 2) return null
  const [showRadar, setShowRadar] = useState(true)
  const [showSigmets, setShowSigmets] = useState(true)
  const [panelOpen, setPanelOpen] = useState(true)

  const hasRoute = waypoints.length > 2
  const ends = stops.map(s => [s.latitude_deg, s.longitude_deg] as [number, number])
  const plan = planLine(hasRoute ? waypoints : [], ends[0], ends[ends.length - 1])
  const routePos = hasRoute ? [ends[0], ...plan.line, ends[ends.length - 1]] : ends
  const markerColors = ['var(--sl-blue)', 'var(--sl-amber)', 'var(--sl-green)']

  return (
    <div className="relative h-[340px] w-full overflow-hidden">
      <div className="absolute top-2 right-0 z-[1000] flex items-start transition-transform duration-200"
        style={{ transform: panelOpen ? 'none' : 'translateX(calc(100% - 1.25rem))' }}>
        <button type="button" onClick={() => setPanelOpen(o => !o)}
          aria-label={panelOpen ? 'Hide map layers' : 'Show map layers'} aria-expanded={panelOpen}
          className="flex items-center justify-center w-5 h-6 bg-surface-raised border border-r-0 border-[var(--sl-wire-base)] text-[var(--sl-tx-2)] hover:text-[var(--sl-tx-1)]">
          <ChevronDown size={12} className={panelOpen ? '-rotate-90' : 'rotate-90'} />
        </button>
        <div className="flex flex-col gap-1 p-1.5 mr-2 bg-surface-raised border border-[var(--sl-wire-base)]">
          {([
            ['Radar', showRadar, setShowRadar, Cloud],
            ['SIGMETs', showSigmets, setShowSigmets, AlertTriangle],
          ] as const).map(([label, on, set, Icon]) => (
            <button key={label} type="button" role="switch" aria-checked={on} onClick={() => set(v => !v)}
              className="flex items-center gap-1.5 px-1.5 py-0.5 text-xs font-semibold border"
              style={on
                ? { background: 'var(--sl-blue)', color: 'var(--sl-blue-ink)', borderColor: 'var(--sl-blue)' }
                : { background: 'transparent', color: 'var(--sl-tx-3)', borderColor: 'var(--sl-wire-base)' }}>
              <Icon size={10} /> {label}{label === 'SIGMETs' ? ` ${advisories.length}` : ''}
              <span className="ml-1 w-3 text-center">{on ? 'On' : 'Off'}</span>
            </button>
          ))}
        </div>
      </div>

      <MapContainer bounds={routePos} boundsOptions={{ paddingTopLeft: [60, 60], paddingBottomRight: [60, 40], maxZoom: 8 }} style={{ height: '100%', width: '100%' }} zoomControl={true} attributionControl={false}>
        <BaseTiles />
        <Fit points={routePos} maxZoom={8} />

        {showRadar && (
          <WMSTileLayer
            url="https://mesonet.agron.iastate.edu/cgi-bin/wms/nexrad/n0q.cgi"
            layers="nexrad-n0q-900913"
            attribution="Radar: Iowa Environmental Mesonet"
            format="image/png"
            transparent={true}
            opacity={0.65}
          />
        )}

        {showSigmets && advisories.filter(a => a.coords.length >= 3).map((a, i) => {
          const c = advisoryMapColor(a)
          return (
            <Polygon key={`${a.id}_${i}`} positions={a.coords}
              pathOptions={{ color: c.stroke, fillColor: c.fill, fillOpacity: 0.22, weight: 1.5, opacity: 0.8 }}>
              <Tooltip sticky>
                <div className="font-mono text-xs p-1">
                  <p className="font-bold" style={{ color: c.stroke }}>{a.type}: {a.hazard}</p>
                  <p className="text-[max(11px,0.6875rem)] text-content-secondary mt-0.5">{a.raw.slice(0, 100)}...</p>
                </div>
              </Tooltip>
            </Polygon>
          )
        })}

        {stops.length > 1 && (
          <Polyline
            positions={stops.filter(s => typeof s?.latitude_deg === 'number' && Number.isFinite(s.latitude_deg) && typeof s?.longitude_deg === 'number' && Number.isFinite(s.longitude_deg)).map(s => [s.latitude_deg, s.longitude_deg] as [number, number])}
            pathOptions={{ color: 'rgb(var(--c-accent) / 0.3)', weight: 1.5, dashArray: '4 6' }}
          />
        )}

        {hasRoute && (
          <Polyline
            positions={plan.line}
            pathOptions={{ color: 'var(--sl-blue)', weight: 2.5, opacity: 0.85 }}
          />
        )}
        {plan.links.map((link, i) => <Polyline key={i} positions={link} pathOptions={{ color: 'var(--sl-blue)', weight: 2.5, opacity: 0.85, dashArray: '6 6' }} />)}

        {stops.map((s, i) => (
          <CircleMarker key={s.ident} center={[s.latitude_deg, s.longitude_deg]}
            radius={i === 0 || i === stops.length - 1 ? 6 : 4}
            pathOptions={{ color: markerColors[i] ?? 'var(--sl-tx-3)', fillColor: markerColors[i] ?? 'var(--sl-tx-3)', fillOpacity: 1, weight: 2 }}>
            <Tooltip permanent direction="top" offset={[0, -8]}>
              <span className="font-mono text-xs font-bold">{s.ident}</span>
            </Tooltip>
          </CircleMarker>
        ))}
      </MapContainer>
    </div>
  )
}

function WeatherCard({ icao, lat, lon, label, compact = false }: { icao: string; lat?: number; lon?: number; label: string; compact?: boolean }) {
  const { altimeter: altUnit, temperature: tempUnit } = useSettingsStore()
  const [metar, setMetar] = useState<MetarData | null>(null)
  const [taf, setTaf] = useState<TafData | null>(null)
  const [loading, setLoading] = useState(true)
  const [nearest, setNearest] = useState<{ station: string; distNm: number } | null>(null)
  const coordsRef = useRef<{ lat?: number; lon?: number }>({ lat, lon })
  useEffect(() => { coordsRef.current = { lat, lon } }, [lat, lon])
  const loadGen = useRef(0)

  const load = useCallback(async () => {
    const gen = ++loadGen.current
    setLoading(true); setNearest(null)
    const [m, t] = await Promise.all([window.skylife.weather.metar(icao), window.skylife.weather.taf(icao)])
    if (gen !== loadGen.current) return
    if (m) {
      setMetar(m as MetarData); setTaf(t as TafData | null)
    } else {
      const { lat: curLat, lon: curLon } = coordsRef.current
      if (curLat != null && curLon != null) {
        const nr = await (window.skylife.weather as unknown as {
          nearestMetar: (a: string, b: number, c: number) => Promise<{ metar: MetarData; taf: TafData | null; station: string; distNm: number } | null>
        }).nearestMetar(icao, curLat, curLon)
        if (gen !== loadGen.current) return
        if (nr) { setMetar(nr.metar); setTaf(nr.taf); setNearest({ station: nr.station, distNm: nr.distNm }) }
        else { setMetar(null); setTaf(t as TafData | null) }
      } else { setMetar(null); setTaf(t as TafData | null) }
    }
    setLoading(false)
  }, [icao])

  useEffect(() => { load() }, [load])
  const fc = metar?.flightCategory ?? 'UNKN'
  const fcColor = FC_COLOR[fc] ?? FC_COLOR.UNKN
  const fcBadgeStyle = FC_BADGE[fc] ?? FC_BADGE.UNKN

  return (
    <div className="space-y-3 pl-3 border-l-2" style={{ borderColor: fcColor }}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="label-section mb-1.5">{label}</p>
          <p
            className="font-mono font-bold leading-none"
            style={{ fontSize: compact ? 20 : 26, color: 'var(--sl-tx-1)', letterSpacing: '-0.02em' }}
          >
            {icao}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {metar && (
            <span
              className="font-mono text-label font-bold px-2 py-1 rounded border"
              style={fcBadgeStyle}
            >
              {fc}
            </span>
          )}
          {metar?.source && (
            <span
              className="font-mono text-label font-semibold px-1.5 py-0.5 rounded"
              style={{
                background: 'rgb(var(--c-ink) / 0.05)',
                border: '1px solid var(--sl-wire-dim)',
                color: 'var(--sl-tx-3)',
              }}
            >
              {metar.source}
            </span>
          )}
          <button
            onClick={load}
            className="btn-icon"
            style={{ padding: 5 }}
          >
            <RefreshCw size={11} />
          </button>
        </div>
      </div>

      {nearest && (
        <div
          className="rounded-lg px-3 py-2 text-caption space-y-0.5"
          style={{
            background: 'rgb(var(--c-warn) / 0.08)',
            border: '1px solid var(--sl-amber-border)',
            color: 'var(--sl-amber)',
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-1.5"><AlertTriangle size={9} /> No WX equipment at {icao}</span>
            <span className="font-mono font-bold flex-shrink-0">{nearest.station}</span>
          </div>
          <div className="flex items-center justify-between gap-3" style={{ color: 'var(--sl-tx-3)' }}>
            <span>Nearest METAR</span>
            <span className="flex-shrink-0">{nearest.distNm} NM</span>
          </div>
        </div>
      )}

      {loading && (
        <p className="flex items-center gap-1.5 font-mono text-caption text-content-tertiary">
          <Loader2 size={10} className="animate-spin" /> Fetching…
        </p>
      )}

      {!loading && !metar && (
        <p className="flex items-center gap-1.5 font-mono text-caption text-content-tertiary">
          <AlertTriangle size={10} style={{ color: 'var(--sl-amber)' }} /> No reporting at {icao}
        </p>
      )}

      {!loading && metar && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-caption text-content-secondary">
            <span className="flex items-center gap-1"><Wind size={9} />{fmtWind(metar.windDir, metar.windSpeed, metar.windGust)}</span>
            <span className="flex items-center gap-1"><Eye size={9} />{metar.visibilitySM != null ? `${metar.visibilitySM} SM` : 'N/A'}</span>
            {metar.temp != null && <span><Thermometer size={9} className="inline mr-0.5" />{fmtTemp(metar.temp, tempUnit)}, DP {fmtTemp(metar.dewpoint, tempUnit)}</span>}
            {metar.altimeter != null && <span>{fmtAltimeter(metar.altimeter, altUnit)}</span>}
          </div>
          <div
            className="rounded-lg px-3 py-2.5"
            style={{ background: 'var(--sl-surface-base)', border: '1px solid var(--sl-wire-dim)' }}
          >
            <p className="font-mono text-caption leading-relaxed break-all" style={{ color: 'var(--sl-tx-2)' }}>
              {metar.raw || 'None'}
            </p>
          </div>
          {!compact && taf?.raw && (
            <div
              className="rounded-lg px-3 py-2.5"
              style={{ background: 'var(--sl-surface-hover)', border: '1px solid var(--sl-wire-dim)' }}
            >
              <div className="flex items-center justify-between mb-1.5">
                <p className="label-section">TAF</p>
                {taf.source && <span className="font-mono text-label text-content-ghost">{taf.source}</span>}
              </div>
              <p className="font-mono text-caption leading-relaxed break-all text-content-tertiary">{taf.raw}</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

const ADVISORY_STYLE: Record<string, { bg: string; border: string; badge: string; label: string }> = {
  SIGMET:  { bg: 'rgb(var(--c-bad) / 0.07)',   border: 'rgb(var(--c-bad) / 0.25)',   badge: 'badge-red',     label: 'SIGMET'   },
  TANGO:   { bg: 'rgb(var(--c-warn) / 0.07)',  border: 'rgb(var(--c-warn) / 0.22)',  badge: 'badge-amber',   label: 'AIRMET-T' },
  ZULU:    { bg: 'rgb(var(--c-accent) / 0.07)',  border: 'rgb(var(--c-accent) / 0.22)',  badge: 'badge-blue',     label: 'AIRMET-Z' },
  SIERRA:  { bg: 'rgb(var(--c-plum) / 0.07)', border: 'rgb(var(--c-plum) / 0.22)', badge: 'badge-purple', label: 'AIRMET-S' },
  DEFAULT: { bg: 'rgb(var(--c-ink) / 0.03)', border: 'var(--sl-wire-base)',    badge: 'badge-ghost',                label: 'AIRMET'   },
}
function advisoryStyle(item: SigmetData) {
  if (item.type === 'SIGMET') return ADVISORY_STYLE.SIGMET
  const q = (item.qualifier ?? '').toUpperCase()
  if (q === 'T' || q.includes('TANGO'))  return ADVISORY_STYLE.TANGO
  if (q === 'Z' || q.includes('ZULU'))   return ADVISORY_STYLE.ZULU
  if (q === 'S' || q.includes('SIERRA')) return ADVISORY_STYLE.SIERRA
  return ADVISORY_STYLE.DEFAULT
}

function fmtSigmetAlt(item: SigmetData): string {
  const lowStr = (item.altLow && item.altLow > 0) ? (item.altLow >= 1000 ? `FL${Math.round(item.altLow / 100)}` : `${item.altLow}ft`) : 'Surface'
  
  const rawTopMatch = item.raw.match(/TOPS?\s+(?:ABV|TO|AT)?\s*FL([0-9]{3})/i)
  if (rawTopMatch) {
    return `${lowStr} to FL${rawTopMatch[1]}`
  }
  
  if (item.altHi && item.altHi > 0 && item.altHi < 900) {
    const hiFt = item.altHi >= 1000 ? `FL${Math.round(item.altHi / 100)}` : `${item.altHi}ft`
    return `${lowStr} to ${hiFt}`
  }
  
  return `${lowStr} to unlimited`
}

function SigmetPanel({ dep, arr, onData }: { dep: AirportInfo | null; arr: AirportInfo | null; onData?: (items: SigmetData[]) => void }) {
  const { clockMode, timeFormat } = useSettingsStore()
  const [items, setItems] = useState<SigmetData[]>([])
  const [loading, setLoading] = useState(false)
  const [fetched, setFetched] = useState(false)
  const [expandedId, setExpandedId] = useState<string | null>(null)

  useEffect(() => {
    if (!dep || !arr) return
    setLoading(true)
    ;(window.skylife.weather as unknown as { sigmets: (a: number, b: number, c: number, d: number) => Promise<SigmetData[]> })
      .sigmets(dep.latitude_deg, dep.longitude_deg, arr.latitude_deg, arr.longitude_deg)
      .then(data => { setItems(data); onData?.(data); setLoading(false); setFetched(true) })
  }, [dep?.ident, arr?.ident])

  if (!dep || !arr) return null

  return (
    <div className="space-y-2.5 pt-4" style={{ borderTop: '1px solid var(--sl-wire-dim)' }}>
      <p className="label-section">
        <AlertTriangle size={9} /> Route Advisories
      </p>
      {loading && (
        <p className="font-mono text-caption text-content-tertiary flex items-center gap-1.5">
          <Loader2 size={10} className="animate-spin" /> Checking advisories…
        </p>
      )}
      {fetched && !loading && items.length === 0 && (
        <div
          className="flex items-center gap-2 font-mono text-caption rounded-lg px-3 py-2"
          style={{ background: 'var(--sl-green-faint)', border: '1px solid var(--sl-green-border)', color: 'var(--sl-green)' }}
        >
          <CheckCircle size={10} /> No active SIGMETs or AIRMETs for this route
        </div>
      )}
      {items.length > 0 && (
        <div className="space-y-1.5">
          {items.map((item, i) => {
            const key = `${item.id}_${i}`
            const s = advisoryStyle(item)
            const isOpen = expandedId === key
            return (
              <div
                key={key}
                className="rounded-lg overflow-hidden"
                style={{ background: s.bg, border: `1px solid ${s.border}` }}
              >
                <button
                  onClick={() => setExpandedId(isOpen ? null : key)}
                  className="w-full flex items-start gap-3 px-3 py-2.5 text-left focus:outline-none"
                >
                  <span className={`badge flex-shrink-0 mt-0.5 ${s.badge}`}>{s.label}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-sans text-sm font-semibold text-content-primary">
                        {item.hazard} {item.designation ? `(${item.designation})` : ''}{item.severity ? `, ${item.severity}` : ''}
                      </span>
                      <span className="font-mono text-xs font-semibold text-content-secondary ml-1">{fmtSigmetAlt(item)}</span>
                    </div>
                    {item.validTimeTo && (
                      <p className="font-mono text-xs font-semibold text-content-tertiary mt-1">
                        Valid until {fmtClock(item.validTimeTo, clockMode, timeFormat)}
                      </p>
                    )}
                  </div>
                  <ChevronDown
                    size={12}
                    className={`flex-shrink-0 mt-1 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
                    style={{ color: 'var(--sl-tx-3)' }}
                  />
                </button>
                {isOpen && item.raw && (
                  <div className="px-3 pb-3">
                    <div
                      className="rounded-lg px-4 py-3 max-h-52 overflow-y-auto"
                      style={{ background: 'var(--sl-surface-base)', border: '1px solid var(--sl-wire-dim)' }}
                    >
                      <p className="label-section mb-2">Raw Text</p>
                      <p className="font-mono text-caption text-content-secondary whitespace-pre-wrap leading-relaxed">{item.raw}</p>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function CustomsStopPanel({ mission, arrInfo, onSplit }: { mission: Mission; arrInfo: AirportInfo | null; onSplit: () => void }) {
  const [options, setOptions] = useState<CustomsOption[]>([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<string | null>(mission.customs_stop_icao ?? null)
  const [locking, setLocking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!arrInfo) return
    setLoading(true)
    ;(window.skylife.airports as unknown as { nearestCustoms: (a: string, c: string) => Promise<CustomsOption[]> })
      .nearestCustoms(mission.arrival_icao, arrInfo.iso_country)
      .then(opts => { setOptions(opts); setLoading(false) })
  }, [mission.arrival_icao, arrInfo?.iso_country])

  const handleLockIn = async () => {
    if (!selected) return
    setLocking(true)
    const careerId = (mission as unknown as { career_id: number }).career_id
    const api = window.skylife.missions as unknown as {
      setCustomsStop: (id: number, s: string | null, cId: number) => Promise<unknown>
      splitAtCustomsStop: (id: number, cId: number) => Promise<{ success: boolean; error?: string }>
    }
    setError(null)
    await api.setCustomsStop(mission.id, selected, careerId)
    const result = await api.splitAtCustomsStop(mission.id, careerId)
    setLocking(false)
    if (result.success) onSplit()
    else setError(result.error ?? 'Could not add that stop.')
  }

  return (
    <div
      className="rounded-lg p-4 space-y-3"
      style={{
        background: 'var(--sl-amber-faint)',
        border: '1px solid var(--sl-amber-border)',
      }}
    >
      <div className="flex items-center gap-2 font-mono text-caption font-semibold" style={{ color: 'var(--sl-amber)' }}>
        <Globe size={11} /> Customs Stop Required
      </div>
      <p className="font-sans text-caption text-content-secondary leading-relaxed">
        <span className="font-mono text-content-primary">{mission.arrival_icao}</span> is not a designated customs airport.
        Select a stop to clear {arrInfo?.iso_country === 'US' ? 'US CBP ' : arrInfo?.iso_country === 'CA' ? 'Canadian CBSA ' : ''}customs.
      </p>
      {error && <p role="alert" className="font-sans text-caption" style={{ color: 'var(--sl-red)' }}>{error}</p>}

      {loading ? (
        <p className="font-mono text-caption text-content-tertiary flex items-center gap-2">
          <Loader2 size={10} className="animate-spin" /> Finding nearby customs airports…
        </p>
      ) : (
        <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
          {options.map(opt => (
            <button
              key={opt.ident}
              onClick={() => setSelected(selected === opt.ident ? null : opt.ident)}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors"
              style={{
                background: selected === opt.ident ? 'rgb(var(--c-warn) / 0.14)' : 'rgb(var(--c-ink) / 0.04)',
                border: `1px solid ${selected === opt.ident ? 'var(--sl-amber-border)' : 'var(--sl-wire-dim)'}`,
              }}
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-data-sm text-content-primary">{opt.ident}</span>
                  {selected === opt.ident && <CheckCircle size={11} style={{ color: 'var(--sl-amber)' }} />}
                </div>
                <p className="font-sans text-caption text-content-tertiary truncate">{opt.name}{opt.municipality ? `, ${opt.municipality}` : ''}</p>
              </div>
              <span
                className="font-mono text-caption font-semibold flex-shrink-0"
                style={{ color: opt.distNm < 100 ? 'var(--sl-green)' : opt.distNm < 250 ? 'var(--sl-amber)' : 'var(--sl-tx-3)' }}
              >
                {opt.distNm} NM
              </span>
            </button>
          ))}
          {options.length === 0 && (
            <p className="font-mono text-caption text-content-tertiary py-2 text-center">
              No customs airports found within 500 NM of {mission.arrival_icao}
            </p>
          )}
        </div>
      )}

      {selected && (
        <button
          onClick={handleLockIn}
          disabled={locking}
          className="w-full flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 font-sans text-sm font-semibold transition-colors disabled:opacity-50"
          style={{
            background: 'rgb(var(--c-warn) / 0.18)',
            border: '1px solid var(--sl-amber-border)',
            color: 'var(--sl-amber)',
          }}
        >
          {locking ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle size={13} />}
          {locking ? 'Splitting the plan' : `Split the plan at ${selected}`}
        </button>
      )}
    </div>
  )
}

function OFPPanel({ mission, aircraftIcao, pilotId, careerId, onOFPLoaded }: {
  mission: Mission; aircraftIcao?: string; pilotId: string | null; careerId: number
  onOFPLoaded: (ofp: SimbriefOFP) => void
}) {
  const { clockMode, timeFormat } = useSettingsStore()
  const [ofp, setOfp] = useState<SimbriefOFP | null>(null)
  const [loading, setLoading] = useState(false)
  const [mismatch, setMismatch] = useState<string | null>(null)
  const matchesLeg = (o: SimbriefOFP) =>
    o.origin?.icao?.toUpperCase() === mission.departure_icao.toUpperCase() &&
    o.destination?.icao?.toUpperCase() === mission.arrival_icao.toUpperCase()

  useEffect(() => {
    setOfp(null)
    window.skylife.settings.get(`ofp_${mission.id}`, careerId).then(cached => {
      if (cached) try {
        const o = JSON.parse(cached) as SimbriefOFP
        if ((o?.fuel?.block !== undefined || o?.fuel?.trip !== undefined) && matchesLeg(o)) { setOfp(o); onOFPLoaded(o) }
      } catch { }
    })
  }, [mission.id, mission.departure_icao, mission.arrival_icao, careerId])

  const fetchOFP = async () => {
    if (!pilotId) return
    setLoading(true)
    const data = await (window.skylife.simbrief.fetch(pilotId) as Promise<SimbriefOFP | null>).catch(() => null)
    setMismatch(null)
    if (!data) {
      setMismatch('Could not pull a plan from SimBrief. Check your Pilot ID and internet connection, and generate the plan on the website first.')
    } else if (!matchesLeg(data)) {
      setMismatch(`Latest SimBrief OFP is ${data.origin?.icao || '?'}→${data.destination?.icao || '?'}, not ${mission.departure_icao}→${mission.arrival_icao}. Plan this leg in SimBrief, then pull again.`)
    } else { setOfp(data); onOFPLoaded(data); await window.skylife.settings.set(`ofp_${mission.id}`, JSON.stringify(data), careerId) }
    setLoading(false)
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 flex-wrap">
        <button
          onClick={() => window.skylife.simbrief.openUrl({ dep: mission.departure_icao, arr: mission.arrival_icao, aircraft: aircraftIcao, pax: mission.pax_count })}
          className="btn-neutral btn-sm"
        >
          <ExternalLink size={10} /> Open SimBrief
        </button>
        {pilotId ? (
          <button onClick={fetchOFP} disabled={loading} className="btn-ghost btn-sm">
            {loading ? <Loader2 size={10} className="animate-spin" /> : <RefreshCw size={10} />}
            {loading ? 'Fetching…' : ofp ? 'Refresh OFP' : 'Pull Latest OFP'}
          </button>
        ) : (
          <p className="font-mono text-caption text-content-tertiary flex items-center gap-1.5">
            <AlertTriangle size={10} style={{ color: 'var(--sl-amber)' }} /> Add SimBrief ID in Settings
          </p>
        )}
        {mismatch && (
          <p role="alert" className="font-mono text-caption flex items-center gap-1.5 w-full" style={{ color: 'var(--sl-amber)' }}>
            <AlertTriangle size={10} /> {mismatch}
          </p>
        )}
        {ofp && (
          <p className="font-mono text-label text-content-ghost">
            Pulled {fmtClock(ofp.fetchedAt, clockMode, timeFormat)}
          </p>
        )}
      </div>

      {ofp ? (
        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
          <div
            className="rounded-lg px-4 py-3"
            style={{ background: 'var(--sl-surface-base)', border: '1px solid var(--sl-wire-dim)' }}
          >
            <p className="label-section mb-2"><Navigation2 size={9} /> Filed Route</p>
            <p className="font-mono text-caption text-content-secondary leading-relaxed break-all">{ofp.route || 'DCT'}</p>
          </div>

          <div>
            <p className="label-section mb-2">Fuel Planning ({ofp.fuel.unit})</p>
            <div className="grid grid-cols-3 gap-1.5">
              {([
                ['Block', fmtNum(ofp.fuel.block), ofp.fuel.block > 0],
                ['Trip', fmtNum(ofp.fuel.trip), ofp.fuel.trip > 0],
                ['Reserve', fmtNum(ofp.fuel.reserve), ofp.fuel.reserve > 0],
                ...(ofp.fuel.alternate > 0 ? [['Alternate', fmtNum(ofp.fuel.alternate), true]] : []),
                ['Contingency', fmtNum(ofp.fuel.contingency), ofp.fuel.contingency > 0],
                ['Ramp Total', fmtNum(ofp.fuel.ramp), ofp.fuel.ramp > 0],
              ] as [string, string, boolean][]).map(([k, v, ok]) => (
                <div
                  key={k}
                  className="rounded-lg px-3 py-2.5"
                  style={{ background: ok ? 'var(--sl-surface-hover)' : 'rgb(var(--c-ink) / 0.02)' }}
                >
                  <p className="label-section mb-1" style={{ fontSize: 'max(11px,0.6875rem)' }}>{k}</p>
                  <p className="font-mono font-bold text-data-sm" style={{ color: ok ? 'var(--sl-tx-1)' : 'var(--sl-tx-4)' }}>{v}</p>
                </div>
              ))}
            </div>
          </div>

          <div>
            <p className="label-section mb-2">Weight & Balance ({ofp.weights.unit})</p>
            <div className="grid grid-cols-4 gap-1.5">
              {[
                ['ZFW', fmtNum(ofp.weights.zfw)],
                ['TOW', fmtNum(ofp.weights.tow)],
                ...(ofp.weights.maxTow > 0 ? [['Max TOW', fmtNum(ofp.weights.maxTow)]] : []),
                ['Payload', fmtNum(ofp.weights.payload)],
              ].map(([k, v]) => (
                <div key={k} className="rounded-lg px-3 py-2.5" style={{ background: 'var(--sl-surface-hover)' }}>
                  <p className="label-section mb-1" style={{ fontSize: 'max(11px,0.6875rem)' }}>{k}</p>
                  <p className="font-mono font-bold text-data-sm text-content-primary">{v}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="tile px-4 py-2.5 flex items-center gap-3 flex-1">
              <p className="label-section">Cruise Alt</p>
              <p className="font-mono font-bold text-data-lg text-content-primary ml-auto">FL{ofp.cruiseAlt}</p>
            </div>
            <div className="tile px-4 py-2.5 flex items-center gap-3 flex-1">
              <p className="label-section">Enroute</p>
              <p className="font-mono font-bold text-data-lg text-content-primary ml-auto">{fmtSec(ofp.times.enroute)}</p>
            </div>
          </div>
        </motion.div>
      ) : !pilotId ? (
        <div
          className="rounded-lg px-4 py-3 grid grid-cols-2 gap-x-6 gap-y-2"
          style={{ background: 'var(--sl-surface-hover)', border: '1px solid var(--sl-wire-dim)' }}
        >
          {[
            ['Route', `${mission.departure_icao} DCT ${mission.arrival_icao}`],
            ['Est. block', fmtMin(mission.estimated_block_time_min)],
            ['Distance', `${mission.estimated_dist_nm} NM`],
            ['PAX', String(mission.pax_count)],
          ].map(([k, v]) => (
            <div key={k}>
              <span className="label-section" style={{ fontSize: 'max(11px,0.6875rem)' }}>{k}</span>
              <p className="font-mono text-caption text-content-primary mt-0.5">{v}</p>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function FboSelector({ icao, align = 'left', preferred, ownedFbo, onSelect, onUserSelect, lockToOwned = false, initialValue }: {
  icao: string; align?: 'left' | 'right'; preferred?: string; ownedFbo?: string
  onSelect?: (name: string) => void; onUserSelect?: (name: string) => void; lockToOwned?: boolean; initialValue?: string
}) {
  const [rawFbos, setRawFbos]   = useState<FboEntry[]>([])
  const [fbos, setFbos]         = useState<FboEntry[]>([])
  const [selected, setSelected] = useState('')
  const [loaded, setLoaded]     = useState(false)
  const [editing, setEditing]   = useState(false)
  const [reload, setReload]     = useState(0)
  const [showAll, setShowAll]   = useState(false)
  const onSelectRef = React.useRef(onSelect)
  useEffect(() => { onSelectRef.current = onSelect }, [onSelect])

  useEffect(() => {
    if (lockToOwned && ownedFbo) { setSelected(ownedFbo); onSelectRef.current?.(ownedFbo) }
  }, [lockToOwned, ownedFbo])

  useEffect(() => {
    window.skylife.fbo.list(icao).then(data => { setRawFbos(data as FboEntry[]); setLoaded(true) })
  }, [icao, reload])

  useEffect(() => {
    if (lockToOwned && ownedFbo) return
    let list = [...rawFbos]
    if (ownedFbo && !list.some(f => f.name === ownedFbo)) list = [{ name: ownedFbo, chain: 'Other' }, ...list]
    const sorted = [
      ...list.filter(f => f.name === ownedFbo),
      ...list.filter(f => f.name !== ownedFbo && f.name === preferred),
      ...list.filter(f => f.name !== ownedFbo && f.name !== preferred),
    ]
    setFbos(sorted)
    if (sorted.length > 0) {
      const persisted = initialValue && sorted.some(f => f.name === initialValue) ? initialValue : null
      const autoSelect = persisted ?? ownedFbo ?? (preferred && sorted[0].name === preferred ? preferred : sorted[0].name)
      setSelected(autoSelect); onSelectRef.current?.(autoSelect)
    } else {
      setSelected(''); onSelectRef.current?.('')
    }
  }, [rawFbos, ownedFbo, preferred, lockToOwned, initialValue])

  if (lockToOwned && ownedFbo) {
    return (
      <div className={`mt-2 ${align === 'right' ? 'flex flex-col items-end' : ''}`}>
        <p className="label-section mb-1" style={{ fontSize: 'max(11px,0.6875rem)' }}>FBO</p>
        <p className="font-sans text-caption font-medium flex items-center gap-1.5" style={{ color: 'var(--sl-green)' }}>
          <Building2 size={9} /> {ownedFbo}
          <span className="text-content-ghost font-normal">Company-owned</span>
        </p>
      </div>
    )
  }

  const editor = (
    <AnimatePresence>
      {editing && <FboEditor icao={icao} onClose={() => setEditing(false)} onSaved={() => setReload(n => n + 1)} />}
    </AnimatePresence>
  )

  if (fbos.length === 0) {
    if (!loaded) return null
    return (
      <div className={`mt-2 ${align === 'right' ? 'flex flex-col items-end' : ''}`}>
        <p className="label-section mb-1" style={{ fontSize: 'max(11px,0.6875rem)' }}>FBO</p>
        <button onClick={() => setEditing(true)}
          className="font-sans text-caption flex items-center gap-1 text-content-ghost hover:text-[var(--sl-tx-1)]">
          None listed. <Pencil size={9} /> Add
        </button>
        {editor}
      </div>
    )
  }

  return (
    <div className={`mt-2 ${align === 'right' ? 'flex flex-col items-end' : ''}`}>
      <p className="label-section mb-1.5 flex items-center gap-1.5" style={{ fontSize: 'max(11px,0.6875rem)' }}>
        FBO
        <button onClick={() => setEditing(true)} title={`Edit FBOs at ${icao}`}
          className="inline-flex items-center gap-1 text-[var(--sl-tx-3)] hover:text-[var(--sl-tx-1)] font-normal">
          <Pencil size={8} /> Edit
        </button>
      </p>
      {editor}
      <div role="radiogroup" aria-label={`FBO at ${icao}`} className={`flex flex-wrap gap-1.5 ${align === 'right' ? 'justify-end' : ''}`}>
        {(showAll || fbos.length <= 2 ? fbos : fbos.filter(f => f.name === selected)).map(f => {
          const on = f.name === selected
          const owned = f.name === ownedFbo
          return (
            <button key={f.name} type="button" role="radio" aria-checked={on}
              onClick={() => { setShowAll(false); if (!on) { setSelected(f.name); onSelect?.(f.name); onUserSelect?.(f.name) } }}
              className="flex items-center gap-1.5 px-2.5 py-1 text-caption font-medium border"
              style={on
                ? { background: 'var(--sl-blue)', color: 'var(--sl-blue-ink)', borderColor: 'var(--sl-blue)' }
                : { background: 'transparent', color: 'var(--sl-tx-2)', borderColor: 'var(--sl-wire-base)' }}>
              {on && <CheckCircle size={10} />}
              {owned ? <Building2 size={10} /> : preferred === f.name && <span>★</span>}
              {f.name}
              {f.chain !== 'Other' && !f.name.includes(f.chain) && <span className="font-normal" style={{ opacity: 0.7 }}>{f.chain}</span>}
            </button>
          )
        })}
        {fbos.length > 2 && !showAll && (
          <button type="button" onClick={() => setShowAll(true)}
            className="px-1.5 py-1 text-caption underline underline-offset-4 text-[var(--sl-tx-2)] hover:text-[var(--sl-tx-1)]">
            Change ({fbos.length - 1})
          </button>
        )}
      </div>
    </div>
  )
}

function PaxManifest({ mission }: { mission: Mission }) {
  if (mission.pax_count === 0) {
    return (
      <p className="font-mono text-caption text-content-tertiary py-3 text-center">
        Repositioning, no passengers
      </p>
    )
  }
  const passengers = generateManifest(mission.id, mission.pax_count, mission.client_name)
  return (
    <div className="space-y-1.5">
      {passengers.map((p, i) => {
        const isLead = p.relation === 'Lead'
        return (
          <motion.div
            key={i}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: i * 0.04 }}
            className="flex items-center gap-3 px-3 py-2.5 rounded-lg"
            style={{
              background: isLead ? 'var(--sl-blue-faint)' : 'var(--sl-surface-hover)',
              border: `1px solid ${isLead ? 'var(--sl-blue-border)' : 'var(--sl-wire-dim)'}`,
            }}
          >
            <div
              className="w-7 h-7 rounded-full flex items-center justify-center text-label font-bold flex-shrink-0"
              style={{
                background: isLead ? 'var(--sl-blue-accent)' : 'rgb(var(--c-ink) / 0.07)',
                color: isLead ? 'var(--sl-blue)' : 'var(--sl-tx-3)',
              }}
            >
              {p.first[0]}{p.last[0]}
            </div>
            <div className="flex-1 min-w-0">
              <p
                className="font-sans text-sm leading-tight"
                style={{ color: isLead ? 'var(--sl-tx-1)' : 'var(--sl-tx-2)', fontWeight: isLead ? 600 : 400 }}
              >
                {p.first} {p.last}
              </p>
              <p className="font-mono text-label leading-tight mt-0.5" style={{ color: 'var(--sl-tx-2)' }}>
                DOB {fmtDob(p.dob)}
              </p>
            </div>
            <span
              className="font-mono text-label px-2 py-0.5 rounded flex-shrink-0"
              style={isLead
                ? { background: 'var(--sl-blue-accent)', color: 'var(--sl-blue)' }
                : { background: 'rgb(var(--c-ink) / 0.06)', color: 'var(--sl-tx-3)' }
              }
            >
              {p.relation}
            </span>
          </motion.div>
        )
      })}
    </div>
  )
}

export default function Dispatch() {
  const { activeCareer } = useCareerStore()
  const outTime = useSimStore(s => s.outTime)
  const { active: mission, nextLeg, queue, checkDispatchSigned, loadMissions } = useMissionStore()
  const { clockMode, timeFormat } = useSettingsStore()
  const [stops, setStops]               = useState<AirportInfo[]>([])
  const [dep, setDep]                   = useState<AirportInfo | null>(null)
  const [arr, setArr]                   = useState<AirportInfo | null>(null)
  const [altIcao, setAltIcao]           = useState<string | null>(null)
  const [routeWaypoints, setRouteWaypoints] = useState<RouteWaypoint[]>([])
  const [signed, setSigned]             = useState(false)
  const [signedAt, setSignedAt]         = useState<string | null>(null)
  const [pilotId, setPilotId]           = useState<string | null>(null)
  const [depFbo, setDepFbo]             = useState<string>('')
  const [arrFbo, setArrFbo]             = useState<string>('')
  const [savedDepFbo, setSavedDepFbo]   = useState<string | undefined>(undefined)
  const [savedArrFbo, setSavedArrFbo]   = useState<string | undefined>(undefined)
  const [savedTail, setSavedTail]       = useState<string | null>(null)
  const [advisories, setAdvisories]     = useState<SigmetData[]>([])
  const [preferredFbos, setPreferredFbos] = useState<Record<string, string>>({})
  const [ownedFboMap, setOwnedFboMap]   = useState<Record<string, string>>({})
  const [allTails, setAllTails]         = useState<FleetTail[]>([])
  const [selectedTail, setSelectedTail] = useState<string | null>(null)
  const [tailsLoading, setTailsLoading] = useState(false)
  const [tailsExpanded, setTailsExpanded] = useState(false)
  const [savedLoaded, setSavedLoaded] = useState(false)
  const [ofpTimes, setOfpTimes] = useState<{ enroute: number; blockTime?: number; schedOut?: number | null } | null>(null)
  const [tailDistances, setTailDistances] = useState<Record<string, number>>({})
  const [fleetIcao, setFleetIcao] = useState<Record<string, string>>({})
  const [tailBaseInfo, setTailBaseInfo]   = useState<Record<string, { city: string; state: string }>>({})

  useEffect(() => {
    if (!activeCareer) return
    ;(window.skylife.company as unknown as { list: () => Promise<{ id: string; fleet?: { type: string; icao: string }[]; preferredFbos?: Record<string, string>; ownedFbos?: { icao: string; name: string }[] }[]> })
      .list().then(companies => {
        const co = companies.find(c => c.id === activeCareer.company_id)
        setPreferredFbos(co?.preferredFbos ?? {})
        setFleetIcao(Object.fromEntries((co?.fleet ?? []).map(f => [f.type, f.icao])))
        const ownedMap: Record<string, string> = {}
        for (const fb of co?.ownedFbos ?? []) ownedMap[fb.icao] = fb.name
        setOwnedFboMap(ownedMap)
      })
  }, [activeCareer?.company_id])

  useEffect(() => {
    if (!mission || !activeCareer) return
    setSavedLoaded(false)
    const idents = [mission.departure_icao, mission.fuel_stop_icao, mission.arrival_icao].filter(Boolean) as string[]
    Promise.all([
      ...idents.map(id => window.skylife.airportInfo(id)),
      window.skylife.settings.get('simbriefId', activeCareer.id),
      window.skylife.settings.get(`dispatch_signed_${mission.id}`, activeCareer.id),
      window.skylife.settings.get(`dispatch_tail_${mission.id}`, activeCareer.id),
      window.skylife.settings.get(`dispatch_dep_fbo_${mission.id}`, activeCareer.id),
      window.skylife.settings.get(`dispatch_arr_fbo_${mission.id}`, activeCareer.id),
    ]).then(res => {
      const airports = (res.slice(0, idents.length) as (AirportInfo | null)[]).filter(Boolean) as AirportInfo[]
      setStops(airports); setDep(airports[0] ?? null); setArr(airports[airports.length - 1] ?? null)
      setPilotId(res[idents.length] as string | null)
      const sig = res[idents.length + 1] as string | null
      if (sig) { setSigned(true); setSignedAt(sig) }
      setSavedTail((res[idents.length + 2] as string | null) ?? null)
      setSavedDepFbo((res[idents.length + 3] as string | null) ?? undefined)
      setSavedArrFbo((res[idents.length + 4] as string | null) ?? undefined)
      setSavedLoaded(true)
    })
  }, [mission?.id, mission?.arrival_icao, mission?.departure_icao, activeCareer?.id])

  useEffect(() => {
    if (!mission || !activeCareer || !savedLoaded) return
    setTailsLoading(true)
    window.skylife.fleet.list(activeCareer.id).then((res) => {
      const tails = res as FleetTail[]
      const typed = tails.filter(t => t.aircraft_type === mission.aircraft_type)
      setAllTails(typed)
      const autoTail = savedTail && typed.some(t => t.tail_number === savedTail && t.status === 'available') ? savedTail : null
      setSelectedTail(autoTail)
      setTailsLoading(false)
    })
  }, [mission?.id, activeCareer?.id, savedTail, savedLoaded])

  useEffect(() => {
    if (!dep || !mission || allTails.length === 0) return
    const otherBases = [...new Set(
      allTails
        .filter(t => t.current_base !== mission.departure_icao)
        .map(t => t.current_base)
    )]
    if (otherBases.length === 0) { setTailDistances({}); setTailBaseInfo({}); return }
    Promise.all(
      otherBases.map(base =>
        (window.skylife.airportInfo(base) as Promise<{
          latitude_deg?: number; longitude_deg?: number
          municipality?: string; iso_region?: string
        } | null>)
          .then(info => ({ base, info }))
          .catch(() => ({ base, info: null }))
      )
    ).then(results => {
      const dists: Record<string, number> = {}
      const locs:  Record<string, { city: string; state: string }> = {}
      for (const { base, info } of results) {
        if (!info) continue
        if (info.latitude_deg != null && info.longitude_deg != null)
          dists[base] = Math.round(haversineNm(dep.latitude_deg, dep.longitude_deg, info.latitude_deg, info.longitude_deg))
        locs[base] = {
          city:  info.municipality ?? '',
          state: info.iso_region?.split('-')[1] ?? '',
        }
      }
      setTailDistances(dists)
      setTailBaseInfo(locs)
    })
  }, [allTails, dep, mission?.departure_icao])

  const persistTail = useCallback(async (tail: string) => {
    if (!mission || !activeCareer) return
    setSelectedTail(tail)
    await Promise.all([
      (window.skylife.missions as unknown as { setTail: (mId: number, tail: string, cId: number) => Promise<unknown> })
        .setTail(mission.id, tail, activeCareer.id),
      window.skylife.settings.set(`dispatch_tail_${mission.id}`, tail, activeCareer.id),
    ])
    await loadMissions(activeCareer.id)
  }, [mission, activeCareer, loadMissions])

  const persistDepFbo = useCallback((name: string) => {
    setDepFbo(name); setSavedDepFbo(name)
    if (mission && activeCareer) window.skylife.settings.set(`dispatch_dep_fbo_${mission.id}`, name, activeCareer.id)
  }, [mission, activeCareer])

  const persistArrFbo = useCallback((name: string) => {
    setArrFbo(name); setSavedArrFbo(name)
    if (mission && activeCareer) window.skylife.settings.set(`dispatch_arr_fbo_${mission.id}`, name, activeCareer.id)
  }, [mission, activeCareer])

  const handleOFPLoaded = (ofp: SimbriefOFP) => {
    if (ofp.waypoints?.length > 2) setRouteWaypoints(ofp.waypoints)
    if (ofp.alternate?.icao) setAltIcao(ofp.alternate.icao)
    setOfpTimes({ enroute: ofp.times.enroute, blockTime: ofp.times.blockTime, schedOut: ofp.times.schedOut })
  }

  const handleSign = async () => {
    if (!mission || !activeCareer) return
    if (selectedTail) {
      await (window.skylife.missions as unknown as { setTail: (mId: number, tail: string, cId: number) => Promise<unknown> })
        .setTail(mission.id, selectedTail, activeCareer.id)
    }
    const ts = new Date().toISOString()
    await window.skylife.settings.set(`dispatch_signed_${mission.id}`, ts, activeCareer.id)
    setSigned(true); setSignedAt(ts)
    if (activeCareer?.id) checkDispatchSigned(activeCareer.id)
  }

  if (!mission) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-5 text-center p-8">
        <div
          className="w-16 h-16 rounded-xl flex items-center justify-center"
          style={{ background: 'var(--sl-blue-faint)', border: '1px solid var(--sl-blue-border)' }}
        >
          <FileText size={26} style={{ color: 'var(--sl-blue)', opacity: 0.6 }} />
        </div>
        <div>
          <p className="font-display font-semibold text-sm text-content-secondary mb-1">No active trip</p>
          <p className="font-mono text-caption text-content-tertiary">Accept a trip on Operations to begin dispatch</p>
        </div>
      </div>
    )
  }

  const isIntl = dep && arr && dep.iso_country !== arr.iso_country
  const customs = customsStatus(mission, dep?.iso_country, arr?.iso_country)
  const blockMin = ofpTimes?.blockTime != null && ofpTimes.blockTime > 0
    ? Math.round(ofpTimes.blockTime / 60)
    : mission.estimated_block_time_min
  const etaStr = (() => {
    if (ofpTimes?.schedOut) {
      const eta = new Date((outTime ? Date.parse(outTime) : ofpTimes.schedOut * 1000) + (ofpTimes.enroute ?? 0) * 1000)
      return fmtDateTime(eta.toISOString(), clockMode, timeFormat)
    }
    if (blockMin == null) return 'None'
    const eta = new Date((outTime ? Date.parse(outTime) : Math.max(Date.now(), Date.parse(mission.dep_window_start ?? "") || 0)) + blockMin * 60000)
    return fmtDateTime(eta.toISOString(), clockMode, timeFormat)
  })()
  const depStr = ofpTimes?.schedOut
    ? fmtDateTime(new Date(ofpTimes.schedOut * 1000).toISOString(), clockMode, timeFormat)
    : null
  const missionBadge = MISSION_BADGE[mission.mission_type] ?? 'badge badge-ghost'

  const statusDot  = (s: FleetTail['status']) => s === 'available' ? 'var(--sl-green)' : s === 'maintenance' ? 'var(--sl-amber)' : s === 'aog' ? 'var(--sl-red)' : 'var(--sl-tx-4)'
  const statusText = (t: FleetTail) => t.status === 'available' ? 'Available' : t.status === 'maintenance' ? 'Maintenance' : t.status === 'aog' ? `AOG${t.aog_reason ? `: ${t.aog_reason}` : ''}` : 'In Flight'
  const statusColor = (s: FleetTail['status']) => s === 'available' ? 'var(--sl-green)' : s === 'maintenance' ? 'var(--sl-amber)' : s === 'aog' ? 'var(--sl-red)' : 'var(--sl-tx-4)'
  const availFirst = (a: FleetTail, b: FleetTail) =>
    (a.status === 'available' ? 0 : 1) - (b.status === 'available' ? 0 : 1)
  const tailsAtDep = [...allTails]
    .filter(t => t.current_base === mission.departure_icao)
    .sort(availFirst)
  const tailsElsewhere = [...allTails]
    .filter(t => t.current_base !== mission.departure_icao)
    .sort((a, b) => {
      const da = tailDistances[a.current_base] ?? 99999
      const db = tailDistances[b.current_base] ?? 99999
      return da !== db ? da - db : availFirst(a, b)
    })

  return (
    <div className="h-full overflow-auto tabular-nums" style={{ background: 'var(--sl-surface-base)' }}>
      <div className="p-6 grid gap-6 items-start" style={{ gridTemplateColumns: 'minmax(0,1fr) 400px' }}>
        <div className="space-y-4 min-w-0">

        <motion.div {...slide(0)} className="tile overflow-hidden">

          <div
            className="flex items-center justify-between px-5 py-3"
            style={{ borderBottom: '1px solid var(--sl-wire-dim)' }}
          >
            <div className="flex items-center gap-2.5">
              <span className={missionBadge}>{missionLabel(mission.mission_type)}</span>
              <span className="font-sans text-caption text-content-tertiary">{activeCareer?.company_name}</span>
              {selectedTail && (
                <>
                  <span className="font-mono text-caption font-semibold" style={{ color: 'var(--sl-blue)' }}>
                    {selectedTail}
                  </span>
                </>
              )}
            </div>
            <p className="font-mono text-label text-content-ghost">
              {new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
            </p>
          </div>

          <div className="grid items-start px-6 pt-6 pb-4 gap-0" style={{ gridTemplateColumns: '1fr auto 1fr' }}>

            <div>
              <p className="label-section mb-2.5"><MapPin size={9} /> Departure</p>
              <p
                className="leading-none"
                style={{ fontSize: '3.5rem', color: 'var(--sl-tx-1)', fontStretch: 'var(--sl-stretch)', fontWeight: 'var(--sl-display-weight)' }}
              >
                {mission.departure_icao}
              </p>
              <p className="font-sans text-sm font-semibold text-content-primary mt-2 truncate">{dep?.name ?? 'None'}</p>
              <p className="font-mono text-caption text-content-secondary mt-0.5">
                {[dep?.municipality, dep?.iso_region?.split('-')[1]].filter(Boolean).join(', ')}
                {dep?.elevation_ft != null ? `, elevation ${dep.elevation_ft} ft` : ''}
              </p>
              <FboSelector
                icao={mission.departure_icao}
                preferred={preferredFbos[mission.departure_icao]}
                ownedFbo={ownedFboMap[mission.departure_icao]}
                initialValue={savedDepFbo}
                onSelect={setDepFbo}
                onUserSelect={persistDepFbo}
              />
            </div>

            <div className="flex items-center gap-0 px-6 self-start mt-10">
              <div className="h-px w-16" style={{ background: 'var(--sl-wire-base)' }} />
              <div
                className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
                style={{ background: 'var(--sl-blue-faint)', border: '1px solid var(--sl-blue-border)' }}
              >
                <Plane size={15} style={{ color: 'var(--sl-blue)' }} />
              </div>
              <div className="h-px w-16" style={{ background: 'var(--sl-wire-base)' }} />
            </div>

            <div className="text-right">
              <p className="label-section mb-2.5 justify-end"><Navigation size={9} /> Destination</p>
              <p
                className="leading-none"
                style={{ fontSize: '3.5rem', color: 'var(--sl-tx-1)', fontStretch: 'var(--sl-stretch)', fontWeight: 'var(--sl-display-weight)' }}
              >
                {mission.arrival_icao}
              </p>
              <p className="font-sans text-sm font-semibold text-content-primary mt-2 truncate">{arr?.name ?? 'None'}</p>
              <p className="font-mono text-caption text-content-secondary mt-0.5">
                {[arr?.municipality, arr?.iso_region?.split('-')[1]].filter(Boolean).join(', ')}
                {arr?.elevation_ft != null ? `, elevation ${arr.elevation_ft} ft` : ''}
              </p>
              <FboSelector
                icao={mission.arrival_icao}
                align="right"
                preferred={preferredFbos[mission.arrival_icao]}
                ownedFbo={ownedFboMap[mission.arrival_icao]}
                initialValue={savedArrFbo}
                onSelect={setArrFbo}
                onUserSelect={persistArrFbo}
                lockToOwned={mission.is_empty_leg === 1}
              />
            </div>
          </div>

          <div className="grid grid-cols-4" style={{ borderTop: '1px solid var(--sl-wire-dim)' }}>
            {[
              { icon: Navigation, label: 'Distance',   value: `${mission.estimated_dist_nm} NM` },
              { icon: Clock, label: ofpTimes ? 'Block (OFP)' : 'Est. Block', value: fmtMin(blockMin) },
              { icon: Clock, label: depStr ? 'Dep (OFP)' : `ETA (${clockLabel(clockMode)})`, value: depStr ?? etaStr },
              { icon: Users,      label: mission.pax_count > 0 ? `${mission.pax_count} Pax` : 'Cargo / Repo', value: mission.client_name ?? (mission.pax_count === 0 ? 'No passengers' : `${mission.pax_count} passenger${mission.pax_count !== 1 ? 's' : ''}`) },
            ].map((cell, i) => (
              <div
                key={cell.label}
                className="px-5 py-3.5"
                style={{ borderRight: i < 3 ? '1px solid var(--sl-wire-dim)' : undefined }}
              >
                <p className="label-section mb-1.5"><cell.icon size={8}/> {cell.label}</p>
                <p className="font-mono font-bold text-data-sm text-content-primary">{cell.value}</p>
              </div>
            ))}
          </div>

          {(customs.tone !== 'muted' || signed) && <div
            className="flex items-center gap-3 px-5 py-2.5 flex-wrap"
            style={{ borderTop: '1px solid var(--sl-wire-dim)' }}
          >
            {customs.tone !== 'muted' && (
              <span className={`badge ${customs.tone === 'warn' ? 'badge-amber' : 'badge-green'} flex items-center gap-1`}>
                {customs.tone === 'warn' ? <Globe size={9} /> : <CheckCircle size={9} />} {customs.text}
              </span>
            )}
            {signed && (
              <span className="badge badge-green flex items-center gap-1.5 ml-auto">
                <CheckCircle size={9} /> Release signed by {activeCareer?.pilot_name}
              </span>
            )}
          </div>}
        </motion.div>

        <motion.div {...slide(0.04)} className="tile overflow-hidden">
          <button
            onClick={() => setTailsExpanded(e => !e)}
            className="w-full flex items-center justify-between px-5 py-3 text-left"
            style={{ borderBottom: tailsExpanded ? '1px solid var(--sl-wire-dim)' : undefined }}
          >
            <div className="flex items-center gap-2.5">
              <p className="label-section"><Plane size={9} /> Aircraft Selection</p>
              <span className="font-mono text-caption text-content-ghost">{mission.aircraft_type}</span>
            </div>
            <div className="flex items-center gap-2.5">
              {selectedTail ? (
                <span
                  className="font-mono text-caption font-bold px-2.5 py-1 rounded"
                  style={{ background: 'var(--sl-blue-faint)', border: '1px solid var(--sl-blue-border)', color: 'var(--sl-blue)' }}
                >
                  {selectedTail}
                </span>
              ) : savedLoaded && !tailsLoading && allTails.length > 0 && (
                <span className="badge badge-red"><AlertTriangle size={10} /> Select aircraft</span>
              )}
              <ChevronDown
                size={13}
                className="transition-transform duration-200"
                style={{ color: 'var(--sl-tx-4)', transform: tailsExpanded ? 'rotate(180deg)' : 'rotate(0deg)' }}
              />
            </div>
          </button>

          {tailsExpanded && (
            tailsLoading ? (
              <div className="px-5 py-4 flex items-center gap-3 font-mono text-caption text-content-tertiary">
                <Loader2 size={12} className="animate-spin" /> Loading available aircraft…
              </div>
            ) : allTails.length === 0 ? (
              <div className="px-5 py-5 flex items-center gap-3 font-sans text-sm" style={{ color: 'var(--sl-amber)' }}>
                <AlertTriangle size={14} /> No {mission.aircraft_type} aircraft in fleet
              </div>
            ) : (
              <div className="p-3 space-y-3 max-h-[340px] overflow-y-auto">

                {tailsAtDep.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="label-section px-2" style={{ color: 'var(--sl-tx-2)' }}>Aircraft at {mission.departure_icao}</p>
                    {tailsAtDep.map(t => {
                      const canSelect = t.status === 'available'
                      const isSelected = selectedTail === t.tail_number
                      return (
                        <button
                          key={t.tail_number}
                          disabled={!canSelect}
                          onClick={() => persistTail(t.tail_number)}
                          className="w-full flex items-center gap-4 px-4 py-3 rounded-lg text-left transition-all focus:outline-none"
                          style={{
                            background: isSelected ? 'var(--sl-blue-faint)' : canSelect ? 'var(--sl-surface-overlay)' : 'rgb(var(--c-ink) / 0.015)',
                            border: `1px solid ${isSelected ? 'var(--sl-blue-border)' : canSelect ? 'var(--sl-wire-base)' : 'var(--sl-wire-dim)'}`,
                            opacity: canSelect ? 1 : 0.35,
                            cursor: canSelect ? 'pointer' : 'not-allowed',
                          }}
                        >
                          <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: statusDot(t.status) }} />
                          <p className="font-mono font-bold" style={{ fontSize: '0.9375rem', color: isSelected ? 'var(--sl-blue)' : 'var(--sl-tx-1)', letterSpacing: '-0.01em' }}>
                            {t.tail_number}
                          </p>
                          <div className="ml-auto flex items-center gap-3 flex-shrink-0">
                            <span className="font-sans text-sm font-medium" style={{ color: statusColor(t.status) }}>{statusText(t)}</span>
                            <span className="font-mono text-caption text-content-tertiary px-2 py-0.5 rounded" style={{ background: 'rgb(var(--c-ink) / 0.04)', border: '1px solid var(--sl-wire-dim)' }}>
                              {t.total_hours.toFixed(0)}h airframe
                            </span>
                            {isSelected && <CheckCircle size={14} style={{ color: 'var(--sl-blue)' }} />}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                )}

                {tailsElsewhere.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="label-section px-2" style={{ color: 'var(--sl-tx-2)' }}>Other Aircraft</p>
                    {tailsElsewhere.map(t => {
                      const canSelect = t.status === 'available'
                      const isSelected = selectedTail === t.tail_number
                      const distNm  = tailDistances[t.current_base]
                      const locInfo = tailBaseInfo[t.current_base]
                      const locLabel = (() => {
                        const nm   = distNm != null ? `${distNm}nm away` : null
                        const city = locInfo?.city && locInfo?.state ? `${locInfo.city}, ${locInfo.state}` : (locInfo?.city || locInfo?.state || t.current_base)
                        return nm ? `${nm} at ${t.current_base}, ${city}` : t.current_base
                      })()
                      return (
                        <button
                          key={t.tail_number}
                          disabled={!canSelect}
                          onClick={() => persistTail(t.tail_number)}
                          className="w-full flex items-center gap-4 px-4 py-3 rounded-lg text-left transition-all focus:outline-none"
                          style={{
                            background: isSelected ? 'var(--sl-blue-faint)' : canSelect ? 'var(--sl-surface-overlay)' : 'rgb(var(--c-ink) / 0.015)',
                            border: `1px solid ${isSelected ? 'var(--sl-blue-border)' : canSelect ? 'var(--sl-wire-base)' : 'var(--sl-wire-dim)'}`,
                            opacity: canSelect ? 1 : 0.35,
                            cursor: canSelect ? 'pointer' : 'not-allowed',
                          }}
                        >
                          <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: statusDot(t.status) }} />
                          <p className="font-mono font-bold" style={{ fontSize: '0.9375rem', color: isSelected ? 'var(--sl-blue)' : 'var(--sl-tx-1)', letterSpacing: '-0.01em' }}>
                            {t.tail_number}
                          </p>
                          <span className="font-mono text-caption" style={{ color: 'var(--sl-tx-2)' }}>
                            {locLabel}
                          </span>
                          <div className="ml-auto flex items-center gap-3 flex-shrink-0">
                            <span className="font-sans text-sm font-medium" style={{ color: statusColor(t.status) }}>{statusText(t)}</span>
                            <span className="font-mono text-caption text-content-tertiary px-2 py-0.5 rounded" style={{ background: 'rgb(var(--c-ink) / 0.04)', border: '1px solid var(--sl-wire-dim)' }}>
                              {t.total_hours.toFixed(0)}h airframe
                            </span>
                            {isSelected && <CheckCircle size={14} style={{ color: 'var(--sl-blue)' }} />}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                )}

              </div>
            )
          )}
        </motion.div>

        {nextLeg && queue.length < 2 && (
          <motion.div {...slide(0.06)} className="tile px-5 py-3.5 flex items-center gap-4">
            <div className="flex items-center gap-2 flex-shrink-0">
              <Navigation2 size={12} style={{ color: 'var(--sl-blue)', opacity: 0.5 }} />
              <p className="label-section">
                {mission.is_empty_leg ? 'Revenue flight after repositioning' : 'Continuing leg'}
              </p>
            </div>
            <div className="h-4 w-px flex-shrink-0" style={{ background: 'var(--sl-wire-base)' }} />
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <span className="font-mono font-bold text-data-xl text-content-tertiary">{nextLeg.departure_icao}</span>
              <div className="flex items-center gap-1" style={{ color: 'var(--sl-tx-4)' }}>
                <div className="h-px w-3" style={{ background: 'var(--sl-wire-dim)' }} />
                <Plane size={10} style={{ opacity: 0.4 }} />
                <div className="h-px w-3" style={{ background: 'var(--sl-wire-dim)' }} />
              </div>
              <span className="font-mono font-bold text-data-xl text-content-tertiary">{nextLeg.arrival_icao}</span>
              {nextLeg.estimated_dist_nm != null && (
                <span className="font-mono text-caption text-content-ghost ml-2">{nextLeg.estimated_dist_nm} NM</span>
              )}
              {nextLeg.estimated_block_time_min != null && (
                <>
                  <span className="font-mono text-caption text-content-ghost">{fmtMin(nextLeg.estimated_block_time_min)}</span>
                </>
              )}
              {nextLeg.pax_count > 0 && (
                <>
                  <span className="font-mono text-caption text-content-ghost flex items-center gap-1"><Users size={9} />{nextLeg.pax_count} pax</span>
                </>
              )}
            </div>
            <span className={MISSION_BADGE[nextLeg.mission_type] ?? 'badge badge-ghost'}>
              {missionLabel(nextLeg.mission_type)}
            </span>
          </motion.div>
        )}

        <TripOverview />

        {isIntl && mission.requires_customs_stop === 1 && (
          <motion.div {...slide(0.08)}>
            <CustomsStopPanel mission={mission} arrInfo={arr} onSplit={() => activeCareer && loadMissions(activeCareer.id)} />
          </motion.div>
        )}

            <motion.div {...slide(0.12)} className="tile p-5 space-y-5">
              <p className="label-section"><Cloud size={9} /> Weather briefing</p>
              <div className={`grid gap-6 ${mission.fuel_stop_icao ? 'grid-cols-3' : 'grid-cols-2'}`}>
                <WeatherCard icao={mission.departure_icao} lat={dep?.latitude_deg} lon={dep?.longitude_deg} label="Departure" />
                {mission.fuel_stop_icao && (
                  <WeatherCard
                    icao={mission.fuel_stop_icao}
                    lat={stops.find(s => s.ident === mission.fuel_stop_icao)?.latitude_deg}
                    lon={stops.find(s => s.ident === mission.fuel_stop_icao)?.longitude_deg}
                    label="Fuel Stop"
                  />
                )}
                <WeatherCard icao={mission.arrival_icao} lat={arr?.latitude_deg} lon={arr?.longitude_deg} label="Destination" />
              </div>
              {altIcao && (
                <div className="pt-4" style={{ borderTop: '1px solid var(--sl-wire-dim)' }}>
                  <WeatherCard icao={altIcao} label="Alternate" compact />
                </div>
              )}
              <SigmetPanel dep={dep} arr={arr} onData={setAdvisories} />
            </motion.div>

            <motion.div {...slide(0.16)} className="tile p-5 space-y-4">
              <p className="label-section"><FileText size={9} /> Flight plan and OFP</p>
              <OFPPanel mission={mission} aircraftIcao={fleetIcao[mission.aircraft_type]} pilotId={pilotId} careerId={activeCareer?.id ?? 0} onOFPLoaded={handleOFPLoaded} />
            </motion.div>
        </div>

          <div className="space-y-4 min-w-0">
        {stops.length >= 2 && (
          <motion.div
            {...slide(0.1)}
            className="tile overflow-hidden"
          >
            <RouteMap stops={stops} waypoints={routeWaypoints} advisories={advisories} />
          </motion.div>
        )}


            <motion.div {...slide(0.13)} className="tile p-4 space-y-0">
              <p className="label-section mb-3"><Scale size={9} /> Flight summary</p>
              {[
                ['Type', missionLabel(mission.mission_type)],
                ['Aircraft', mission.aircraft_type],
                ['Tail', selectedTail ?? mission.tail_number ?? 'None'],
                ['Distance', `${mission.estimated_dist_nm} NM`],
                ['Est. block', fmtMin(mission.estimated_block_time_min)],
                ['Requested departure', windowText(mission, clockMode, timeFormat)],
                ['ETA', etaStr],
                ...(mission.fuel_stop_icao ? [['Fuel stop', mission.fuel_stop_icao]] : [] as [string, string][]),
                [`${mission.departure_icao} FBO`, depFbo || 'None'],
                [`${mission.arrival_icao} FBO`, arrFbo || 'None'],
              ].map(([k, v]) => (
                <div
                  key={k}
                  className="flex items-center justify-between py-2.5"
                  style={{ borderBottom: '1px solid var(--sl-wire-dim)' }}
                >
                  <span className="font-sans text-caption text-content-tertiary">{k}</span>
                  <span className="font-mono text-caption font-semibold text-content-primary text-right">{v}</span>
                </div>
              ))}
            </motion.div>

            <motion.div {...slide(0.16)} className="tile p-4 space-y-3">
              <div className="flex items-center justify-between">
                <p className="label-section"><Users size={9} /> Passengers</p>
                <span className="font-mono text-label text-content-ghost">{mission.pax_count} pax</span>
              </div>
              <PaxManifest mission={mission} />
            </motion.div>

            <motion.div
              {...slide(0.19)}
              className="tile p-4 space-y-4 transition-all duration-300"
              style={signed ? { borderColor: 'var(--sl-green-border)' } : undefined}
            >
              <p className="label-section"><CheckCircle size={9} /> Dispatch release</p>

              <div
                className="rounded-lg px-4 py-3.5"
                style={{ background: 'var(--sl-surface-hover)', border: '1px solid var(--sl-wire-dim)' }}
              >
                <p
                  className="font-sans text-caption leading-relaxed"
                  style={{ color: 'var(--sl-tx-3)', fontStyle: 'italic' }}
                >
                  "I certify that I have reviewed this dispatch release, the weather briefing, applicable NOTAMs,
                  and that this flight can be conducted safely in accordance with applicable regulations and
                  company operations specifications."
                </p>
              </div>

              {!signed ? (
                selectedTail ? (
                  <motion.button
                    onClick={handleSign}
                    className="w-full btn-primary btn-lg"
                  >
                    <CheckCircle size={16} /> Sign the release
                  </motion.button>
                ) : (
                  <div
                    className="w-full flex items-center justify-center gap-2 font-sans text-sm font-semibold py-3.5 rounded-lg cursor-not-allowed"
                    style={{ background: 'var(--sl-surface-hover)', border: '1px solid var(--sl-wire-dim)', color: 'var(--sl-tx-4)' }}
                  >
                    <AlertTriangle size={14} /> Select an aircraft to continue
                  </div>
                )
              ) : (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="rounded-lg px-4 py-4 flex items-start gap-3"
                  style={{ background: 'var(--sl-green-faint)', border: '1px solid var(--sl-green-border)' }}
                >
                  <CheckCircle size={17} className="flex-shrink-0 mt-0.5" style={{ color: 'var(--sl-green)' }} />
                  <div>
                    <p className="font-sans text-sm font-bold" style={{ color: 'var(--sl-green)' }}>Cleared to depart</p>
                    <p className="font-sans text-caption text-content-secondary mt-0.5">
                      {activeCareer?.pilot_name}, {activeCareer?.rank}
                    </p>
                    <p className="font-mono text-label text-content-ghost mt-1">
                      {signedAt ? fmtClock(signedAt, clockMode, timeFormat) : ''}
                    </p>
                  </div>
                </motion.div>
              )}
            </motion.div>
          </div>
      </div>
    </div>
  )
}
