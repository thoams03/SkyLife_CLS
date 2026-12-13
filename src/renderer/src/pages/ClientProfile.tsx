import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useParams, useNavigate } from 'react-router-dom'
import { CircleMarker, MapContainer, Polyline, Tooltip } from 'react-leaflet'
import { ArrowLeft, Maximize2, X } from 'lucide-react'
import BaseTiles from '../components/BaseTiles'
import { drawLeg, Fit } from '../components/RouteParts'
import { useLegData } from '../components/opsData'
import { useCareerStore } from '../store/careerStore'
import { useMissionStore } from '../store/missionStore'
import { useWhen } from '../store/settingsStore'
import { ClientAvatar } from '../utils/clientAvatar'
import { fmtMin, TYPE_LABEL } from '../utils/pilotStats'
import { parseTrack } from '../utils/flightTrack'
import type { LogbookEntry, Mission } from '../types'

export interface Client {
  id: number; first_name: string; last_name: string; client_type: string
  archetype?: string | null; satisfaction_score?: number | null; referred_by_id?: number | null
  date_of_birth?: string | null; preferred_airports?: string | null
  total_flights: number; total_block_min?: number | null; preferred_aircraft?: string | null
  referred_by_name?: string | null; first_flown: string | null; last_flown: string | null
}
export const nameOf = (c: Pick<Client, 'first_name' | 'last_name'>) => `${c.first_name} ${c.last_name}`

type Leg = LogbookEntry & { has_track: number }
interface Data { name: string; client: Client | null; legs: Leg[]; all: Client[] }
interface Companion { first: string; last: string; relation?: string; companionType?: string }

const WEIGHTS: Record<string, [string, number][]> = {
  'Nervous Flyer': [['Touchdown G force', 60], ['Touchdown rate', 30], ['Being on time', 10]],
  Celebrity: [['Touchdown rate', 40], ['Touchdown G force', 35], ['Being on time', 25]],
  Executive: [['Being on time', 50], ['Touchdown rate', 25], ['Touchdown G force', 25]],
}

const top = (values: (string | null | undefined)[]) => {
  const count = new Map<string, number>()
  for (const v of values) if (v) count.set(v, (count.get(v) ?? 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1])
}
const age = (dob?: string | null) => dob ? Math.floor((Date.now() - Date.parse(dob)) / 31_557_600_000) : null
const pct = (v: number | null | undefined) => v == null ? 'None' : `${Math.round(v * 10) / 10}%`

function Section({ title, side, children }: { title: string; side?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="ops-section">
      <div className="ops-head"><h2>{title}</h2>{side}</div>
      {children}
    </section>
  )
}
const Facts = ({ items }: { items: [string, React.ReactNode][] }) => (
  <dl className="ops-facts">{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
)
const Row = ({ label, sub, children }: { label: React.ReactNode; sub?: React.ReactNode; children?: React.ReactNode }) => (
  <div className="ops-row">
    <div className="min-w-0">{label}{sub && <span className="ops-sub">{sub}</span>}</div>
    <div className="ops-val">{children}</div>
  </div>
)

function useClientData(name: string): Data | null {
  const { activeCareer } = useCareerStore()
  const [data, setData] = useState<Data | null>(null)
  useEffect(() => {
    const id = activeCareer?.id
    if (!id || !name) return
    let live = true
    const load = async () => {
      const client = await window.skylife.clients.get(id, name) as Client | null
      const [flights, entries, all] = await Promise.all([
        window.skylife.clients.flights(id, name) as Promise<{ id: number; has_track: number }[]>,
        window.skylife.logbook.list(id, 1000) as Promise<LogbookEntry[]>,
        window.skylife.clients.listAll(id) as Promise<Client[]>,
      ])
      const tracked = new Map(flights.map(f => [f.id, f.has_track]))
      const legs = entries.filter(e => e.client_name === name).map(e => ({ ...e, has_track: tracked.get(e.id) ?? 0 }))
      if (live) setData({ name, client, legs, all })
    }
    load().catch(e => { console.error(e); if (live) setData({ name, client: null, legs: [], all: [] }) })
    return () => { live = false }
  }, [activeCareer?.id, name])
  return data
}

function RoutesMap({ legs, chosen, track, big }: { legs: Leg[]; chosen: Leg | undefined; track: [number, number][]; big?: boolean }) {
  const idents = [...new Set(legs.flatMap(l => [l.departure_icao, l.arrival_icao]))]
  const { airports } = useLegData(null, idents)
  const at = (i: string): [number, number] | null => airports[i] ? [airports[i].latitude_deg, airports[i].longitude_deg] : null
  const known = idents.map(at).filter((p): p is [number, number] => !!p)
  const line = track.length > 1 ? track : chosen ? [at(chosen.departure_icao), at(chosen.arrival_icao)].filter((p): p is [number, number] => !!p) : []
  return (
    <MapContainer center={[39, -96]} zoom={4} zoomSnap={0.25} zoomControl={!!big} attributionControl={false} style={{ height: '100%', width: '100%' }}>
      <BaseTiles />
      <Fit points={big && track.length > 1 ? track : known.length === idents.length ? known : []} />
      {!big && legs.map(l => {
        const a = at(l.departure_icao), b = at(l.arrival_icao)
        return a && b && <Polyline key={l.id} positions={[a, b]} pathOptions={{ color: 'var(--sl-tx-3)', weight: 1.5, dashArray: '4 6' }} />
      })}
      {line.length > 1 && <Polyline key={`${chosen?.id}-${line.length}`} positions={line} pathOptions={{ color: 'var(--sl-blue)', weight: 3 }} eventHandlers={{ add: e => drawLeg(e, 0) }} />}
      {idents.map(i => {
        const p = at(i)
        const end = i === chosen?.departure_icao || i === chosen?.arrival_icao
        return p && (!big || end) && (
          <CircleMarker key={`${i}-${end}`} center={p} radius={end ? 6 : 4} pathOptions={{ color: end ? 'var(--sl-blue)' : 'var(--sl-tx-3)', weight: 2, fillColor: 'var(--sl-surface-base)', fillOpacity: 1 }}>
            <Tooltip permanent={end} direction="top" offset={[0, -6]}>{i}</Tooltip>
          </CircleMarker>
        )
      })}
    </MapContainer>
  )
}

export function ClientView({ name, onOpenClient, onClose, onBack }: { name: string; onOpenClient: (name: string) => void; onClose?: () => void; onBack?: () => void }) {
  const data = useClientData(name)
  const when = useWhen()
  const navigate = useNavigate()
  const { active, queue, pending } = useMissionStore()
  const [picked, setPicked] = useState<number | null>(null)
  const [track, setTrack] = useState<{ id: number; points: [number, number][] }>()
  const [full, setFull] = useState(false)

  const chosen = data?.legs.find(l => l.id === picked) ?? data?.legs[0]
  useEffect(() => {
    if (!chosen?.has_track) return
    let live = true
    const id = chosen.id
    window.skylife.logbook.track(id).then(t => live && setTrack({ id, points: parseTrack(t as string | null).map(p => [p[0], p[1]]) }))
    return () => { live = false }
  }, [chosen?.id, chosen?.has_track])
  const points = track && track.id === chosen?.id ? track.points : []

  useEffect(() => {
    if (!full) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setFull(false) } }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [full])

  if (!data) return <p className="cl-note">Loading client</p>

  const { client, legs, all } = data
  const who = data.name
  const archetype = client?.archetype ?? 'Executive'
  const score = legs.length ? client?.satisfaction_score ?? null : null
  const touchdowns = legs.map(l => l.landing_vs_fpm).filter((v): v is number => !!v)
  const blockMin = legs.reduce((s, l) => s + (l.block_time_min ?? 0), 0)
  const nm = legs.reduce((s, l) => s + (l.planned_dist_nm ?? 0), 0)
  const [home, ...places] = client?.preferred_airports?.split(',').filter(Boolean) ?? []
  const referrer = all.find(c => c.id === client?.referred_by_id)
  const referred = all.filter(c => client && c.referred_by_id === client.id)
  const companions = top(legs.flatMap(l => {
    try { return (JSON.parse(l.pax_manifest ?? '[]') as Companion[]).filter(p => p.relation !== 'Lead').map(p => [`${p.first} ${p.last}`, p.companionType ?? ''].join('|')) }
    catch { return [] }
  }))
  const notes = legs.filter(l => l.notes?.trim())
  const board = [...new Map([...(active ? [active] : []), ...queue, ...pending].map(m => [m.id, m as Mission])).values()]
    .filter(m => m.client_name === who && !m.is_empty_leg)

  const rowKeys = (id: number) => (e: React.KeyboardEvent<HTMLTableRowElement>) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPicked(id) }
    const next = e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.key === 'ArrowUp' ? e.currentTarget.previousElementSibling : null
    if (next) { e.preventDefault(); (next as HTMLElement).focus(); (next as HTMLElement).click() }
  }
  const person = (c: Client, sub: string) => (
    <button key={c.id} className="cl-link" onClick={() => onOpenClient(nameOf(c))}>
      <b>{nameOf(c)}</b>
      <span className="ops-sub">{sub}, {c.total_flights ? `${c.total_flights} ${c.total_flights === 1 ? 'leg' : 'legs'}` : 'not flown yet'}</span>
    </button>
  )
  const years = age(client?.date_of_birth)

  return (
    <>
      <section className="ops-section" key={who}>
        {onBack && <button className="ops-link cl-back" autoFocus onClick={onBack} title="Back (Esc)"><ArrowLeft size={14} /> Clients</button>}
        <div className="cl-head">
          <ClientAvatar name={who} size={64} />
          <div className="min-w-0 flex-1">
            <h2 className="fl-title">{who}</h2>
            <p className="ops-muted">
              {[archetype, years != null && `age ${years}`, referrer ? `referred by ${nameOf(referrer)}` : 'came direct'].filter(Boolean).join(', ')}
            </p>
            {legs.length > 1 && <span className="ops-tag good">Returning client</span>}
            {legs.length === 0 && <span className="ops-tag muted">Not flown yet</span>}
          </div>
          <div className="cl-headline">
            <p className="cl-score">{score == null ? 'None' : pct(score)}</p>
            <p className="ops-muted">Satisfaction</p>
          </div>
          {onClose && <button className="btn-icon" autoFocus onClick={onClose} aria-label="Close client" title="Close (Esc)"><X size={14} /></button>}
        </div>
        <Facts items={[
          ['Legs together', legs.length],
          ['Block time', blockMin ? fmtMin(blockMin) : 'None'],
          ['Planned distance', nm ? `${Math.round(nm).toLocaleString()} nm` : 'None'],
          ['Average touchdown', touchdowns.length ? `${Math.round(touchdowns.reduce((a, b) => a + b, 0) / touchdowns.length)} fpm` : 'None'],
          ['First flight', when(client?.first_flown ?? legs[legs.length - 1]?.created_at, false)],
          ['Last flight', when(client?.last_flown ?? legs[0]?.created_at, false)],
        ]} />
      </section>

      {board.length > 0 && (
        <Section title="On your board" side={<button className="ops-link" onClick={() => navigate('/app/dashboard')}>Open operations</button>}>
          {board.map(m => (
            <Row key={m.id} label={<b>{m.departure_icao} to {m.arrival_icao}</b>} sub={`${m.aircraft_type}, ${m.pax_count} ${m.pax_count === 1 ? 'passenger' : 'passengers'}`}>
              <span className="ops-tag muted">{pending.some(p => p.id === m.id) ? 'Offer' : 'Booked'}</span>
            </Row>
          ))}
        </Section>
      )}

      {legs.length === 0 ? (
        <p className="cl-note">
          {referrer ? `${nameOf(referrer)} sent ${client?.first_name} your way. ` : ''}No legs logged with this client yet. Their flights, routes and rating appear here after the first one.
        </p>
      ) : (
        <>
          <div className="cl-map">
            <RoutesMap legs={legs} chosen={chosen} track={points} />
            {points.length > 1 && <button className="btn-neutral btn-sm cl-expand" onClick={() => setFull(true)}><Maximize2 size={12} /> Full screen</button>}
          </div>
          {chosen && (
            <section className="ops-section cl-leg">
              <div className="ops-head">
                <h2>{chosen.departure_icao} to {chosen.arrival_icao}</h2>
                <span className="ops-muted">{when(chosen.created_at)}, {chosen.aircraft_type} {chosen.tail_number}</span>
              </div>
              <Facts items={[
                ['Trip type', chosen.mission_type ? TYPE_LABEL[chosen.mission_type] ?? chosen.mission_type : 'None'],
                ['Passengers', chosen.pax_count],
                ['Touchdown', chosen.landing_vs_fpm ? `${chosen.landing_vs_fpm} fpm` : 'None'],
                ['G force', chosen.landing_g_force ? `${chosen.landing_g_force.toFixed(2)} G` : 'None'],
                ['On-time score', pct(chosen.punctuality_score)],
                ['Their rating', pct(chosen.client_rating)],
              ]} />
              <p className="ops-sub mt-2 truncate">
                {[chosen.dep_fbo && `From ${chosen.dep_fbo}`, chosen.arr_fbo && `to ${chosen.arr_fbo}`].filter(Boolean).join(' ') || 'No FBOs recorded'}
                {!chosen.has_track && '. No flight path was recorded, so the map shows a straight line.'}
              </p>
            </section>
          )}
          <table className="ledger cl-table">
            <thead><tr><th>Date</th><th>Route</th><th className="cl-wide">Aircraft</th><th className="text-right">Block</th><th className="text-right cl-mid">Touchdown</th><th className="text-right">Rating</th></tr></thead>
            <tbody>
              {legs.map(l => (
                <tr key={l.id} className="fl-tail" tabIndex={0} aria-current={l.id === chosen?.id || undefined} onClick={() => setPicked(l.id)} onKeyDown={rowKeys(l.id)}>
                  <td className="whitespace-nowrap">{when(l.created_at, false)}</td>
                  <td className="whitespace-nowrap"><b>{l.departure_icao} to {l.arrival_icao}</b></td>
                  <td className="cl-wide whitespace-nowrap">{l.aircraft_type} <span className="ops-muted">{l.tail_number}</span></td>
                  <td className="text-right whitespace-nowrap">{l.block_time_min == null ? 'None' : fmtMin(l.block_time_min)}</td>
                  <td className="text-right whitespace-nowrap cl-mid">{l.landing_vs_fpm ? `${l.landing_vs_fpm} fpm` : 'None'}</td>
                  <td className="text-right">{pct(l.client_rating)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <Section title="What they care about">
        <Facts items={(WEIGHTS[archetype] ?? WEIGHTS.Executive).map(([label, w]) => [label, <>{w}%<span className="ops-bar"><i style={{ display: 'block', width: `${w}%` }} /></span></>])} />
      </Section>

      <Section title="Habits">
        <Facts items={[
          ['Usually flies', top(legs.map(l => l.aircraft_type))[0]?.[0] ?? 'None'],
          ['Most flown route', top(legs.map(l => `${l.departure_icao} to ${l.arrival_icao}`))[0]?.[0] ?? 'None'],
          ['Home airport', home ?? 'None'],
          ['Places they go', places.join(', ') || 'None'],
          ['Usual departure FBO', top(legs.map(l => l.dep_fbo))[0]?.[0] ?? 'None'],
        ]} />
      </Section>

      <Section title="Referrals">
        {!referrer && referred.length === 0 ? <p className="ops-muted">None</p> : (
          <div className="cl-tiles">
            {referrer && person(referrer, `Referred ${client?.first_name} to you`)}
            {referred.map(c => person(c, `${client?.first_name} referred them`))}
          </div>
        )}
      </Section>

      <Section title="Travels with">
        {companions.length === 0 ? <p className="ops-muted">None</p> : (
          <div className="cl-tiles">
            {companions.slice(0, 12).map(([key, n]) => {
              const [companion, relation] = key.split('|')
              return (
                <div key={key}>
                  <b>{companion}</b>
                  <span className="ops-sub">{relation && `${relation[0].toUpperCase()}${relation.slice(1)}, `}{n} {n === 1 ? 'leg' : 'legs'}</span>
                </div>
              )
            })}
          </div>
        )}
      </Section>

      {notes.length > 0 && (
        <Section title="Your notes">
          {notes.map(l => <Row key={l.id} label={<span className="select-text">{l.notes}</span>} sub={`${l.departure_icao} to ${l.arrival_icao}, ${when(l.created_at, false)}`} />)}
        </Section>
      )}

      {full && chosen && createPortal(
        <div className="tr-scrim" onClick={() => setFull(false)}>
          <div className="tr cl-full" role="dialog" aria-modal="true" aria-label={`Flight path ${chosen.departure_icao} to ${chosen.arrival_icao}`} onClick={e => e.stopPropagation()}>
            <div className="tr-bar">
              <div>
                <h2>{chosen.departure_icao} to {chosen.arrival_icao}</h2>
                <p className="ops-sub">{chosen.aircraft_type} {chosen.tail_number}, {chosen.block_time_min == null ? 'None' : fmtMin(chosen.block_time_min)}</p>
              </div>
              <button className="btn-icon" autoFocus onClick={() => setFull(false)} aria-label="Close track"><X size={14} /></button>
            </div>
            <div className="cl-full-map"><RoutesMap legs={[chosen]} chosen={chosen} track={points} big /></div>
          </div>
        </div>, document.body)}
    </>
  )
}

export function ClientProfileModal({ name, onClose }: { name: string; onClose: () => void }) {
  const [shown, setShown] = useState(name)
  const opener = useRef(document.activeElement as HTMLElement | null)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) onClose() }
    window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('keydown', esc) }
  }, [onClose])
  useEffect(() => () => opener.current?.focus(), [])

  return createPortal(
    <div className="tr-scrim" onClick={onClose}>
      <div className="tr cl-dialog" role="dialog" aria-modal="true" aria-label={shown} onClick={e => e.stopPropagation()}>
        <div className="ops cl-page"><ClientView name={shown} onOpenClient={setShown} onClose={onClose} /></div>
      </div>
    </div>, document.body)
}

export default function ClientProfile() {
  const { name } = useParams<{ name: string }>()
  const navigate = useNavigate()
  return <ClientProfileModal name={decodeURIComponent(name ?? '')} onClose={() => navigate(-1)} />
}
