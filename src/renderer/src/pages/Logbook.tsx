import React, { useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { AnimatePresence } from 'framer-motion'
import L from 'leaflet'
import { MapContainer, Marker, Polyline, CircleMarker } from 'react-leaflet'
import { ArrowRight, Download, Pause, Play } from 'lucide-react'
import BaseTiles from '../components/BaseTiles'
import { Fit, PLANE } from '../components/RouteParts'
import { Section, Row, Facts, LandingSummary, grade, rated, tone } from '../components/OpsParts'
import { useCareerStore } from '../store/careerStore'
import { useSettingsStore, fmtClock } from '../store/settingsStore'
import { ClientProfileModal } from './ClientProfile'
import { pilotStats, tripType, fmtDate, fmtMonth, fmtMin, GRADES, TYPE_LABEL } from '../utils/pilotStats'
import { parseTrack, trackProfile, minutesBetween, toCsv, type TrackPoint } from '../utils/flightTrack'
import type { LogbookEntry } from '../types'

const mins = (m: number | null | undefined) => m == null ? 'None' : fmtMin(m)
const abs = (e: LogbookEntry) => e.landing_vs_fpm ? Math.abs(e.landing_vs_fpm) : null

const by = (v: (e: LogbookEntry) => number | null, dir: 1 | -1) => (a: LogbookEntry, b: LogbookEntry) =>
  ((v(a) ?? dir * Infinity) - (v(b) ?? dir * Infinity)) * dir || 0
const SORTS: Record<string, [string, (a: LogbookEntry, b: LogbookEntry) => number]> = {
  newest: ['Newest first', (a, b) => b.created_at.localeCompare(a.created_at)],
  oldest: ['Oldest first', (a, b) => a.created_at.localeCompare(b.created_at)],
  longest: ['Longest first', by(e => e.block_time_min, -1)],
  softest: ['Softest landing', by(abs, 1)],
  hardest: ['Hardest landing', by(abs, -1)],
  rating: ['Best rated', by(rated, -1)],
}
const NO_TRACK: TrackPoint[] = []
const NO_FILTER = { q: '', client: '', type: '', grade: '', month: '' }

function Select({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: React.ReactNode }) {
  return <select className="field" aria-label={label} value={value} onChange={e => onChange(e.target.value)}>{children}</select>
}

function PlaneAt({ track, i }: { track: TrackPoint[]; i: number }) {
  const here = L.CRS.EPSG3857.project(L.latLng(track[i][0], track[i][1]))
  const moved = (p: TrackPoint) => p[0] !== track[i][0] || p[1] !== track[i][1]
  const next = track.slice(i + 1).find(moved)
  const other = next ?? track.slice(0, i).reverse().find(moved)
  let heading = 0
  if (other) {
    const o = L.CRS.EPSG3857.project(L.latLng(other[0], other[1]))
    const sign = next ? 1 : -1
    heading = Math.round(Math.atan2((o.x - here.x) * sign, (o.y - here.y) * sign) * 180 / Math.PI)
  }
  const icon = useMemo(() => L.divIcon({ className: 'plane', html: `<div style="transform:rotate(${heading}deg)">${PLANE}</div>`, iconSize: [22, 22], iconAnchor: [11, 11] }), [heading])
  return <Marker position={[track[i][0], track[i][1]]} icon={icon} interactive={false} keyboard={false} zIndexOffset={1000} />
}

function Profile({ label, unit, values, nm, cursor, onCursor }: {
  label: string; unit: string; values: number[]; nm: number[]; cursor: number | null; onCursor: (i: number | null) => void
}) {
  const total = nm[nm.length - 1] || 1
  const top = Math.max(1, ...values)
  const x = (i: number) => nm[i] / total * 1000
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const at = (e.clientX - box.left) / box.width * total
    const i = nm.findIndex(d => d >= at)
    onCursor(i < 0 ? nm.length - 1 : i)
  }
  return (
    <div>
      <div className="flex justify-between gap-3 text-[0.8rem]">
        <span className="ops-muted">{label}</span>
        <span className="ops-val">{cursor == null ? `peak ${Math.round(top).toLocaleString()}` : Math.round(values[cursor]).toLocaleString()} {unit}</span>
      </div>
      <svg className="lg-chart" viewBox="0 0 1000 100" preserveAspectRatio="none" role="img" aria-label={`${label} along the flight, peak ${Math.round(top)} ${unit}`}
        onPointerMove={move} onPointerLeave={() => onCursor(null)}>
        <polyline points={values.map((v, i) => `${x(i)},${100 - Math.max(0, v) / top * 96}`).join(' ')} />
        {cursor != null && <line x1={x(cursor)} x2={x(cursor)} y1={0} y2={100} />}
      </svg>
    </div>
  )
}

function FlightPath({ track, loading }: { track: TrackPoint[]; loading: boolean }) {
  const profile = useMemo(() => trackProfile(track), [track])
  const line = useMemo(() => track.map(p => [p[0], p[1]] as [number, number]), [track])
  const bounds = useMemo((): [number, number][] => {
    if (line.length < 2) return []
    const lat = line.map(p => p[0]), lon = line.map(p => p[1])
    return [[Math.min(...lat), Math.min(...lon)], [Math.max(...lat), Math.max(...lon)]]
  }, [line])
  const [position, setCursor] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const last = track.length - 1
  const cursor = position == null ? null : Math.min(position, last)
  useEffect(() => { setCursor(null); setPlaying(false) }, [track])

  useEffect(() => {
    if (!playing) return
    const step = Math.max(1, Math.round(last / 400))
    const id = setInterval(() => setCursor(c => Math.min(last, (c ?? 0) + step)), 50)
    return () => clearInterval(id)
  }, [playing, last])
  useEffect(() => { if (playing && cursor === last) setPlaying(false) }, [playing, cursor, last])

  const hasProfile = track.length > 1 && profile.maxAltFt != null && profile.maxGsKt != null
  const hover = (i: number | null) => { if (!playing) setCursor(i) }

  return (
    <>
      <div className="ops-map">
        {line.length > 1 ? (
          <MapContainer center={line[0]} zoom={5} zoomSnap={0.25} zoomControl={false} attributionControl={false} style={{ height: '100%', width: '100%' }}>
            <BaseTiles />
            <Fit points={bounds} />
            <Polyline positions={line} pathOptions={{ color: 'var(--sl-blue)', weight: 3 }} />
            <CircleMarker center={line[0]} radius={6} pathOptions={{ color: 'var(--sl-blue)', weight: 2, fillColor: 'var(--sl-surface-base)', fillOpacity: 1 }} />
            <CircleMarker center={line[last]} radius={6} pathOptions={{ color: 'var(--sl-blue)', weight: 2, fillColor: 'var(--sl-blue)', fillOpacity: 1 }} />
            {cursor != null && track[cursor] && <PlaneAt track={track} i={cursor} />}
          </MapContainer>
        ) : <p className="ops-muted p-6">{loading ? 'Loading track' : 'No track was recorded for this leg.'}</p>}
      </div>
      {hasProfile && (
        <div className="lg-profile">
          <Profile label="Altitude" unit="ft" values={track.map(p => p[2] ?? 0)} nm={profile.nm} cursor={cursor} onCursor={hover} />
          <Profile label="Ground speed" unit="kt" values={track.map(p => p[3] ?? 0)} nm={profile.nm} cursor={cursor} onCursor={hover} />
          <div className="flex items-center gap-3">
            <button className="btn-neutral btn-sm" onClick={() => { if (!playing && (cursor == null || cursor === last)) setCursor(0); setPlaying(p => !p) }}>
              {playing ? <><Pause size={12} /> Pause</> : <><Play size={12} /> Replay</>}
            </button>
            <input type="range" className="lg-scrub" min={0} max={last} value={cursor ?? 0} aria-label="Position along the flight"
              onChange={e => { setPlaying(false); setCursor(Number(e.target.value)) }} />
            <span className="ops-val text-[0.8rem] w-28 flex-none">{Math.round(cursor == null ? profile.totalNm : profile.nm[cursor]).toLocaleString()} nm</span>
          </div>
        </div>
      )}
    </>
  )
}

function Remarks({ entry, onSaved }: { entry: LogbookEntry; onSaved: (notes: string) => void }) {
  const [notes, setNotes] = useState(entry.notes ?? '')
  const [status, setStatus] = useState<'' | 'saving' | 'saved' | 'failed'>('')
  const save = async () => {
    setStatus('saving')
    try {
      await window.skylife.logbook.updateNotes(entry.id, notes)
      onSaved(notes)
      setStatus('saved')
    } catch {
      setStatus('failed')
    }
  }
  return (
    <Section title="Remarks" side={<span className="ops-muted" role="status">{status === 'saved' ? 'Saved' : status === 'failed' ? 'Not saved' : ''}</span>}>
      <textarea className="field" rows={3} aria-label="Remarks" value={notes} onChange={e => { setNotes(e.target.value); setStatus('') }}
        placeholder="Weather, handling, anything you want to remember about this leg" />
      <button className="btn-neutral btn-sm mt-2" disabled={status === 'saving' || notes === (entry.notes ?? '')} onClick={save}>Save remarks</button>
    </Section>
  )
}

export default function Logbook() {
  const { activeCareer } = useCareerStore()
  const { clockMode, timeFormat } = useSettingsStore()
  const wanted = (useLocation().state as { id?: number } | null)?.id
  const [entries, setEntries] = useState<LogbookEntry[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [selectedId, setSelectedId] = useState<number | null>(wanted ?? null)
  const [filter, setFilter] = useState(NO_FILTER)
  const [sort, setSort] = useState('newest')
  const [track, setTrack] = useState<{ id: number; points: TrackPoint[] } | null>(null)
  const [client, setClient] = useState<string | null>(null)

  useEffect(() => {
    if (!activeCareer?.id) return
    let live = true
    setEntries(null)
    setFailed(false)
    setFilter(NO_FILTER)
    window.skylife.logbook.list(activeCareer.id, -1, 0)
      .then(data => { if (live) setEntries(data as LogbookEntry[]) })
      .catch(err => { console.error('[Logbook] Load error:', err); if (live) setFailed(true) })
    return () => { live = false }
  }, [activeCareer?.id])

  const stats = useMemo(() => pilotStats(entries ?? []), [entries])
  const shown = useMemo(() => {
    const q = filter.q.trim().toLowerCase()
    return (entries ?? []).filter(e =>
      (!q || [e.departure_icao, e.arrival_icao, e.aircraft_type, e.tail_number, e.client_name, e.notes].some(v => v?.toLowerCase().includes(q)))
      && (!filter.client || e.client_name === filter.client)
      && (!filter.type || tripType(e) === filter.type)
      && (!filter.grade || grade(e)?.vsLabel === filter.grade)
      && (!filter.month || e.created_at.startsWith(filter.month))
    ).sort(SORTS[sort][1])
  }, [entries, filter, sort])

  const entry = entries?.find(e => e.id === selectedId) ?? shown[0] ?? null
  const entryId = entry?.id
  useEffect(() => {
    if (entryId == null) return
    let live = true
    window.skylife.logbook.track(entryId)
      .then(raw => { if (live) setTrack({ id: entryId, points: parseTrack(raw) }) })
      .catch(() => { if (live) setTrack({ id: entryId, points: [] }) })
    return () => { live = false }
  }, [entryId])

  if (!activeCareer) return null
  if (!entries) return <p className="p-6 text-content-secondary">{failed ? 'The logbook could not be loaded.' : 'Loading logbook'}</p>
  if (!entry && entries.length === 0) {
    return (
      <div className="p-8">
        <p className="font-display text-[1.25rem] text-content-primary">No flights logged yet</p>
        <p className="mt-1 text-content-secondary">Fly a dispatched trip with the simulator connected. Each leg is logged here when you reach the gate.</p>
      </div>
    )
  }

  const set = (k: keyof typeof NO_FILTER) => (v: string) => { setFilter(f => ({ ...f, [k]: v })); setSelectedId(null) }
  const filtering = Object.values(filter).some(Boolean)
  const options = (v: (string | null)[]) => [...new Set(v.filter((x): x is string => !!x))].sort()
  const sum = (v: (e: LogbookEntry) => number | null) => shown.reduce((s, e) => s + (v(e) ?? 0), 0)
  const blockMin = sum(e => e.block_time_min)
  const byDate = sort === 'newest' || sort === 'oldest'

  const exportCsv = () => {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob(['﻿' + toCsv(shown)], { type: 'text/csv;charset=utf-8' }))
    link.download = `SkyLife_Logbook_${activeCareer.pilot_name}.csv`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }

  const step = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const i = shown.findIndex(l => l.id === entry?.id)
    const next = shown[Math.max(0, Math.min(shown.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]
    if (!next) return
    setSelectedId(next.id)
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-leg="${next.id}"]`)?.focus()
  }

  const points = track && track.id === entry?.id ? track.points : []
  const mapPoints = track?.points ?? NO_TRACK

  const report = () => {
    if (!entry) return null
    const profile = trackProfile(points)
    const clock = (v: string | null) => v ? fmtClock(v, clockMode, timeFormat) : 'None'
    let pax: { first: string; last: string }[] = []
    try { pax = JSON.parse(entry.pax_manifest || '[]') } catch { }
    const sameRoute = entries.filter(l => l.id !== entry.id && l.departure_icao === entry.departure_icao && l.arrival_icao === entry.arrival_icao)
    const versus = (value: number | null, mean: number | null, unit: string, more: string, less: string) => {
      if (value == null || mean == null) return 'None'
      const d = Math.round(value - mean)
      return d === 0 ? 'Same as average' : `${Math.abs(d)}${unit} ${d > 0 ? more : less}`
    }
    const planned = (actual: number | null, plan: number | null | undefined, fmt: (v: number) => string) =>
      <>{actual == null ? 'None' : fmt(actual)}<span className="ops-sub">{plan == null ? 'No plan stored' : `Planned ${fmt(plan)}`}</span></>
    const nmText = (v: number) => `${Math.round(v).toLocaleString()} nm`

    return (
      <>
        <section className="ops-section lg-center">
          <div className="lg-route">
            <span className="ops-icao">{entry.departure_icao}</span>
            <ArrowRight aria-label="to" />
            <span className="ops-icao">{entry.arrival_icao}</span>
          </div>
          <p className="text-content-secondary mt-1">{fmtDate(entry.created_at)}, {entry.aircraft_type} {entry.tail_number}</p>
          <p className="ops-sub">{TYPE_LABEL[tripType(entry)] ?? tripType(entry)}</p>
          {entry.sim_guard_warning && <p className="ops-sub warn">{entry.sim_guard_warning}</p>}
        </section>

        <LandingSummary entry={entry} className="lg-center" />

        <Section title="Times" side={<span className="ops-muted">{clockMode === 'zulu' ? 'Zulu' : 'Local'}</span>}>
          <Row label="Block Out">{clock(entry.out_time)}</Row>
          <Row label={<span className="ops-muted">Taxi</span>}>{mins(minutesBetween(entry.out_time, entry.off_time))}</Row>
          <Row label="Takeoff">{clock(entry.off_time)}</Row>
          <Row label={<span className="ops-muted">Airborne</span>}>{mins(entry.flight_time_min)}</Row>
          <Row label="Landing">{clock(entry.on_time)}</Row>
          <Row label={<span className="ops-muted">Taxi</span>}>{mins(minutesBetween(entry.on_time, entry.in_time))}</Row>
          <Row label="Block In">{clock(entry.in_time)}</Row>
        </Section>

        <Section title="Planned against flown" className="lg-center">
          <Facts items={[
            ['Block time', planned(entry.block_time_min, entry.planned_block_min, fmtMin)],
            ['Distance', planned(points.length > 1 ? profile.totalNm : null, entry.planned_dist_nm, nmText)],
            ['Highest altitude', profile.maxAltFt == null ? 'None' : `${Math.round(profile.maxAltFt).toLocaleString()} ft`],
            ['Top ground speed', profile.maxGsKt == null ? 'None' : `${Math.round(profile.maxGsKt)} kt`],
          ]} />
          <p className="ops-sub mt-2">Distance flown is measured along the recorded track, so it is approximate.</p>
        </Section>

        <Section title="Against your averages">
          <Row label="Landing">{versus(abs(entry), stats.rate.all, ' fpm', 'harder', 'softer')}</Row>
          <Row label="Client rating">{versus(rated(entry) ?? null, stats.rating.all, ' points', 'higher', 'lower')}</Row>
          <Row label="Block time">{versus(entry.block_time_min, stats.avgBlockMin, ' min', 'longer', 'shorter')}</Row>
        </Section>

        <Section title={`${entry.departure_icao} to ${entry.arrival_icao} before and since`} className="lg-center">
          {sameRoute.length === 0 && <p className="ops-muted">This is your only flight on this route.</p>}
          {sameRoute.map(l => (
            <Row key={l.id} label={<button className="ops-link" onClick={() => setSelectedId(l.id)}>{fmtDate(l.created_at)}</button>}>
              {mins(l.block_time_min)}{l.landing_vs_fpm ? `, ${l.landing_vs_fpm} fpm` : ''}
            </Row>
          ))}
        </Section>

        <Section title="On board" side={entry.client_name && <button className="ops-link" onClick={() => setClient(entry.client_name)}>Client profile</button>}>
          <Row label="Client">{entry.client_name ?? 'None'}</Row>
          <Row label="Passengers">{entry.pax_count}</Row>
          {pax.length > 0 && <p className="ops-sub">{pax.map((x, i) => `${x.first} ${x.last}${i === 0 ? ' (lead)' : ''}`).join(', ')}</p>}
        </Section>

        <Section title="FBOs">
          <Row label={`Departure, ${entry.departure_icao}`}>{entry.dep_fbo ?? 'None'}</Row>
          <Row label={`Arrival, ${entry.arrival_icao}`}>{entry.arr_fbo ?? 'None'}</Row>
        </Section>

        <Remarks key={entry.id} entry={entry} onSaved={notes => setEntries(list => list && list.map(l => l.id === entry.id ? { ...l, notes } : l))} />
      </>
    )
  }

  return (
    <>
      <div className="ops logbook">
        <div className="ops-col lg-list">
          <section className="ops-section">
            <div className="ops-head">
              <h2>{filtering ? `${shown.length} of ${entries.length} legs` : `${entries.length} ${entries.length === 1 ? 'leg' : 'legs'}`}</h2>
              {filtering && <button className="ops-link" onClick={() => { setFilter(NO_FILTER); setSelectedId(null) }}>Clear filters</button>}
            </div>
            <Facts items={[
              ['Block', `${(blockMin / 60).toFixed(1)} h`],
              ['Flight', `${(sum(e => e.flight_time_min) / 60).toFixed(1)} h`],
              ['Average leg', shown.length ? fmtMin(blockMin / shown.length) : 'None'],
              ['Passengers', sum(e => e.pax_count)],
            ]} />
            <input type="search" className="field mt-3" aria-label="Search the logbook" placeholder="Search ICAO, tail, client or remarks"
              value={filter.q} onChange={e => set('q')(e.target.value)} />
            <div className="lg-filters">
              <Select label="Client" value={filter.client} onChange={set('client')}>
                <option value="">All clients</option>
                {options(entries.map(e => e.client_name)).map(c => <option key={c}>{c}</option>)}
              </Select>
              <Select label="Trip type" value={filter.type} onChange={set('type')}>
                <option value="">All trip types</option>
                {options(entries.map(tripType)).map(t => <option key={t} value={t}>{TYPE_LABEL[t] ?? t}</option>)}
              </Select>
              <Select label="Landing grade" value={filter.grade} onChange={set('grade')}>
                <option value="">All landings</option>
                {GRADES.map(([name]) => <option key={name}>{name}</option>)}
              </Select>
              <Select label="Month" value={filter.month} onChange={set('month')}>
                <option value="">All months</option>
                {options(entries.map(e => e.created_at.slice(0, 7))).reverse().map(m => <option key={m} value={m}>{fmtMonth(m)}</option>)}
              </Select>
              <Select label="Sort order" value={sort} onChange={setSort}>
                {Object.entries(SORTS).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
              </Select>
              <button className="btn-neutral btn-sm" disabled={shown.length === 0} onClick={exportCsv}><Download size={13} /> Export CSV</button>
            </div>
          </section>

          <div onKeyDown={step}>
            {shown.length === 0 && <p className="ops-muted p-5">No legs match. Change or clear the filters.</p>}
            {shown.map((l, i) => {
              const g = grade(l)
              const month = l.created_at.slice(0, 7)
              const inMonth = byDate && month !== shown[i - 1]?.created_at.slice(0, 7) ? shown.filter(x => x.created_at.startsWith(month)) : null
              return (
                <React.Fragment key={l.id}>
                  {inMonth && (
                    <h3 className="lg-month">
                      <span>{fmtMonth(month)}</span>
                      <span>{inMonth.length} {inMonth.length === 1 ? 'leg' : 'legs'}, {fmtMin(inMonth.reduce((s, x) => s + (x.block_time_min ?? 0), 0))}</span>
                    </h3>
                  )}
                  <button className={`lg-leg${l.id === entry?.id ? ' on' : ''}`} data-leg={l.id} aria-current={l.id === entry?.id} onClick={() => setSelectedId(l.id)}>
                    <b>{l.departure_icao} to {l.arrival_icao}</b>
                    <span className="ops-val">{mins(l.block_time_min)}</span>
                    <span className="ops-sub">{fmtDate(l.created_at)}, {l.client_name ?? (l.is_empty_leg ? 'empty leg' : 'no client')}</span>
                    <span className="ops-sub text-right">{g ? <><span className={`ops-tag ${tone(g.vsColor)}`}>{g.vsLabel}</span> {l.landing_vs_fpm}</> : 'No touchdown'}</span>
                  </button>
                </React.Fragment>
              )
            })}
          </div>
        </div>

        <div className="ops-mid">
          {entry && <FlightPath track={mapPoints} loading={!track} />}
        </div>

        <div className="ops-col lg-report">{report()}</div>
      </div>

      <AnimatePresence>
        {client && <ClientProfileModal name={client} onClose={() => setClient(null)} />}
      </AnimatePresence>
    </>
  )
}
