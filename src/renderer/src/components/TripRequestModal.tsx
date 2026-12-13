import React, { useEffect, useMemo, useState } from 'react'
import { MapContainer, Polygon, Polyline, CircleMarker, Tooltip, ZoomControl } from 'react-leaflet'
import { X, Loader2, Lock, Unlock } from 'lucide-react'
import BaseTiles from './BaseTiles'
import AirportSearch from './AirportSearch'
import { drawLeg, Fit, Plane } from './RouteParts'
import { CRUISE_SPEEDS } from '../lib/cruiseSpeeds'
import type { TripPlan } from '../types'

type EndMode = 'loop' | 'airport' | 'open'
type ClientStyle = 'single' | 'one' | 'mixed' | 'busy'
const STYLE_HELP: Record<ClientStyle, [string, string]> = {
  single: ['One client', 'The same party flies the whole trip'],
  one: ['Mostly one client', 'Someone may get off along the way; the client rarely changes'],
  mixed: ['Mixed', 'The client changes every 1 to 2 legs, with empty pickup legs to nearby airports'],
  busy: ['Busy day', 'A different client on almost every leg, often fetched from a nearby airport'],
}
type FleetType = { type: string; category: string; maxPax: number; maxRangeNm: number; minRunwayFt: number }
type Pt = [number, number]

function ringAround([lat, lon]: Pt, nm: number): { pts: Pt[]; label: Pt; below: boolean } {
  const rad = Math.PI / 180, d = nm / 3440.065, la = lat * rad
  const clampLat = (v: number) => Math.max(-85, Math.min(85, v))
  if (nm <= (90 - Math.abs(lat)) * 60) {
    const pts = Array.from({ length: 96 }, (_, i) => {
      const b = i / 96 * 2 * Math.PI, lo = lon * rad
      const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b))
      const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2))
      return [la2 / rad, lo2 / rad] as Pt
    })
    return { pts, label: pts[0], below: false }
  }
  const north = lat >= 0, edge = north ? 85 : -85, curve: Pt[] = []
  for (let dl = -180; dl <= 180; dl += 5) {
    const A = Math.sin(la), B = Math.cos(la) * Math.cos(dl * rad), R = Math.hypot(A, B), a = Math.atan2(B, A), x = Math.cos(d) / R
    if (Math.abs(x) > 1) continue
    const s = Math.asin(x)
    const phis = [s - a, Math.PI - s - a].map(v => ((v + 3 * Math.PI) % (2 * Math.PI)) - Math.PI).filter(v => Math.abs(v) <= Math.PI / 2)
    if (phis.length) curve.push([clampLat((north ? Math.min(...phis) : Math.max(...phis)) / rad), lon + dl])
  }
  const mid = curve.reduce((m, p) => Math.abs(p[1] - lon) < Math.abs(m[1] - lon) ? p : m, curve[0])
  return { pts: [...curve, [edge, curve[curve.length - 1][1]], [edge, curve[0][1]]], label: mid, below: north }
}

const fmtMin = (m: number) => `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}m`
const LEG_COLOR = { trip: 'var(--sl-blue)', pickup: 'var(--sl-amber)', position: 'var(--sl-tx-3)' }

function Field({ title, children, hint }: { title: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="tr-field">
      <p className="tr-label">{title}</p>
      {children}
      {hint && <p className="ops-sub mt-1">{hint}</p>}
    </div>
  )
}

export default function TripRequestModal({ careerId, companyId, aircraftType, base, onClose, onAccepted }: {
  careerId: number; companyId: string; aircraftType: string; base: string
  onClose: () => void; onAccepted: () => void
}) {
  const [fleet, setFleet] = useState<FleetType[]>([])
  const [type, setType] = useState(aircraftType)
  const [relocate, setRelocate] = useState(false)
  const [start, setStart] = useState('')
  const [endMode, setEndMode] = useState<EndMode>('loop')
  const [end, setEnd] = useState('')
  const [stops, setStops] = useState<string[]>([])
  const [legs, setLegs] = useState(3)
  const [days, setDays] = useState(1)
  const [clientStyle, setClientStyle] = useState<ClientStyle>('one')
  const [roundTrips, setRoundTrips] = useState(false)
  const [sceneryOnly, setSceneryOnly] = useState(false)
  const [sceneryCount, setSceneryCount] = useState(0)
  const [busy, setBusy] = useState(false)
  const [plan, setPlan] = useState<TripPlan | null>(null)
  const [err, setErr] = useState('')
  const [sel, setSel] = useState<number | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [locked, setLocked] = useState<Set<number>>(new Set())
  const [startPos, setStartPos] = useState<Pt | null>(null)

  useEffect(() => {
    window.skylife.settings.get('offerSceneryOnly').then(v => setSceneryOnly(v === 'true'))
    window.skylife.scenery.get().then(s => setSceneryCount(s.entries.filter(e => !e.hidden).length))
    window.skylife.company.list().then(list => {
      const c = (list as { id: string; fleet?: FleetType[] }[]).find(x => x.id === companyId)
      setFleet(c?.fleet ?? [])
    })
  }, [companyId])

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])

  const startCode = relocate ? start || base : base
  useEffect(() => {
    window.skylife.airportInfo(startCode).then(r => {
      const a = r as { latitude_deg: number; longitude_deg: number } | null
      setStartPos(a ? [a.latitude_deg, a.longitude_deg] : null)
    })
  }, [startCode])

  const requestKey = JSON.stringify([type, startCode, endMode, end, stops, legs, days, clientStyle, roundTrips, sceneryOnly])
  useEffect(() => { setLocked(new Set()) }, [requestKey])

  const planIt = async () => {
    if (endMode === 'airport' && !end) { setErr('Choose the airport the trip ends at.'); return }
    setBusy(true); setErr(''); setSel(null)
    const r = await window.skylife.trip.plan(careerId, {
      aircraftType: type, start: startCode, stops, legs, days, clientStyle, roundTrips, sceneryOnly,
      end: endMode === 'loop' ? startCode : endMode === 'airport' ? end : null,
      lockedLegs: plan ? [...locked] : [],
    })
    setBusy(false)
    if (r.success && r.plan) setPlan(r.plan)
    else { setPlan(null); setErr(r.error ?? 'Could not plan that trip.') }
  }
  const accept = async () => {
    setBusy(true)
    const r = await window.skylife.trip.accept(careerId)
    setBusy(false)
    if (r.success) { onAccepted(); onClose() } else setErr(r.error ?? 'Could not start the trip.')
  }
  const toggleLock = (leg: number) =>
    setLocked(s => { const n = new Set(s); n.has(leg) ? n.delete(leg) : n.add(leg); return n })

  const pos = (ident: string): Pt | null => {
    const a = plan?.airports[ident]
    return a ? [a.lat, a.lon] : null
  }
  const spec = fleet.find(f => f.type === type)
  const ring = useMemo(() => startPos && spec?.maxRangeNm ? ringAround(startPos, spec.maxRangeNm) : null, [startPos, spec?.maxRangeNm])
  const ringView = useMemo(() => ring?.pts.map(([la, lo]) => [Math.max(-58, Math.min(78, la)), lo] as Pt) ?? null, [ring])
  const points = useMemo(() => plan ? Object.values(plan.airports).map(a => [a.lat, a.lon] as Pt) : ringView ?? (startPos ? [startPos] : []), [plan, ringView, startPos])
  const segs = useMemo(() => (plan?.legs ?? []).flatMap(l => {
    const a = plan!.airports[l.departure_icao], b = plan!.airports[l.arrival_icao]
    return a && b ? [[[a.lat, a.lon], [b.lat, b.lon]] as [Pt, Pt]] : []
  }), [plan])

  const drop = (i: number) => {
    const l = plan!.legs[i]
    if (l.is_empty_leg) return 0
    const prev = [...plan!.legs.slice(0, i)].reverse().find(p => !p.is_empty_leg)
    return prev && prev.client_name === l.client_name ? prev.pax_count - l.pax_count : 0
  }
  const revenue = plan?.legs.filter(l => !l.is_empty_leg) ?? []
  const clients = new Set(revenue.map(l => l.client_name)).size
  const biggest = new Map<string, number>()
  revenue.forEach(l => biggest.set(l.client_name, Math.max(biggest.get(l.client_name) ?? 0, l.pax_count)))
  const paxFlown = [...biggest.values()].reduce((s, n) => s + n, 0)

  const needsFuel = (f: FleetType) => !!plan && plan.longestLegNm > f.maxRangeNm * plan.nonstopFactor
  const shown = hover ?? sel
  const shownLeg = plan && shown !== null ? plan.legs[shown] : null

  const legLabel = (i: number) => {
    const l = plan!.legs[i], m = plan!.meta[i]
    return m.kind === 'trip' ? l.client_name : m.kind === 'pickup' ? `Empty, picking up ${/pick up (.+) at/.exec(l.notes ?? '')?.[1] ?? 'client'}` : 'Positioning, empty'
  }

  return (
    <div className="tr-scrim" onClick={onClose}>
      <div className="tr" role="dialog" aria-label="Request a trip" onClick={e => e.stopPropagation()}>
        <div className="tr-bar">
          <h2>Request a trip{plan && <span className="ops-muted"> for the {plan.aircraftType}</span>}</h2>
          <button className="ops-link" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>

        <div className="tr-body">
          <div className="tr-form">
            <Field title="Aircraft">
              <select value={type} onChange={e => setType(e.target.value)} className="field">
                {(fleet.length ? fleet : [{ type: aircraftType, category: '', maxPax: 0, maxRangeNm: 0, minRunwayFt: 0 }]).map(f => (
                  <option key={f.type} value={f.type}>{f.type}{needsFuel(f) ? ', needs fuel stop' : ''}</option>
                ))}
              </select>
              {spec && (
                <dl className="ops-facts tr-spec">
                  <div><dt>Seats</dt><dd>{spec.maxPax}</dd></div>
                  <div><dt>Cruise</dt><dd>{CRUISE_SPEEDS[spec.category] ?? 440} kt</dd></div>
                  <div><dt>Range</dt><dd>{spec.maxRangeNm.toLocaleString()} nm</dd></div>
                  <div><dt>Runway</dt><dd>{spec.minRunwayFt.toLocaleString()} ft</dd></div>
                </dl>
              )}
              {spec && needsFuel(spec) && plan && (
                <p className="ops-sub warn mt-1.5">Longest leg is {plan.longestLegNm.toLocaleString()} nm, beyond this type's nonstop range.</p>
              )}
            </Field>
            <Field title="Start" hint={relocate ? `Aircraft is at ${base}. A positioning leg is added.` : undefined}>
              <div className="tr-seg">
                <button aria-pressed={!relocate} onClick={() => setRelocate(false)}>At {base}</button>
                <button aria-pressed={relocate} onClick={() => setRelocate(true)}>Relocate</button>
              </div>
              {relocate && <AirportSearch className="mt-2" autoFocus placeholder="Search by code, name or city" onPick={a => setStart(a.ident)} />}
            </Field>
            <Field title="Legs" hint="Flights between start and end. Raised to fit your airports.">
              <input type="number" min={1} max={12} value={legs} onChange={e => setLegs(Math.max(1, Math.min(12, +e.target.value || 1)))} className="field" />
            </Field>
            <Field title="End">
              <div className="tr-seg">
                {([['loop', 'Back to start'], ['airport', 'Airport'], ['open', 'Anywhere']] as const).map(([v, label]) => (
                  <button key={v} aria-pressed={endMode === v} onClick={() => setEndMode(v)}>{label}</button>
                ))}
              </div>
              {endMode === 'airport' && <AirportSearch className="mt-2" placeholder="Search by code, name or city" onPick={a => setEnd(a.ident)} />}
            </Field>
            <Field title="Airports to visit (optional)" hint="Any order. The shortest route through them is used.">
              {stops.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {stops.map(s => (
                    <span key={s} className="tr-chip">
                      {s}
                      <button onClick={() => setStops(stops.filter(x => x !== s))} aria-label={`Remove ${s}`}><X size={12} /></button>
                    </span>
                  ))}
                </div>
              )}
              <AirportSearch clearOnPick placeholder="Add an airport" onPick={a => setStops(st => (st.includes(a.ident) ? st : [...st, a.ident]))} />
            </Field>
            <Field title="Days" hint="Legs are spread evenly over the days">
              <input type="number" min={1} max={12} value={days} onChange={e => setDays(Math.max(1, Math.min(12, +e.target.value || 1)))} className="field" />
            </Field>
            <Field title="Clients" hint={STYLE_HELP[clientStyle][1]}>
              <select value={clientStyle} onChange={e => setClientStyle(e.target.value as ClientStyle)} className="field">
                {(Object.keys(STYLE_HELP) as ClientStyle[]).map(k => <option key={k} value={k}>{STYLE_HELP[k][0]}</option>)}
              </select>
            </Field>
            <label className="tr-check" style={{ opacity: clientStyle === 'single' ? 0.5 : 1 }}>
              <input type="checkbox" checked={roundTrips && clientStyle !== 'single'} disabled={clientStyle === 'single'} onChange={e => setRoundTrips(e.target.checked)} />
              <span>Round trips<span className="ops-sub">Clients fly out and back to where they boarded, then someone else boards</span></span>
            </label>
            <label className="tr-check" style={{ opacity: sceneryCount ? 1 : 0.5 }}>
              <input type="checkbox" checked={sceneryOnly} disabled={!sceneryCount} onChange={e => setSceneryOnly(e.target.checked)} />
              <span>Only airports I have scenery for<span className="ops-sub">{sceneryCount ? `${sceneryCount} airports` : 'Scan your Community folder in Settings first'}</span></span>
            </label>
            {err && <p className="ops-tag bad tr-err" role="alert">{err}</p>}
          </div>

          <div className="tr-main">
            <div className="tr-map">
              <MapContainer center={[39, -98]} zoom={4} zoomSnap={0.25} zoomControl={false} attributionControl={false} style={{ height: '100%', width: '100%' }}>
                <BaseTiles />
                <ZoomControl position="bottomright" />
                <Fit points={points} />
                {ring && (
                  <React.Fragment key={`${type}-${startCode}`}>
                    <Polygon positions={ring.pts} interactive={false}
                      pathOptions={{ color: 'var(--sl-blue)', weight: 1.5, opacity: 0.8, fillColor: 'var(--sl-blue)', fillOpacity: 0.05, className: 'route-fade' }} />
                    <CircleMarker center={ring.label} radius={0} interactive={false} pathOptions={{ opacity: 0, fillOpacity: 0 }}>
                      <Tooltip permanent direction={ring.below ? 'bottom' : 'top'} offset={[0, ring.below ? 2 : -2]}>{type} range, {spec!.maxRangeNm.toLocaleString()} nm</Tooltip>
                    </CircleMarker>
                  </React.Fragment>
                )}
                {plan && <Plane segs={segs} />}
                {plan?.legs.map((l, i) => {
                  const a = pos(l.departure_icao), b = pos(l.arrival_icao)
                  const m = plan.meta[i]
                  const on = shown === i
                  const solid = m.kind === 'trip'
                  return a && b && (
                    <Polyline key={`${i}-${l.departure_icao}-${l.arrival_icao}`} positions={[a, b]}
                      eventHandlers={{
                        click: () => setSel(sel === i ? null : i), mouseover: () => setHover(i), mouseout: () => setHover(null),
                        add: e => drawLeg(e, i),
                      }}
                      pathOptions={{ color: LEG_COLOR[m.kind], weight: on ? 5 : solid ? 4 : 2, opacity: shown === null || on ? 1 : 0.4, dashArray: solid ? undefined : '6 8' }}>
                      <Tooltip permanent direction="center" className="trip-leg-num">
                        <span>{i + 1}{locked.has(m.leg) && m.leg > 0 ? ' locked' : ''}</span>
                      </Tooltip>
                    </Polyline>
                  )
                })}
                {plan
                  ? Object.entries(plan.airports).map(([id, a]) => (
                    <CircleMarker key={id} center={[a.lat, a.lon]} radius={6} pathOptions={{ color: 'var(--sl-blue)', weight: 2, fillColor: 'var(--sl-surface-base)', fillOpacity: 1, className: 'route-dot' }}>
                      <Tooltip permanent direction="top" offset={[0, -6]}>{id}</Tooltip>
                    </CircleMarker>))
                  : startPos && (
                    <CircleMarker center={startPos} radius={6} pathOptions={{ color: 'var(--sl-blue)', weight: 2, fillColor: 'var(--sl-surface-base)', fillOpacity: 1, className: 'route-dot' }}>
                      <Tooltip permanent direction="top" offset={[0, -6]}>{startCode}</Tooltip>
                    </CircleMarker>)}
              </MapContainer>
              {plan && (
                <dl className="tr-stats">
                  {[['Legs', String(plan.legs.length)], ['Distance', `${plan.totalNm.toLocaleString()} nm`], ['Block', fmtMin(plan.totalBlockMin)], ['Days', String(plan.days)], ['Clients', String(clients)], ['Passengers', String(paxFlown)]].map(([k, v]) => (
                    <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
                  ))}
                </dl>
              )}
              {shownLeg && shown !== null && (
                <div className="tr-card" key={shown}>
                  <p className="ops-sub">Leg {shown + 1}{plan!.meta[shown].day ? `, day ${plan!.meta[shown].day}` : ''}</p>
                  <p className="tr-card-route">{shownLeg.departure_icao} to {shownLeg.arrival_icao}</p>
                  <p className="ops-val" style={{ textAlign: 'left' }}>{legLabel(shown)}{shownLeg.pax_count > 0 ? `, ${shownLeg.pax_count} ${shownLeg.pax_count === 1 ? 'passenger' : 'passengers'}` : ''}</p>
                  <p className="ops-sub">{shownLeg.estimated_dist_nm} nm, {fmtMin(shownLeg.estimated_block_time_min)}</p>
                </div>
              )}
              {!plan && !busy && <p className="tr-hint">Set up the trip, then press Plan trip to see the route.</p>}
            </div>

            {plan && (
              <div className="tr-legs">
                {plan.legs.map((l, i) => {
                  const m = plan.meta[i]
                  const newDay = m.day !== (plan.meta[i - 1]?.day ?? -1) && m.day > 0
                  const isLocked = m.leg > 0 && locked.has(m.leg)
                  return (
                    <React.Fragment key={i}>
                      {newDay && <p className="tr-day">Day {m.day} of {plan.days}</p>}
                      <div className={`tr-leg${shown === i ? ' on' : ''}`} style={{ animationDelay: `${Math.min(i, 10) * 35}ms` }}
                        onClick={() => setSel(sel === i ? null : i)} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                        <span className={`ops-num${shown === i ? ' on' : ''}`}>{i + 1}</span>
                        <div className="min-w-0">
                          <b>{l.departure_icao} to {l.arrival_icao}</b>
                          <span className="ops-sub" style={{ color: m.kind === 'pickup' ? 'var(--sl-amber)' : undefined }}>{legLabel(i)}</span>
                          <span className="tr-tags">
                            {m.fuel && <span className="ops-tag warn">Fuel stop at {l.arrival_icao}</span>}
                            {l.requires_customs_stop === 1 && <span className="ops-tag warn">Customs</span>}
                            {m.kind === 'trip' && plan.returning.includes(l.client_name) && <span className="ops-tag muted">Returning</span>}
                            {drop(i) > 0 && <span className="ops-tag good">{drop(i)} off at {l.departure_icao}</span>}
                          </span>
                        </div>
                        <span className="ops-val">{l.pax_count > 0 ? `${l.pax_count} pax` : 'Empty'}</span>
                        <span className="ops-val">{l.estimated_dist_nm} nm</span>
                        <span className="ops-val">{fmtMin(l.estimated_block_time_min)}</span>
                        {m.leg > 0
                          ? <button onClick={e => { e.stopPropagation(); toggleLock(m.leg) }} className="tr-lock" title={isLocked ? 'Unlock this leg' : 'Lock this leg when re-rolling'}
                              aria-pressed={isLocked} style={{ color: isLocked ? 'var(--sl-blue)' : 'var(--sl-tx-3)' }}>
                              {isLocked ? <Lock size={14} /> : <Unlock size={14} />}
                            </button>
                          : <span />}
                      </div>
                    </React.Fragment>
                  )
                })}
                {plan.warnings.map(w => <p key={w} className="ops-tag warn tr-warn">{w}</p>)}
              </div>
            )}
          </div>
        </div>

        <div className="tr-foot">
          <p className="ops-sub">ETE is block time for the {plan?.aircraftType ?? type}, including taxi, climb and descent</p>
          <div className="flex gap-2">
            <button onClick={planIt} disabled={busy} className={plan ? 'btn-neutral' : 'btn-primary'}>
              {busy && <Loader2 size={13} className="animate-spin" />}
              {plan ? (locked.size ? `Re-roll ${plan.legCount - locked.size} unlocked` : 'Re-roll') : 'Plan trip'}
            </button>
            {plan && <button onClick={accept} disabled={busy} className="btn-primary">Start trip</button>}
          </div>
        </div>
      </div>
    </div>
  )
}
