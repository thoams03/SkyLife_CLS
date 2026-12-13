import React, { useEffect, useState } from 'react'
import { getTouchdownMetrics } from '../utils/touchdownMetrics'
import { fmtClock, useSettingsStore } from '../store/settingsStore'
import type { LogbookEntry, Mission } from '../types'

export const grade = (e: LogbookEntry) => e.landing_vs_fpm ? getTouchdownMetrics(e.landing_vs_fpm, e.landing_g_force) : null
export const rated = (e: LogbookEntry) => e.client_name ? e.client_rating : null
export const tone = (color: string) => color.includes('green') ? 'good' : color.includes('amber') ? 'warn' : 'bad'

type Timed = Pick<Mission, 'dep_window_start' | 'dep_window_min'>

function useNow() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t) }, [])
  return now
}

export function windowText(m: Timed, clockMode: 'zulu' | 'local', timeFormat: '24h' | '12h') {
  if (!m.dep_window_start || !m.dep_window_min) return 'None'
  const at = (ms: number) => fmtClock(ms, clockMode, timeFormat)
  const open = Date.parse(m.dep_window_start)
  return `${at(open)} to ${at(open + m.dep_window_min * 60_000)}`
}

export function OfferDeparture({ offer, repositionTo }: { offer: Pick<Mission, 'dep_lead_min' | 'dep_window_min'>; repositionTo?: string }) {
  const { clockMode, timeFormat } = useSettingsStore()
  const now = useNow()
  const { dep_lead_min: lead, dep_window_min: minutes } = offer
  if (!lead || !minutes) return null
  if (repositionTo) return <span className="ops-sub">Leaves {lead} min after you reach {repositionTo}, {minutes} min window</span>
  const step = 5 * 60_000
  const start = new Date(Math.ceil((now + lead * 60_000) / step) * step).toISOString()
  return <span className="ops-sub">Departs {windowText({ dep_window_start: start, dep_window_min: minutes }, clockMode, timeFormat)}</span>
}

export function DepartureWindow({ mission, outTime }: { mission: Timed; outTime?: string | null }) {
  const { clockMode, timeFormat } = useSettingsStore()
  const now = useNow()
  if (!mission.dep_window_start || !mission.dep_window_min) return null

  const open = Date.parse(mission.dep_window_start), close = open + mission.dep_window_min * 60_000
  const at = outTime ? Date.parse(outTime) : now
  const early = Math.floor((open - at) / 60_000), late = Math.floor((at - close) / 60_000)
  const span = (min: number) => min < 60 ? `${min} min` : `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m`
  const [label, kind] = late > 0 ? [outTime ? `Left ${span(late)} late` : `${span(late)} past`, 'bad']
    : at < open
      ? outTime ? (early > 0 ? [`Left ${span(early)} early`, 'warn'] : ['On time', 'good']) : [`Opens in ${span(Math.ceil((open - at) / 60_000))}`, 'muted']
      : [outTime ? 'On time' : 'Open now', 'good']
  return (
    <div className="ops-row mt-3">
      <span>Requested departure<span className="ops-sub">{windowText(mission, clockMode, timeFormat)}</span></span>
      <span className={`ops-tag ${kind}`}>{label}</span>
    </div>
  )
}

export function LandingSummary({ entry, className }: { entry: LogbookEntry; className?: string }) {
  const g = grade(entry)
  const p = entry.punctuality_score
  const rating = rated(entry)
  return (
    <Section title="Landing" className={className} side={g ? <span className={`ops-tag ${tone(g.vsColor)}`}>{g.vsLabel}</span> : <span className="ops-muted">Not recorded</span>}>
      <Facts items={[
        ['Touchdown rate', g ? `${entry.landing_vs_fpm} fpm` : 'None'],
        ['Touchdown load', entry.landing_g_force != null && g ? <>{entry.landing_g_force.toFixed(2)} G<span className="ops-sub">{g.gLabel}</span></> : 'None'],
        ['Client rating', rating != null ? `${rating!.toFixed(1)}%` : 'Not rated'],
        ['Punctuality', p == null ? 'None' : <>{p.toFixed(1)}%<span className="ops-sub">{p > 100 ? 'Early' : p >= 99 ? 'On time' : 'Off schedule'}</span></>],
      ]} />
    </Section>
  )
}

export function Section({ title, side, className = '', children }: { title: React.ReactNode; side?: React.ReactNode; className?: string; children?: React.ReactNode }) {
  return (
    <section className={`ops-section ${className}`}>
      <div className="ops-head"><h2>{title}</h2>{side}</div>
      {children}
    </section>
  )
}

export function Row({ label, sub, children }: { label: React.ReactNode; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="ops-row">
      <div className="min-w-0">{label}{sub && <div className="ops-sub">{sub}</div>}</div>
      <div className="ops-val">{children}</div>
    </div>
  )
}

export const Facts = ({ items }: { items: [string, React.ReactNode][] }) => (
  <dl className="ops-facts">
    {items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
  </dl>
)
