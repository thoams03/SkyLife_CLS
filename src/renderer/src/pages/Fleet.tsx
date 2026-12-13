import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CircleMarker, MapContainer, Tooltip } from 'react-leaflet'
import { ChevronDown, ChevronRight, X } from 'lucide-react'
import BaseTiles from '../components/BaseTiles'
import { Fit } from '../components/RouteParts'
import { useLegData, type AirportInfo } from '../components/opsData'
import { useCareerStore } from '../store/careerStore'
import { useMissionStore } from '../store/missionStore'
import { useWhen } from '../store/settingsStore'
import type { CompanyConfig, LogbookEntry } from '../types'

interface Tail {
  tail_number: string; aircraft_type: string; current_base: string; status: string
  total_hours: number; hours_since_maint: number; maintenance_base: string | null
  next_maintenance_at: string | null; last_maintenance_at: string | null
  aog_reason: string | null; aog_until: string | null
}
interface Movement {
  id: number; departure_icao: string; arrival_icao: string
  departed_at: string | null; is_empty_leg: number; block_time_min: number | null
}
interface FleetData { fleet: Tail[]; company: CompanyConfig | null; pilotTail: string | null }
interface FleetApi {
  getWithConfig: (careerId: number) => Promise<FleetData>
  tailHistory: (careerId: number, tail: string) => Promise<Movement[]>
  triggerMaintenance: (careerId: number, tail: string) => Promise<unknown>
  performInstantService: (careerId: number, tail: string) => Promise<unknown>
  generateFerryMission: (careerId: number, tail: string) => Promise<{ success: boolean; servicedLocally?: boolean; error?: string }>
}
const fleetApi = () => window.skylife.fleet as unknown as FleetApi

const STATUS: Record<string, [string, string]> = {
  available: ['Available', 'good'], in_flight: ['In flight', 'muted'],
  maintenance: ['In maintenance', 'warn'], aog: ['AOG', 'bad'],
}
const CATEGORY_LABEL: Record<string, string> = {
  turboprop: 'Turboprop', light_jet: 'Light jet', midsize: 'Midsize', super_midsize: 'Super midsize',
  large: 'Large cabin', long_range: 'Long range', ultra_long_range: 'Ultra long range', airliner: 'Bizliner',
}
type GroupBy = 'category' | 'type' | 'base'
type View = 'list' | 'cards'

const fmtHours = (h: number) => {
  const min = Math.round((h ?? 0) * 60)
  return `${Math.floor(min / 60).toLocaleString()}h ${String(min % 60).padStart(2, '0')}m`
}
const isDown = (t: Tail) => t.status === 'maintenance' || t.status === 'aog'
const hoursLeft = (t: Tail, interval: number) => Math.max(0, interval - t.hours_since_maint)
const dueSoon = (t: Tail, interval: number) => hoursLeft(t, interval) < interval * 0.15

const StatusTag = ({ status }: { status: string }) => {
  const [label, tone] = STATUS[status] ?? [status, 'muted']
  return <span className={`ops-tag ${tone}`}>{label}</span>
}

const CheckBar = ({ tail, interval }: { tail: Tail; interval: number }) => {
  const pct = Math.min(100, (tail.hours_since_maint / interval) * 100)
  return (
    <div className={`ops-bar${dueSoon(tail, interval) ? ' fl-due' : ''}`} role="progressbar" aria-label="Hours used toward the next check" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
      <i style={{ width: `${pct}%` }} />
    </div>
  )
}

const Facts = ({ items }: { items: [string, React.ReactNode][] }) => (
  <dl className="ops-facts">{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
)

function Section({ title, side, children }: { title: string; side?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="ops-section">
      <div className="ops-head"><h2>{title}</h2>{side}</div>
      {children}
    </section>
  )
}

const latLon = (a: AirportInfo): [number, number] => [a.latitude_deg, a.longitude_deg]

function FleetMap({ all, shown, airports, onPick }: {
  all: Tail[]; shown: Tail[]; airports: Record<string, AirportInfo>; onPick: (icao: string) => void
}) {
  const fit = [...new Set(all.map(t => t.current_base))].filter(i => airports[i]).map(i => latLon(airports[i]))
  const bases = [...new Set(shown.map(t => t.current_base))].filter(i => airports[i])
  return (
    <MapContainer center={[39, -96]} zoom={3} zoomSnap={0.25} zoomControl={false} attributionControl={false} style={{ height: '100%', width: '100%' }}>
      <BaseTiles />
      <Fit points={fit} />
      {bases.map(icao => {
        const here = shown.filter(t => t.current_base === icao)
        const aog = here.filter(t => t.status === 'aog').length
        const maint = here.filter(t => t.status === 'maintenance').length
        const tone = aog ? 'var(--sl-red)' : maint ? 'var(--sl-amber)' : 'var(--sl-blue)'
        return (
          <CircleMarker key={`${icao}-${tone}-${here.length}`} center={latLon(airports[icao])} radius={4 + Math.min(6, here.length)}
            pathOptions={{ color: tone, weight: 2, fillColor: tone, fillOpacity: aog || maint ? 0.9 : 0.25 }}
            eventHandlers={{ click: () => onPick(icao) }}>
            <Tooltip direction="top">{[`${icao}: ${here.length} aircraft`, aog && `${aog} AOG`, maint && `${maint} in maintenance`].filter(Boolean).join(', ')}</Tooltip>
          </CircleMarker>
        )
      })}
    </MapContainer>
  )
}

function TailPanel({ tail, careerId, company, interval, mine, airport, version, onChanged, onClose }: {
  tail: Tail; careerId: number; company: CompanyConfig | null; interval: number; mine: boolean
  airport: AirportInfo | undefined; version: number; onChanged: () => void; onClose: () => void
}) {
  const navigate = useNavigate()
  const when = useWhen()
  const { loadMissions } = useMissionStore()
  const [moves, setMoves] = useState<Movement[] | null>(null)
  const [flown, setFlown] = useState<LogbookEntry[] | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    fleetApi().tailHistory(careerId, tail.tail_number).then(r => live && setMoves(r)).catch(() => live && setMoves([]))
    window.skylife.logbook.list(careerId, 1000)
      .then(r => live && setFlown((r as LogbookEntry[]).filter(e => e.tail_number === tail.tail_number)))
      .catch(() => live && setFlown([]))
    return () => { live = false }
  }, [careerId, tail.tail_number, version])

  const run = async (action: () => Promise<void>) => {
    setBusy(true); setNote('')
    try { await action() } catch (e) { console.error(e); setNote('That did not work. Nothing was changed.') }
    setBusy(false)
  }
  const inspect = () => run(async () => { await fleetApi().triggerMaintenance(careerId, tail.tail_number); onChanged() })
  const service = () => run(async () => { await fleetApi().performInstantService(careerId, tail.tail_number); onChanged() })
  const ferry = () => run(async () => {
    const res = await fleetApi().generateFerryMission(careerId, tail.tail_number)
    if (!res.success) { setNote(res.error ?? 'No ferry flight could be created.'); return }
    if (res.servicedLocally) { setNote(`${tail.tail_number} is at a maintenance base. Local service is complete.`); onChanged(); return }
    await loadMissions(careerId)
    navigate('/app/dispatch')
  })

  const atShop = company?.maintenanceBases?.some(b => b.icao === tail.current_base)
  const left = hoursLeft(tail, interval)
  const back = tail.status === 'aog' ? tail.aog_until : tail.next_maintenance_at
  const flownMin = (flown ?? []).reduce((s, e) => s + (e.block_time_min ?? 0), 0)

  return (
    <>
      <section className="ops-section">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="fl-title">{tail.tail_number}</h2>
            <p className="ops-muted">{tail.aircraft_type}</p>
          </div>
          <button className="btn-icon" onClick={onClose} aria-label="Close aircraft details" title="Close (Esc)"><X size={14} /></button>
        </div>
        <div className="flex flex-wrap items-center gap-3 mt-2">
          <StatusTag status={tail.status} />
          {mine && <span className="ops-tag good">Your aircraft</span>}
        </div>
        {(tail.aog_reason || isDown(tail)) && (
          <Facts items={[['Reason', tail.aog_reason ?? 'None'], ['Expected back', when(back)]]} />
        )}
      </section>

      <div className="fl-tail-map">
        <MapContainer center={[39, -96]} zoom={4} zoomControl={false} attributionControl={false} style={{ height: '100%', width: '100%' }}>
          <BaseTiles />
          {airport && <>
            <Fit points={[latLon(airport)]} />
            <CircleMarker center={latLon(airport)} radius={7} pathOptions={{ color: 'var(--sl-blue)', weight: 2, fillColor: 'var(--sl-surface-base)', fillOpacity: 1 }}>
              <Tooltip permanent direction="top" offset={[0, -6]}>{tail.current_base}</Tooltip>
            </CircleMarker>
          </>}
        </MapContainer>
      </div>

      <Section title="Aircraft">
        <Facts items={[
          ['Location', <>{tail.current_base}<span className="ops-sub">{airport?.name ?? 'None'}</span></>],
          ['Airframe time', fmtHours(tail.total_hours)],
          ...(tail.maintenance_base ? [['Maintenance base', tail.maintenance_base] as [string, React.ReactNode]] : []),
        ]} />
      </Section>

      <Section title="Maintenance" side={<span className={dueSoon(tail, interval) ? 'ops-tag warn' : 'ops-muted'}>{fmtHours(left)} to next check</span>}>
        <CheckBar tail={tail} interval={interval} />
        <Facts items={[
          ['Since last check', fmtHours(tail.hours_since_maint)],
          ['Check interval', `${interval} h`],
          ['Last check', when(tail.last_maintenance_at, false)],
        ]} />
        <div className="flex flex-wrap gap-2 mt-4">
          {tail.status === 'available' && <button className="btn-neutral flex-1" disabled={busy} onClick={inspect}>Schedule inspection</button>}
          {tail.status === 'maintenance' && <button className="btn-neutral flex-1" disabled={busy} onClick={service}>Complete local service</button>}
          <button className="btn-primary flex-1" disabled={busy} onClick={ferry}>Dispatch ferry flight</button>
        </div>
        <p className="ops-sub mt-2">
          {atShop
            ? `${tail.current_base} is a maintenance base, so a ferry request services the aircraft on the spot.`
            : 'A ferry books an empty leg to the nearest maintenance base as your next flight.'}
        </p>
        {note && <p className="ops-sub warn mt-2" role="status">{note}</p>}
      </Section>

      <Section title="Your legs on this tail" side={<button className="ops-link" onClick={() => navigate('/app/logbook')}>Open logbook</button>}>
        {flown === null ? <p className="ops-muted">Loading</p> : flown.length === 0 ? <p className="ops-muted">None</p> : <>
          <p className="ops-sub mb-1">{flown.length} {flown.length === 1 ? 'leg' : 'legs'}, {fmtHours(flownMin / 60)} block</p>
          {flown.slice(0, 6).map(e => (
            <div key={e.id} className="ops-row">
              <div className="min-w-0"><b>{e.departure_icao} to {e.arrival_icao}</b><span className="ops-sub">{when(e.created_at, false)}</span></div>
              <div className="ops-val">{e.block_time_min == null ? 'None' : fmtHours(e.block_time_min / 60)}{e.landing_vs_fpm != null && <span className="ops-sub">{e.landing_vs_fpm} fpm</span>}</div>
            </div>
          ))}
        </>}
      </Section>

      <Section title="Recent movements">
        {moves === null ? <p className="ops-muted">Loading</p> : moves.length === 0 ? <p className="ops-muted">None</p> : moves.map(m => (
          <div key={m.id} className="ops-row">
            <div className="min-w-0"><b>{m.departure_icao} to {m.arrival_icao}</b><span className="ops-sub">{when(m.departed_at)}{m.is_empty_leg === 1 && ', repositioning'}</span></div>
            <div className="ops-val">{m.block_time_min == null ? 'None' : fmtHours(m.block_time_min / 60)}</div>
          </div>
        ))}
      </Section>
    </>
  )
}

export default function Fleet() {
  const { activeCareer } = useCareerStore()
  const careerId = activeCareer?.id
  const when = useWhen()
  const [data, setData] = useState<FleetData | null | undefined>(undefined)
  const [version, setVersion] = useState(0)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [groupBy, setGroupBy] = useState<GroupBy>('category')
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [picked, setPicked] = useState<string | null>(null)
  const [view, setView] = useState<View>(() => localStorage.getItem('skylife_fleet_view') === 'cards' ? 'cards' : 'list')

  useEffect(() => {
    if (!careerId) return
    let live = true
    fleetApi().getWithConfig(careerId).then(d => live && setData(d)).catch(() => live && setData(null))
    return () => { live = false }
  }, [careerId, version])

  const fleet = data?.fleet ?? []
  const { airports } = useLegData(null, [...new Set(fleet.map(t => t.current_base))])

  const close = () => {
    const was = picked
    setPicked(null)
    if (was) requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-tail="${CSS.escape(was)}"]`)?.focus())
  }
  useEffect(() => {
    if (!picked) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) close() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [picked])

  if (data === undefined) return <div className="fl-empty">Loading fleet</div>
  if (!careerId || !data || fleet.length === 0) {
    return (
      <div className="fl-empty">
        <p className="font-display text-content-primary">No fleet data</p>
        <p>Create a new career to seed the fleet from your operator.</p>
      </div>
    )
  }

  const { company, pilotTail } = data
  const interval = company?.maintenanceBases?.[0]?.intervalHours ?? 400
  const q = query.trim().toLowerCase()
  const found = fleet.filter(t => !q || [t.tail_number, t.aircraft_type, t.current_base, airports[t.current_base]?.name]
    .some(v => v?.toLowerCase().includes(q)))
  const shown = status === 'all' ? found : found.filter(t => t.status === status)

  const categoryOf = (t: Tail) => company?.fleet.find(f => f.type === t.aircraft_type)?.category ?? 'other'
  const keyOf = (t: Tail) => groupBy === 'category' ? categoryOf(t) : groupBy === 'type' ? t.aircraft_type : t.current_base
  const order = groupBy === 'category' ? [...new Set([...(company?.fleet.map(f => f.category as string) ?? []), 'other'])]
    : [...new Set(fleet.map(keyOf))].sort()
  const groups = order.map(key => ({
    key,
    label: groupBy === 'category' ? CATEGORY_LABEL[key] ?? 'Other' : key,
    sub: groupBy === 'base' ? airports[key]?.name : undefined,
    tails: shown.filter(t => keyOf(t) === key),
  })).filter(g => g.tails.length > 0)
  const isOpen = (key: string) => !!q || !collapsed.has(`${groupBy}:${key}`)
  const toggle = (key: string) => setCollapsed(prev => {
    const next = new Set(prev)
    const k = `${groupBy}:${key}`
    next.has(k) ? next.delete(k) : next.add(k)
    return next
  })

  const changeView = (v: View) => { setView(v); localStorage.setItem('skylife_fleet_view', v) }

  const tailKeys = (t: Tail) => (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPicked(t.tail_number); return }
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const all = [...document.querySelectorAll<HTMLElement>('[data-tail]')]
    const next = all[all.indexOf(e.currentTarget) + step]
    if (!next) return
    next.focus()
    if (picked) setPicked(next.dataset.tail!)
  }
  const tailProps = (t: Tail) => ({
    'data-tail': t.tail_number, tabIndex: 0, 'aria-current': picked === t.tail_number || undefined,
    onClick: () => setPicked(t.tail_number), onKeyDown: tailKeys(t),
  })

  const groupHead = (g: typeof groups[number]) => (
    <button className="fl-group" aria-expanded={isOpen(g.key)} onClick={() => toggle(g.key)}>
      {isOpen(g.key) ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
      <b>{g.label}</b>
      {g.sub && <span className="ops-muted truncate">{g.sub}</span>}
      <span className="ops-muted ml-auto">{g.tails.length}</span>
    </button>
  )

  const list = (
    <table className="ledger fl-table">
      <thead><tr>
        <th>Tail</th><th>Type</th><th>Status</th><th>Location</th>
        <th className="fl-wide text-right">Airframe</th><th>Next check</th>
      </tr></thead>
      {groups.map(g => (
        <tbody key={g.key}>
          <tr className="fl-group-row"><td colSpan={6}>{groupHead(g)}</td></tr>
          {isOpen(g.key) && g.tails.map(t => (
            <tr key={t.tail_number} className="fl-tail" {...tailProps(t)}>
              <td className="whitespace-nowrap"><b>{t.tail_number}</b>{t.tail_number === pilotTail && <span className="badge badge-ghost ml-2">Yours</span>}</td>
              <td className="whitespace-nowrap">{t.aircraft_type}</td>
              <td><StatusTag status={t.status} />{t.aog_reason && <span className="ops-sub">{t.aog_reason}</span>}</td>
              <td className="fl-place"><b>{t.current_base}</b><span className="fl-mid ops-muted">{airports[t.current_base]?.name}</span></td>
              <td className="fl-wide text-right whitespace-nowrap">{fmtHours(t.total_hours)}</td>
              <td className="fl-check">
                <div><CheckBar tail={t} interval={interval} /><span className={dueSoon(t, interval) ? 'fl-warn' : 'ops-muted'}>{fmtHours(hoursLeft(t, interval))}</span></div>
              </td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  )

  const cards = groups.map(g => (
    <div key={g.key}>
      <div className="fl-card-head">{groupHead(g)}</div>
      {isOpen(g.key) && (
        <div className="fl-cards">
          {g.tails.map(t => (
            <div key={t.tail_number} className="fl-card" role="button" {...tailProps(t)}>
              <div className="flex items-baseline justify-between gap-2">
                <b className="fl-card-tail">{t.tail_number}</b>
                <StatusTag status={t.status} />
              </div>
              <div className="ops-sub">{t.aircraft_type}{t.tail_number === pilotTail && <span className="badge badge-ghost ml-2">Yours</span>}</div>
              <div className="mt-2 truncate"><b>{t.current_base}</b> <span className="ops-muted">{airports[t.current_base]?.name}</span></div>
              <CheckBar tail={t} interval={interval} />
              <div className="fl-card-foot">
                <span>{fmtHours(hoursLeft(t, interval))} to check</span><span>{fmtHours(t.total_hours)} airframe</span>
              </div>
              {t.aog_reason && <div className={`ops-sub ${t.status === 'aog' ? 'fl-bad' : 'warn'}`}>{t.aog_reason}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  ))

  const tail = fleet.find(t => t.tail_number === picked)
  const tailRow = (t: Tail, sub: string, side: React.ReactNode) => (
    <button key={t.tail_number} className="ops-row fl-link" onClick={() => setPicked(t.tail_number)}>
      <span className="min-w-0"><b>{t.tail_number}</b> <span className="ops-muted">at {t.current_base}</span><span className="ops-sub">{sub}</span></span>
      <span className="ops-val">{side}</span>
    </button>
  )
  const mine = fleet.find(t => t.tail_number === pilotTail)
  const down = shown.filter(isDown)
  const closest = shown.filter(t => !isDown(t)).sort((a, b) => hoursLeft(a, interval) - hoursLeft(b, interval)).slice(0, 5)
  const places = [...new Set(shown.map(t => t.current_base))]
    .map(icao => ({ icao, n: shown.filter(t => t.current_base === icao).length }))
    .sort((a, b) => b.n - a.n || a.icao.localeCompare(b.icao))

  return (
    <div className={`ops fl${tail ? ' picked' : ''}`}>
      <div className="ops-mid fl-main">
        <div className="fl-bar">
          <input className="field fl-search" type="search" value={query} placeholder="Find a tail, type or airport" aria-label="Find an aircraft"
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && shown[0]) setPicked(shown[0].tail_number)
              if (e.key === 'Escape' && query) { e.preventDefault(); e.stopPropagation(); setQuery('') }
            }} />
          <div className="tr-seg" role="group" aria-label="Status">
            {[['all', 'All'], ...Object.entries(STATUS).map(([k, [label]]) => [k, label])].map(([k, label]) => (
              <button key={k} aria-pressed={status === k} onClick={() => setStatus(k)}>
                {label} {k === 'all' ? found.length : found.filter(t => t.status === k).length}
              </button>
            ))}
          </div>
          <div className="fl-bar-end">
            <label className="flex items-center gap-2 ops-muted whitespace-nowrap">
              Group by
              <select className="field w-auto" value={groupBy} onChange={e => setGroupBy(e.target.value as GroupBy)}>
                <option value="category">Category</option><option value="type">Type</option><option value="base">Location</option>
              </select>
            </label>
            <div className="tr-seg" role="group" aria-label="View">
              {(['list', 'cards'] as const).map(v => <button key={v} aria-pressed={view === v} onClick={() => changeView(v)}>{v === 'list' ? 'List' : 'Cards'}</button>)}
            </div>
          </div>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto">
          {shown.length === 0
            ? <p className="fl-none">No aircraft match. <button className="ops-link" onClick={() => { setQuery(''); setStatus('all') }}>Clear filters</button></p>
            : view === 'list' ? list : cards}
        </div>
      </div>

      {tail ? (
        <aside className="ops-col" key={tail.tail_number} aria-label={`${tail.tail_number} details`}>
          <TailPanel tail={tail} careerId={careerId} company={company} interval={interval} mine={tail.tail_number === pilotTail}
            airport={airports[tail.current_base]} version={version} onChanged={() => setVersion(v => v + 1)} onClose={close} />
        </aside>
      ) : (
        <aside className="ops-col" key="overview" aria-label="Fleet overview">
          <div className="fl-map"><FleetMap all={fleet} shown={shown} airports={airports} onPick={setQuery} /></div>
          {mine && (
            <Section title="Your aircraft">
              {tailRow(mine, mine.aircraft_type, <StatusTag status={mine.status} />)}
            </Section>
          )}
          <Section title="Out of service" side={<span className="ops-muted">{down.length}</span>}>
            {down.length === 0 && <p className="ops-muted">None</p>}
            {down.map(t => tailRow(t, [t.aog_reason, (t.aog_until ?? t.next_maintenance_at) && `back ${when(t.aog_until ?? t.next_maintenance_at)}`].filter(Boolean).join(', ') || t.aircraft_type, <StatusTag status={t.status} />))}
          </Section>
          <Section title="Closest to a check">
            {closest.length === 0 && <p className="ops-muted">None</p>}
            {closest.map(t => tailRow(t, t.aircraft_type, <span className={dueSoon(t, interval) ? 'ops-tag warn' : ''}>{fmtHours(hoursLeft(t, interval))}</span>))}
          </Section>
          <Section title="Where they are" side={<span className="ops-muted">{places.length} {places.length === 1 ? 'airport' : 'airports'}</span>}>
            {places.map(p => (
              <button key={p.icao} className="ops-row fl-link" onClick={() => setQuery(p.icao)}>
                <span className="min-w-0 truncate"><b>{p.icao}</b> <span className="ops-muted">{airports[p.icao]?.name}</span></span>
                <span className="ops-val">{p.n}</span>
              </button>
            ))}
          </Section>
        </aside>
      )}
    </div>
  )
}
