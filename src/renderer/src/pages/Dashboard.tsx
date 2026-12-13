import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { CircleMarker, MapContainer, Polyline, Tooltip } from 'react-leaflet'
import { Loader2, X } from 'lucide-react'
import BaseTiles from '../components/BaseTiles'
import { drawLeg, Fit, Plane } from '../components/RouteParts'
import TripRequestModal from '../components/TripRequestModal'
import OfferFilters from '../components/OfferFilters'
import FboEditor from '../components/FboEditor'
import { DepartureWindow, OfferDeparture } from '../components/OpsParts'
import { useSimStore } from '../store/simStore'
import { useCareerData, useLegData, type AirportInfo, type Runway, type Wx } from '../components/opsData'
import { useCareerStore } from '../store/careerStore'
import { useMissionStore } from '../store/missionStore'
import { fmtAltimeter, fmtTemp, useSettingsStore } from '../store/settingsStore'
import { getRankProgress } from '../lib/rankProgress'
import { customsStatus } from '../lib/customs'
import type { Mission, MissionType } from '../types'

type Offer = Mission & { emptyLeg?: Mission | null }

const TYPE_LABEL: Record<MissionType, string> = {
  vip_charter: 'VIP charter', charter_request: 'Charter', jet_card: 'Jet card',
  fractional_owner: 'Owner flight', medevac: 'Medevac', cargo: 'Cargo', ferry: 'Repositioning',
}
const STATUS: Record<string, [string, string]> = {
  available: ['Available', 'good'], in_flight: ['In flight', 'muted'],
  maintenance: ['In maintenance', 'warn'], aog: ['AOG', 'bad'],
}
const CATEGORY_TONE: Record<string, string> = { VFR: 'good', MVFR: 'mvfr', IFR: 'bad', LIFR: 'lifr' }

const fmtMin = (m: number | null | undefined) => m == null ? 'None' : `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}m`
const fmtDay = (iso: string | null) => iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'Never'
const who = (m: Mission) => m.is_empty_leg ? 'Repositioning, empty' : [m.client_name, m.pax_count > 0 ? `${m.pax_count} ${m.pax_count === 1 ? 'passenger' : 'passengers'}` : null].filter(Boolean).join(', ')

function Section({ title, side, children }: { title: string; side?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="ops-section">
      <div className="ops-head"><h2>{title}</h2>{side}</div>
      {children}
    </section>
  )
}

function Row({ label, sub, children }: { label: React.ReactNode; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="ops-row">
      <div className="min-w-0">{label}{sub && <div className="ops-sub">{sub}</div>}</div>
      <div className="ops-val">{children}</div>
    </div>
  )
}

const Facts = ({ items }: { items: [string, React.ReactNode][] }) => (
  <dl className="ops-facts">
    {items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
  </dl>
)

function RouteMap({ legs, airports, base }: {
  legs: Mission[]; airports: Record<string, AirportInfo>; base: string | null
}) {
  const at = (i: string): [number, number] | null => airports[i] ? [airports[i].latitude_deg, airports[i].longitude_deg] : null
  const idents = legs.length ? [...new Set(legs.flatMap(l => [l.departure_icao, l.arrival_icao]))] : base ? [base] : []
  const known = idents.map(at).filter((p): p is [number, number] => !!p)
  const points = known.length === idents.length ? known : []
  return (
    <MapContainer center={[39, -96]} zoom={4} zoomSnap={0.25} zoomControl={false} attributionControl={false} style={{ height: '100%', width: '100%' }}>
      <BaseTiles />
      <Fit points={points} />
      <Plane segs={!points.length ? [] : legs.flatMap(l => { const a = at(l.departure_icao), b = at(l.arrival_icao); return a && b ? [[a, b] as [[number, number], [number, number]]] : [] })} />
      {points.length > 0 && legs.map((l, n) => {
        const a = at(l.departure_icao), b = at(l.arrival_icao)
        if (!a || !b) return null
        const repo = !!l.is_empty_leg
        return <Polyline key={l.id} positions={[a, b]} pathOptions={{ color: 'var(--sl-blue)', weight: repo ? 2 : 4, dashArray: repo ? '6 8' : undefined }}
          eventHandlers={{ add: e => drawLeg(e, n) }} />
      })}
      {idents.map(i => at(i) && (
        <CircleMarker key={i} center={at(i)!} radius={6} pathOptions={{ color: 'var(--sl-blue)', weight: 2, fillColor: 'var(--sl-surface-base)', fillOpacity: 1, className: 'route-dot' }}>
          <Tooltip permanent direction="top" offset={[0, -6]}>{i}</Tooltip>
        </CircleMarker>
      ))}
    </MapContainer>
  )
}

export function FboPopout({ icao, name, onClose }: { icao: string; name: string; onClose: () => void }) {
  const [list, setList] = useState<string[] | null>(null)
  const [editing, setEditing] = useState(false)
  const [n, setN] = useState(0)
  useEffect(() => {
    let live = true
    window.skylife.fbo.list(icao).then(f => live && setList((f as { name: string }[]).map(x => x.name))).catch(() => live && setList([]))
    return () => { live = false }
  }, [icao, n])
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !editing) onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose, editing])
  return (
    <>
    <div className="tr-scrim" onClick={onClose}>
      <div className="tr" role="dialog" aria-label={`FBOs at ${icao}`} style={{ width: 'min(440px, 100%)', height: 'auto', maxHeight: '80vh' }} onClick={e => e.stopPropagation()}>
        <div className="tr-bar">
          <div className="min-w-0">
            <h2>{icao}</h2>
            {name && <p className="ops-sub">{name}</p>}
          </div>
          <button className="ops-link" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="overflow-y-auto" style={{ padding: '0.6rem 1.3rem' }}>
          <p className="ops-sub" style={{ margin: '0.3rem 0' }}>FBOs</p>
          {list === null && <p className="ops-muted" style={{ padding: '0.5rem 0' }}>Loading</p>}
          {list?.length === 0 && <p className="ops-muted" style={{ padding: '0.5rem 0' }}>None listed</p>}
          {list?.map(f => <div key={f} className="ops-row"><b>{f}</b></div>)}
        </div>
        <div className="tr-foot">
          <span />
          <button className="btn-neutral" onClick={() => setEditing(true)}>Edit FBOs</button>
        </div>
      </div>
    </div>
    {editing && <FboEditor icao={icao} onClose={() => setEditing(false)} onSaved={() => setN(v => v + 1)} />}
    </>
  )
}

export function ArrivalField({ icao, runways, elevationFt, onFbos }: { icao: string; runways: Runway[]; elevationFt: number | null | undefined; onFbos: () => void }) {
  const [all, setAll] = useState(false)
  useEffect(() => {
    if (!all) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAll(false) }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [all])
  const longestFirst = [...runways].sort((a, b) => (b.length_ft ?? 0) - (a.length_ft ?? 0))
  const row = (r: Runway) => <Row key={r.id} label={`Runway ${r.le_ident}/${r.he_ident}`}>{r.length_ft?.toLocaleString()} × {r.width_ft} ft</Row>
  return (
    <Section title={`Arriving at ${icao}`}>
      <Row label="Runways">{runways.length ? <button className="ops-link" onClick={() => setAll(true)}>See runways</button> : 'None'}</Row>
      <Row label="Field elevation">{elevationFt != null ? `${elevationFt.toLocaleString()} ft` : 'None'}</Row>
      <Row label="FBOs"><button className="ops-link" onClick={onFbos}>See FBOs</button></Row>
      {all && createPortal(
        <div className="tr-scrim" onClick={() => setAll(false)}>
          <div className="tr" role="dialog" aria-modal="true" aria-label={`Runways at ${icao}`} style={{ width: 'min(440px, 100%)', height: 'auto', maxHeight: '80vh' }} onClick={e => e.stopPropagation()}>
            <div className="tr-bar">
              <h2>{icao} runways</h2>
              <button className="ops-link" onClick={() => setAll(false)} aria-label="Close"><X size={16} /></button>
            </div>
            <div className="overflow-y-auto" style={{ padding: '0.6rem 1.3rem' }}>{longestFirst.map(row)}</div>
          </div>
        </div>, document.body)}
    </Section>
  )
}

export function Weather({ icao, kind, wx }: { icao: string; kind: string; wx: Wx | null | undefined }) {
  const { temperature, altimeter } = useSettingsStore()
  if (!wx) {
    return (
      <Section title={`${icao} ${kind}`}>
        <p className="ops-muted">{wx === undefined ? 'Fetching weather' : 'No weather report available for this field.'}</p>
      </Section>
    )
  }
  const m = wx.metar
  const ceiling = (m.clouds ?? []).filter(c => ['BKN', 'OVC', 'OVX', 'VV'].includes(c.cover) && c.base != null).map(c => c.base as number)
  return (
    <Section title={`${icao} ${kind}`} side={<span className={`ops-tag ${CATEGORY_TONE[m.flightCategory] ?? 'muted'}`}>{m.flightCategory === 'UNKN' ? 'Unknown' : m.flightCategory}</span>}>
      <Facts items={[
        ['Wind', m.windSpeed == null ? 'None' : m.windSpeed === 0 ? 'Calm' : `${m.windDir == null ? 'Variable' : `${m.windDir}°`} ${m.windSpeed}${m.windGust ? `G${m.windGust}` : ''} kt`],
        ['Visibility', m.visibilitySM == null ? 'None' : `${m.visibilitySM} sm`],
        ['Ceiling', ceiling.length ? `${Math.min(...ceiling).toLocaleString()} ft` : 'None'],
        ['Temperature', fmtTemp(m.temp, temperature)],
        ['Altimeter', fmtAltimeter(m.altimeter, altimeter)],
      ]} />
      <p className="ops-raw">{wx.distNm > 0 ? `From ${wx.station}, ${wx.distNm} nm away. ` : ''}{m.raw}</p>
    </Section>
  )
}

export default function Dashboard() {
  const { activeCareer } = useCareerStore()
  const outTime = useSimStore(s => s.outTime)
  const {
    pending, active, queue, nextLeg, isLoading, isGenerating, dispatchSigned,
    loadMissions, generateMissions, acceptMission, acceptMissionPair, cancelMission, genNote,
  } = useMissionStore()
  const navigate = useNavigate()
  const [tripOpen, setTripOpen] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [picked, setPicked] = useState<number | null>(null)
  const [fboOpen, setFboOpen] = useState(false)
  const career = useCareerData(activeCareer?.id)

  useEffect(() => {
    if (!activeCareer?.id) return
    loadMissions(activeCareer.id).then(() => {
      const m = useMissionStore.getState()
      if (!m.active && m.pending.length === 0 && !m.isGenerating) m.generateMissions(activeCareer.id)
    })
  }, [activeCareer?.id, loadMissions])

  const offers = pending as Offer[]
  const offer = offers.find(o => o.id === picked) ?? offers[0] ?? null
  const leg: Mission | null = active ?? offer
  const legs: Mission[] = active
    ? (queue.length > 1 ? queue : [active, ...(nextLeg ? [nextLeg] : [])])
    : offer ? [...(offer.emptyLeg ? [offer.emptyLeg] : []), offer] : []
  const acType = leg?.aircraft_type ?? activeCareer?.current_aircraft_type
  const sameType = career.fleet.filter(f => f.aircraft_type === acType)
  const { airports, wx, runways } = useLegData(leg, [...new Set([
    ...sameType.map(f => f.current_base),
    ...legs.flatMap(l => [l.departure_icao, l.arrival_icao]),
    ...offers.flatMap(o => [o.departure_icao, o.arrival_icao, ...(o.emptyLeg ? [o.emptyLeg.departure_icao, o.emptyLeg.arrival_icao] : [])]),
    ...(activeCareer?.current_base ? [activeCareer.current_base] : []),
  ])])

  if (!activeCareer) return null

  const name = (i: string) => airports[i]?.name ?? ''
  const type = career.company?.fleet.find(f => f.type === acType)
  const longest = (r: Runway[]) => Math.max(0, ...r.map(x => x.length_ft ?? 0))
  const rank = getRankProgress(activeCareer)
  const client = leg?.client_name ? career.clients.find(c => `${c.first_name} ${c.last_name}` === leg.client_name) : null

  const departure = active ? (
    <Section title="Next departure" side={<span className={`ops-tag ${dispatchSigned ? 'good' : 'warn'}`}>{dispatchSigned ? 'Release signed' : 'Release not signed'}</span>}>
      <div className="ops-route" key={active.id}>
        <div><div className="ops-icao">{active.departure_icao}</div><div className="ops-muted">{name(active.departure_icao)}</div></div>
        <div><div className="ops-icao">{active.arrival_icao}</div><div className="ops-muted">{name(active.arrival_icao)}</div></div>
      </div>
      <Facts items={[
        ['Client', active.is_empty_leg ? 'Empty leg' : active.client_name ?? 'None'],
        ['Passengers', active.pax_count],
        ['Flight type', TYPE_LABEL[active.mission_type] ?? active.mission_type],
        ['Distance', active.estimated_dist_nm == null ? 'None' : `${active.estimated_dist_nm} nm`],
        ['Block', fmtMin(active.estimated_block_time_min)],
        ['Tail', active.tail_number || 'Not assigned'],
      ]} />
      <DepartureWindow mission={active} outTime={outTime} />
      <button className="btn-primary btn-lg w-full mt-4" onClick={() => navigate('/app/dispatch')}>
        {dispatchSigned ? 'Open dispatch' : 'Review and sign the release'}
      </button>
      <button className="btn-danger w-full mt-2" onClick={() => cancelMission(active.id, activeCareer.id)}>Cancel this leg</button>
    </Section>
  ) : (
    <Section title={`Offers${offers.length ? ` (${offers.length})` : ''}`} side={
      <span className="flex gap-3">
        <button className="ops-link" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(v => !v)}>{filtersOpen ? 'Close filters' : 'Filters'}</button>
        <button className="ops-link" disabled={isGenerating} onClick={() => generateMissions(activeCareer.id)}>{isGenerating ? 'Generating' : 'New offers'}</button>
      </span>
    }>
      <OfferFilters careerId={activeCareer.id} types={career.company?.fleet.map(f => f.type) ?? []} open={filtersOpen} busy={isGenerating}
        onSaved={() => { setFiltersOpen(false); generateMissions(activeCareer.id) }} />
      {genNote?.careerId === activeCareer.id && <p className="ops-sub warn mb-2" role="status">{genNote.text}</p>}
      {isLoading && <p className="ops-muted flex items-center gap-2"><Loader2 size={13} className="animate-spin" /> Loading offers</p>}
      {!isLoading && offers.length === 0 && genNote?.careerId !== activeCareer.id && <p className="ops-muted">No offers near {activeCareer.current_base ?? 'your base'}. Generate a batch or request a trip.</p>}
      {offers.map(o => {
        const on = o.id === offer?.id
        return (
          <div key={o.id} className={`ops-offer${on ? ' on' : ''}`}>
            <button className="ops-offer-main" aria-pressed={on} onClick={() => setPicked(o.id)}>
              <span className="ops-offer-route">{o.departure_icao} to {o.arrival_icao}</span>
              <span className="ops-val">{fmtMin(o.estimated_block_time_min)}</span>
              <span className="ops-sub">{TYPE_LABEL[o.mission_type] ?? o.mission_type}, {o.aircraft_type}, {who(o)}, {o.estimated_dist_nm} nm</span>
              <OfferDeparture offer={o} repositionTo={o.emptyLeg ? o.departure_icao : undefined} />
              {o.emptyLeg && <span className="ops-sub">First reposition {o.emptyLeg.departure_icao} to {o.emptyLeg.arrival_icao}, {fmtMin(o.emptyLeg.estimated_block_time_min)}</span>}
              {(o.requires_customs_stop === 1 || o.emptyLeg?.requires_customs_stop === 1) && <span className="ops-sub warn">Customs stop needed</span>}
            </button>
            {on && (
              <div className="flex gap-2 mt-2">
                <button className="btn-primary flex-1" onClick={() => o.emptyLeg ? acceptMissionPair(o.emptyLeg.id, o.id, activeCareer.id) : acceptMission(o.id, activeCareer.id)}>
                  {o.emptyLeg ? 'Accept both legs' : 'Accept trip'}
                </button>
                <button className="btn-danger" onClick={() => cancelMission(o.id, activeCareer.id)}>Skip</button>
              </div>
            )}
          </div>
        )
      })}
      <button className="btn-ghost w-full mt-3" onClick={() => setTripOpen(true)}>Request a trip</button>
    </Section>
  )

  const totalNm = legs.reduce((s, l) => s + (l.estimated_dist_nm ?? 0), 0)
  const totalMin = legs.reduce((s, l) => s + (l.estimated_block_time_min ?? 0), 0)
  const trip = (
    <Section title={active ? 'Booked trip' : 'This offer'} side={legs.length > 0 && <span className="ops-muted">{legs.length} {legs.length === 1 ? 'leg' : 'legs'}, {totalNm.toLocaleString()} nm, {fmtMin(totalMin)}</span>}>
      {legs.length === 0 && <p className="ops-muted">Nothing booked.</p>}
      {legs.map((l, i) => (
        <Row key={l.id} label={<div className="ops-leg"><span className={`ops-num${l.id === leg?.id ? ' on' : ''}`}>{i + 1}</span><div><b>{l.departure_icao} to {l.arrival_icao}</b><div className="ops-sub">{who(l)}</div></div></div>}>
          {fmtMin(l.estimated_block_time_min)}
        </Row>
      ))}
    </Section>
  )

  const check = (label: string, ok: boolean | null, good: string, bad: string) => (
    <Row label={label}>{ok == null ? <span className="ops-tag muted">Not known</span> : <span className={`ops-tag ${ok ? 'good' : 'bad'}`}>{ok ? good : bad}</span>}</Row>
  )
  const customs = leg && customsStatus(leg, airports[leg.departure_icao]?.iso_country, airports[leg.arrival_icao]?.iso_country)
  const checks = leg && (
    <Section title={active ? 'Before you sign' : 'Before you accept'}>
      {check('Range', type && leg.estimated_dist_nm != null ? leg.estimated_dist_nm <= type.maxRangeNm || !!leg.fuel_stop_icao : null,
        leg.fuel_stop_icao ? `Fuel stop at ${leg.fuel_stop_icao}` : 'Within limits', 'Beyond range')}
      {check(`Departure runway${runways.dep.length ? `, ${longest(runways.dep).toLocaleString()} ft` : ''}`, type && runways.dep.length ? longest(runways.dep) >= type.minRunwayFt : null, 'Long enough', 'Too short')}
      {check(`Arrival runway${runways.arr.length ? `, ${longest(runways.arr).toLocaleString()} ft` : ''}`, type && runways.arr.length ? longest(runways.arr) >= type.minRunwayFt : null, 'Long enough', 'Too short')}
      {check('Passenger seats', type ? leg.pax_count <= type.maxPax : null, `${leg.pax_count} of ${type?.maxPax}`, 'Over capacity')}
      <Row label="Customs">
        <span className={`ops-tag ${customs!.tone}`}>{customs!.text}</span>
      </Row>
    </Section>
  )

  const field = leg && (
    <ArrivalField icao={leg.arrival_icao} runways={runways.arr} elevationFt={airports[leg.arrival_icao]?.elevation_ft} onFbos={() => setFboOpen(true)} />
  )

  const progress = (
    <Section title={rank.current.rank} side={<span className="ops-muted">{rank.next ? `${Math.ceil(rank.hoursToGo)} h to ${rank.next.rank}` : 'Top rank'}</span>}>
      <div className="ops-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(rank.progress * 100)}>
        <i style={{ width: `${rank.progress * 100}%` }} />
      </div>
      <Facts items={[
        ['Block time', `${activeCareer.total_block_hours.toFixed(1)} h`],
        ['Legs', activeCareer.total_legs],
        ['Client rating', career.bests?.avgRating ? `${career.bests.avgRating}%` : 'None yet'],
      ]} />
    </Section>
  )

  const here = airports[activeCareer.current_base ?? '']
  const away = (icao: string) => {
    const there = airports[icao]
    return here && there
      ? Math.hypot(there.latitude_deg - here.latitude_deg, (there.longitude_deg - here.longitude_deg) * Math.cos(here.latitude_deg * Math.PI / 180))
      : Infinity
  }
  const nearby = [...sameType]
    .sort((a, b) => Number(b.tail_number === leg?.tail_number) - Number(a.tail_number === leg?.tail_number) || away(a.current_base) - away(b.current_base))
    .slice(0, 5)
  const fleet = (
    <Section title={`${acType} near you`} side={<button className="ops-link" onClick={() => navigate('/app/fleet')}>Open fleet</button>}>
      {nearby.length === 0 && <p className="ops-muted">No fleet records yet.</p>}
      {nearby.map(f => {
        const [label, tone] = f.tail_number === active?.tail_number ? ['Assigned to you', 'good'] : STATUS[f.status] ?? [f.status, 'muted']
        return <Row key={f.tail_number} label={<><b>{f.tail_number}</b> <span className="ops-muted">at {f.current_base}</span></>}><span className={`ops-tag ${tone}`}>{label}</span></Row>
      })}
    </Section>
  )

  const recent = (
    <Section title="Recent legs" side={<button className="ops-link" onClick={() => navigate('/app/logbook')}>Open logbook</button>}>
      {career.recent.length === 0 && <p className="ops-muted">Nothing logged yet.</p>}
      {career.recent.slice(0, 5).map(e => (
        <Row key={e.id} label={<b>{e.departure_icao} to {e.arrival_icao}</b>}>
          {fmtDay(e.created_at)}, {fmtMin(e.block_time_min)}{e.landing_vs_fpm != null ? `, ${e.landing_vs_fpm} fpm` : ''}
        </Row>
      ))}
    </Section>
  )

  const clientCard = client && (
    <Section title="This client" side={client.satisfaction_score != null && <span className="ops-tag good">{client.satisfaction_score.toFixed(1)}% satisfied</span>}>
      <Row label={<b>{client.first_name} {client.last_name}</b>}>{client.archetype ?? client.client_type}</Row>
      <Row label="Legs with you">{client.total_flights}</Row>
      <Row label="Last flown">{fmtDay(client.last_flown)}</Row>
    </Section>
  )

  const s = career.stats
  const landings = (
    <Section title="Your landings">
      <Row label="Greaser or smooth, up to 220 fpm">{s?.gradeSmooth ?? 0}</Row>
      <Row label="Firm, 221 to 360 fpm">{s?.gradeFirm ?? 0}</Row>
      <Row label="Hard or severe, over 360 fpm">{s?.gradeHard ?? 0}</Row>
      <Row label="Softest touchdown">{career.bests?.smoothestVs ? `${career.bests.smoothestVs} fpm` : 'None yet'}</Row>
    </Section>
  )

  const map = <RouteMap legs={legs} airports={airports} base={activeCareer.current_base} />
  const weather = leg && (
    <>
      <Weather icao={leg.departure_icao} kind="departure" wx={wx.dep} />
      <Weather icao={leg.arrival_icao} kind="arrival" wx={wx.arr} />
    </>
  )

  const modal = tripOpen && (
    <TripRequestModal careerId={activeCareer.id} companyId={activeCareer.company_id} aircraftType={activeCareer.current_aircraft_type} base={activeCareer.current_base ?? ''}
      onClose={() => setTripOpen(false)} onAccepted={() => loadMissions(activeCareer.id)} />
  )

  return (
    <div className="ops">
      {modal}
      {fboOpen && leg && <FboPopout icao={leg.arrival_icao} name={name(leg.arrival_icao)} onClose={() => setFboOpen(false)} />}
      <div className="ops-col">{departure}{trip}{checks}{field}</div>
      <div className="ops-mid">
        <div className="ops-map">{map}</div>
        <div className="ops-wx">{weather}</div>
      </div>
      <div className="ops-col">{progress}{fleet}{recent}{clientCard}{landings}</div>
    </div>
  )
}
