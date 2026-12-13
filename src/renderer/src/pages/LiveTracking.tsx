import React, { useEffect, useState, useRef } from 'react'
import { MapContainer, Marker, Polyline, useMap } from 'react-leaflet'
import { planLine } from '../utils/planLine'
import BaseTiles from '../components/BaseTiles'
import { useLegData } from '../components/opsData'
import { ArrivalField, FboPopout, Weather } from './Dashboard'
import { DepartureWindow, LandingSummary } from '../components/OpsParts'
import { useNavigate } from 'react-router-dom'
import L from 'leaflet'
import { ArrowRight, Flag, Loader2 } from 'lucide-react'
import { useCareerStore } from '../store/careerStore'
import { useMissionStore } from '../store/missionStore'
import { useSettingsStore, useClock, fmtClock } from '../store/settingsStore'
import type { FlightStageDetail as FlightStage, LogbookEntry } from '../types'

type Waypoint = { lat: number; lon: number; type?: string }

interface FlightState {
  simType: 'msfs'|'xplane'|null; connected: boolean
  lat: number; lon: number; altFt: number; headingTrue: number
  groundspeedKt: number; iasKt: number; vsFpm: number
  onGround: boolean; enginesRunning: boolean; parkingBrake: boolean
  stage: FlightStage
  outTime: string|null; offTime: string|null; onTime: string|null; inTime: string|null
  trackPoints: [number,number][]; flightTimeMin: number; blockTimeMin: number
  landingVsFpm: number|null; landingGForce: number|null; simGuardWarning: string|null
}

const STAGE_LABEL: Record<FlightStage, string> = {
  parked: 'Parked', taxi_out: 'Taxi out', takeoff: 'Takeoff', climb: 'Climb', cruise: 'Cruise',
  descent: 'Descent', approach: 'Approach', landing: 'Landing', taxi_in: 'Taxi in', arrived: 'Arrived',
}

function fmtMin(m: number) {
  if (m <= 0) return '---'
  return `${Math.floor(m/60)}h ${(m%60).toString().padStart(2,'0')}m`
}

function makeAircraftIcon(heading: number) {
  return L.divIcon({
    className: '',
    html: `<svg width="34" height="34" viewBox="0 0 24 24" style="transform:rotate(${heading}deg)"><path d="M12 2L8 15H4l2 2 6-2 6 2 2-2h-4L12 2z" fill="var(--sl-tx-1)" stroke="var(--sl-surface-raised)" stroke-width="1"/></svg>`,
    iconSize: [34,34], iconAnchor: [17,17],
  })
}

function MapFollower({ lat, lon }: { lat:number; lon:number }) {
  const map = useMap()
  useEffect(() => {
    if (lat || lon) map.setView([lat,lon], map.getZoom(), { animate:true, duration:1 })
  }, [lat, lon, map])
  return null
}

function TrackingMap({ state, route }: { state: FlightState; route: [number,number][] }) {
  const hasPos = typeof state?.lat === 'number' && typeof state?.lon === 'number' && isFinite(state.lat) && isFinite(state.lon) && (state.lat !== 0 || state.lon !== 0)
  const icon = React.useMemo(() => makeAircraftIcon(state?.headingTrue ?? 0), [state?.headingTrue])

  const validTrackPoints = React.useMemo(() => {
    if (!Array.isArray(state?.trackPoints)) return []
    return state.trackPoints
      .filter(p => Array.isArray(p) && p.length >= 2 && typeof p[0] === 'number' && typeof p[1] === 'number' && isFinite(p[0]) && isFinite(p[1]) && (p[0] !== 0 || p[1] !== 0))
      .map(p => [p[0], p[1]] as [number, number])
  }, [state?.trackPoints])

  if (!hasPos) return <div className="live-wait"><p className="ops-muted">Waiting for position data</p></div>

  return (
    <>
    <MapContainer center={[state.lat, state.lon]} zoom={11} style={{ height: '100%', width: '100%' }} zoomControl={true} attributionControl={false}>
      <BaseTiles />
      <MapFollower lat={state.lat} lon={state.lon}/>
      {route.length > 0 && <Polyline positions={route} pathOptions={{ color: 'var(--sl-tx-2)', weight: 2, dashArray: '6 6' }}/>}
      {validTrackPoints.length > 1 && (
        <Polyline positions={validTrackPoints} pathOptions={{ color: 'var(--sl-blue)', weight: 3 }}/>
      )}
      <Marker position={[state.lat, state.lon]} icon={icon}/>
    </MapContainer>
    {route.length > 0 && <p className="live-legend">Dashed: SimBrief plan. Solid: flown.</p>}
    </>
  )
}

const Figure = ({ label, value, unit }: { label: string; value: string; unit?: string }) => (
  <div>
    <dt>{label}</dt>
    <dd>{value}{unit && <small>{unit}</small>}</dd>
  </div>
)

const Fit = ({ children }: { children: string }) => (
  <svg aria-label={children} role="img"><text x="0" y="50%" dominantBaseline="central" textLength="100%" lengthAdjust="spacingAndGlyphs">{children}</text></svg>
)

function Dialog({ title, text, onClose, children }: { title: string; text: string; onClose?: () => void; children: React.ReactNode }) {
  return (
    <div className="tr-scrim" onClick={onClose}>
      <div className="tr" role="dialog" aria-modal="true" aria-label={title} style={{ width: 'min(440px, 100%)', height: 'auto' }} onClick={e => e.stopPropagation()}>
        <div className="tr-bar"><h2>{title}</h2></div>
        <p className="ops-muted" style={{ padding: '1rem 1.3rem' }}>{text}</p>
        <div className="tr-foot">{children}</div>
      </div>
    </div>
  )
}

export default function LiveTracking() {
  const { activeCareer, loadCareers, refreshActive, loadLastEntry } = useCareerStore()
  const { active: mission, loadMissions } = useMissionStore()
  const { clockMode, timeFormat } = useSettingsStore()
  const clock = useClock(1000).text
  const navigate = useNavigate()
  const [simState, setSimState] = useState<FlightState|null>(null)
  const [completing, setCompleting] = useState(false)
  const [confirmLog, setConfirmLog] = useState(false)
  const [score, setScore] = useState<Pick<LogbookEntry, 'client_name' | 'client_rating' | 'punctuality_score'> | null>(null)
  const [completeError, setCompleteError] = useState<string|null>(null)
  const [showResetConfirm, setShowResetConfirm] = useState(false)
  const [rankUp, setRankUp] = useState<string|null>(null)
  const cleanupRef = useRef<(()=>void)|null>(null)
  const [fboOpen, setFboOpen] = useState(false)
  const { airports, wx, runways } = useLegData(mission, mission ? [mission.departure_icao, mission.arrival_icao] : [], 600_000)
  const arrival = mission ? airports[mission.arrival_icao] : undefined

  useEffect(() => { if (activeCareer) loadMissions(activeCareer.id) }, [activeCareer?.id])

  const [route, setRoute] = useState<Waypoint[]>([])
  useEffect(() => {
    setRoute([])
    if (!mission || !activeCareer) return
    let stale = false
    window.skylife.settings.get(`ofp_${mission.id}`, activeCareer.id).then(json => {
      if (stale || !json) return
      try {
        const ofp = JSON.parse(json) as { origin?: { icao?: string }; destination?: { icao?: string }; waypoints?: Waypoint[] }
        const same = (a: string | undefined, b: string) => a?.toUpperCase() === b.toUpperCase()
        if (!same(ofp.origin?.icao, mission.departure_icao) || !same(ofp.destination?.icao, mission.arrival_icao)) return
        if ((ofp.waypoints?.length ?? 0) > 2) setRoute(ofp.waypoints!)
      } catch { }
    })
    return () => { stale = true }
  }, [mission?.id, mission?.departure_icao, mission?.arrival_icao, activeCareer?.id])

  useEffect(() => {
    window.skylife.sim.getState().then(s => setSimState(s as FlightState))
    const unsub = window.skylife.sim.onStateUpdate((s) => setSimState(s as FlightState))
    cleanupRef.current = unsub
    return () => cleanupRef.current?.()
  }, [])

  const completeFlight = async () => {
    if (!activeCareer || !simState) return
    setCompleting(true)
    setCompleteError(null)
    try {
      const result = await window.skylife.sim.completeFlight(activeCareer.id, mission?.id ?? null) as { success?: boolean; rankUp?: string|null }
      try {
        const [state] = await Promise.all([
          window.skylife.sim.getState() as Promise<FlightState>,
          loadCareers(), refreshActive(), loadLastEntry(activeCareer.id), loadMissions(activeCareer.id),
        ])
        setSimState(state)
      } catch (e) {
        console.warn('Post-flight store update warning:', e)
      }
      if (result?.rankUp) setRankUp(result.rankUp)
      else navigate('/app/dashboard')
    } catch (err) {
      console.error('Failed to complete flight:', err)
      const msg = String((err as Error)?.message ?? '')
      setCompleteError(msg.includes('another career')
        ? msg.slice(msg.indexOf('This flight'))
        : 'Could not log this flight. Nothing was saved, so you can try again.')
    } finally {
      setCompleting(false)
    }
  }

  const at = (icao?: string) => { const a = icao ? airports[icao] : undefined; return a ? [a.latitude_deg, a.longitude_deg] as [number,number] : undefined }
  const { line } = planLine(route)
  const planned = line.length ? [at(mission?.departure_icao), ...line, at(mission?.arrival_icao)].filter(p => !!p) as [number,number][] : []
  const connected = simState?.connected ?? false
  const stage = simState?.stage ?? 'parked'
  const inflight = ['climb', 'cruise', 'descent', 'approach'].includes(stage)
  const canComplete = stage === 'arrived' && !!simState?.outTime && !(connected && simState.enginesRunning)
  useEffect(() => {
    setScore(null)
    if (!canComplete || !activeCareer) return
    let stale = false
    window.skylife.sim.previewDebrief?.(activeCareer.id, mission?.id ?? null)
      .then(r => { if (!stale) setScore(r) })
      .catch(e => console.warn('Debrief preview failed:', e))
    return () => { stale = true }
  }, [canComplete, mission?.id, activeCareer?.id])
  const live = connected ? simState : null
  const vs = (live && Math.round(live.vsFpm)) || 0
  const toGoNm = live && arrival && (live.lat || live.lon) ? L.latLng(live.lat, live.lon).distanceTo([arrival.latitude_deg, arrival.longitude_deg]) / 1852 : null
  const toGoMin = toGoNm != null && !live!.onGround && live!.groundspeedKt > 60 ? Math.round(toGoNm / live!.groundspeedKt * 60) : null
  const time = (iso: string | null | undefined) => iso ? fmtClock(iso, clockMode, timeFormat) : '--:--'
  const aircraft: [string, string, string][] = [
    ['Engines', live ? (live.enginesRunning ? 'Running' : 'Off') : 'Not known', live?.enginesRunning ? 'good' : 'muted'],
    ['Position', live ? (live.onGround ? 'On ground' : 'Airborne') : 'Not known', live && !live.onGround ? 'good' : 'muted'],
    ['Parking brake', live ? (live.parkingBrake ? 'Set' : 'Released') : 'Not known', live?.parkingBrake ? 'warn' : 'muted'],
  ]

  return (
    <div className="ops live">
      <div className="ops-col">
        <section className="ops-section">
          <div className="ops-head">
            <h2>Flight phase</h2>
            {connected
              ? <span className="ops-tag good">{simState?.simType === 'msfs' ? 'MSFS' : 'X-Plane'}</span>
              : <span className="ops-tag muted">Sim offline</span>}
          </div>
          <div className="live-stage" key={stage} role="status" aria-label={inflight ? `Inflight, ${STAGE_LABEL[stage]}` : STAGE_LABEL[stage]}>
            <Fit>{(inflight ? 'Inflight' : STAGE_LABEL[stage]).toUpperCase()}</Fit>
            {inflight && <p>{STAGE_LABEL[stage]}</p>}
          </div>
          {mission ? (
            <>
              <div className="live-route">
                <Fit>{mission.departure_icao}</Fit>
                <ArrowRight className="live-arrow" aria-label="to"/>
                <Fit>{mission.arrival_icao}</Fit>
              </div>
              <dl className="ops-facts">
                <Figure label="Planned distance" value={mission.estimated_dist_nm == null ? 'None' : `${mission.estimated_dist_nm} nm`}/>
                <Figure label="Planned block" value={mission.estimated_block_time_min == null ? 'None' : fmtMin(mission.estimated_block_time_min)}/>
                <Figure label="Tail" value={mission.tail_number || 'Not assigned'}/>
                <Figure label="Passengers" value={mission.is_empty_leg ? 'Empty leg' : String(mission.pax_count)}/>
              </dl>
              <DepartureWindow mission={mission} outTime={simState?.outTime}/>
            </>
          ) : <p className="ops-muted mt-3">No trip booked.</p>}
        </section>
        <section className="ops-section">
          <div className="ops-head"><h2>Aircraft</h2></div>
          {aircraft.map(([label, value, tone]) => (
            <div key={label} className="ops-row"><span>{label}</span><span className={`ops-tag ${tone}`}>{value}</span></div>
          ))}
        </section>
        {mission && <ArrivalField icao={mission.arrival_icao} runways={runways.arr} elevationFt={arrival?.elevation_ft} onFbos={() => setFboOpen(true)}/>}
      </div>

      <div className="ops-mid">
        <div className="ops-map">
          {connected ? <TrackingMap state={simState!} route={planned}/> : (
            <div className="live-wait">
              <Loader2 size={22} className="animate-spin ops-muted" aria-hidden/>
              <h2>Scanning for simulator</h2>
              <p className="ops-muted">Start MSFS 2024, MSFS 2020, X-Plane 11 or 12.<br/>SkyLife connects automatically.</p>
            </div>
          )}
        </div>
        <dl className="live-deck">
          <Figure label="Altitude (ft)" value={live ? Math.round(live.altFt).toLocaleString() : '---'}/>
          <Figure label="GS (kt)" value={live ? String(Math.round(live.groundspeedKt)) : '---'}/>
          <Figure label="IAS (kt)" value={live ? String(Math.round(live.iasKt)) : '---'}/>
          <Figure label="V/S (fpm)" value={live ? `${vs > 0 ? '+' : ''}${vs.toLocaleString()}` : '---'}/>
          <Figure label="Heading" value={live ? `${String(Math.round(live.headingTrue ?? 0)).padStart(3, '0')}°` : '---'}/>
          <Figure label={`To ${mission?.arrival_icao ?? 'arrival'} (nm)`} value={toGoNm == null ? '---' : Math.round(toGoNm).toLocaleString()}/>
          <Figure label="Time to go" value={toGoMin == null ? '---' : fmtMin(toGoMin)}/>
        </dl>
      </div>

      <div className="ops-col">
        {canComplete && (
          <LandingSummary entry={{ landing_vs_fpm: simState!.landingVsFpm, landing_g_force: simState!.landingGForce, ...score } as LogbookEntry}/>
        )}
        <section className="ops-section">
          <div className="ops-head"><h2>Times</h2><span>{clockMode === 'zulu' ? clock : `${clock} Local`}</span></div>
          {([['Out', simState?.outTime], ['Off', simState?.offTime], ['On', simState?.onTime], ['In', simState?.inTime]] as const).map(([label, iso]) => (
            <div key={label} className="ops-row"><span>{label}</span><span className="live-time">{time(iso)}</span></div>
          ))}
          <div className="live-totals">
            <div className="ops-row"><span>Block time</span><span className="live-time">{fmtMin(simState?.blockTimeMin ?? 0)}</span></div>
            <div className="ops-row"><span>Flight time</span><span className="live-time">{fmtMin(simState?.flightTimeMin ?? 0)}</span></div>
          </div>
          {canComplete && simState?.simGuardWarning && <p className="ops-sub warn">{simState.simGuardWarning}</p>}
        </section>
        {mission && <Weather icao={mission.arrival_icao} kind="weather" wx={wx.arr}/>}
        <section className="ops-section live-actions">
          {canComplete && (
            <div className="tr-err">
              <button className="btn-neutral btn-lg w-full btn-go" onClick={() => setConfirmLog(true)} disabled={completing}>
                {completing ? <><Loader2 size={14} className="animate-spin"/> Logging flight</> : <><Flag size={14}/> Complete and log flight</>}
              </button>
              {completeError && <p role="alert" className="ops-tag bad mt-2 !whitespace-normal block">{completeError}</p>}
            </div>
          )}
          <button className="btn-danger w-full mt-2" onClick={() => setShowResetConfirm(true)}>Reset flight state</button>
        </section>
      </div>

      {fboOpen && mission && <FboPopout icao={mission.arrival_icao} name={arrival?.name ?? ''} onClose={() => setFboOpen(false)}/>}

      {showResetConfirm && (
        <Dialog title="Reset flight tracking?" onClose={() => setShowResetConfirm(false)}
          text="This resets the flight phase, recorded block and flight times, and the track back to Parked.">
          <button className="btn-neutral" onClick={() => setShowResetConfirm(false)}>Cancel</button>
          <button className="btn-primary" onClick={() => { window.skylife.sim.resetFlight(); setShowResetConfirm(false) }}>Confirm reset</button>
        </Dialog>
      )}

      {confirmLog && (
        <Dialog title="Log this flight?" onClose={() => setConfirmLog(false)}
          text="This will log your flight to the logbook and return you to Operations for your next trip.">
          <button className="btn-neutral" onClick={() => setConfirmLog(false)}>Cancel</button>
          <button className="btn-primary" onClick={() => { setConfirmLog(false); completeFlight() }}>Log flight</button>
        </Dialog>
      )}

      {rankUp && (
        <Dialog title={`Rank promotion: ${rankUp}`} text="Congratulations, you've earned your next stripe.">
          <span />
          <button className="btn-primary" onClick={() => navigate('/app/dashboard')}>Continue</button>
        </Dialog>
      )}
    </div>
  )
}
