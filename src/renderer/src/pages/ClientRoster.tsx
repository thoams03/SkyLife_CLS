import React, { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useCareerStore } from '../store/careerStore'
import { useWhen } from '../store/settingsStore'
import { ClientAvatar } from '../utils/clientAvatar'
import { fmtMin } from '../utils/pilotStats'
import { ClientView, nameOf, type Client } from './ClientProfile'

const FILTERS: [string, string, (c: Client) => boolean][] = [
  ['all', 'All', () => true],
  ['returning', 'Returning', c => c.total_flights > 1],
  ['referred', 'Referred', c => !!c.referred_by_id],
  ['new', 'Not flown', c => c.total_flights === 0],
]
const scoreOf = (c: Client) => c.total_flights ? c.satisfaction_score ?? null : null
const stamp = (c: Client) => (c.last_flown ?? '').replace('T', ' ')

const COLUMNS: [string, string, (a: Client, b: Client) => number, boolean, string][] = [
  ['name', 'Client', (a, b) => a.last_name.localeCompare(b.last_name) || a.first_name.localeCompare(b.first_name), false, ''],
  ['legs', 'Legs', (a, b) => a.total_flights - b.total_flights, true, 'text-right'],
  ['block', 'Block time', (a, b) => (a.total_block_min ?? 0) - (b.total_block_min ?? 0), true, 'text-right cl-mid'],
  ['aircraft', 'Usually flies', (a, b) => (a.preferred_aircraft ?? '').localeCompare(b.preferred_aircraft ?? ''), false, 'cl-wide'],
  ['source', 'Source', (a, b) => (a.referred_by_name ?? '').localeCompare(b.referred_by_name ?? ''), false, 'cl-wide'],
  ['recent', 'Last flown', (a, b) => stamp(a).localeCompare(stamp(b)), true, 'cl-mid'],
  ['score', 'Satisfaction', (a, b) => (scoreOf(a) ?? -1) - (scoreOf(b) ?? -1), true, 'text-right'],
]

export default function ClientRoster() {
  const { activeCareer } = useCareerStore()
  const when = useWhen()
  const [params, setParams] = useSearchParams()
  const open = params.get('client')
  const [clients, setClients] = useState<Client[] | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [sort, setSort] = useState({ key: 'recent', down: true })

  useEffect(() => {
    if (!activeCareer?.id) return
    let live = true
    window.skylife.clients.listAll(activeCareer.id)
      .then(r => live && setClients(r as Client[]))
      .catch(e => { console.error(e); if (live) setClients([]) })
    return () => { live = false }
  }, [activeCareer?.id, open])

  const show = (name: string) => setParams({ client: name })
  const back = () => {
    const was = open
    setParams({})
    if (was) requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-client="${CSS.escape(was)}"]`)?.focus())
  }
  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) back() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [open])

  if (!clients) return <p className="fl-empty">Loading clients</p>
  if (clients.length === 0 && !open) {
    return (
      <div className="fl-empty">
        <p className="font-display text-content-primary">No clients yet</p>
        <p>Passengers you fly on charter trips are added here after the leg is logged.</p>
      </div>
    )
  }

  const q = query.trim().toLowerCase()
  const found = clients.filter(c => !q || [nameOf(c), c.preferred_aircraft, c.referred_by_name, c.archetype].some(v => v?.toLowerCase().includes(q)))
  const compare = COLUMNS.find(c => c[0] === sort.key)![2]
  const shown = found.filter(FILTERS.find(f => f[0] === filter)![2]).sort((a, b) => (sort.down ? -1 : 1) * compare(a, b))

  const rated = clients.map(scoreOf).filter((v): v is number => v != null)
  const kinds = new Map<string, number>()
  for (const c of clients) kinds.set(c.archetype ?? c.client_type, (kinds.get(c.archetype ?? c.client_type) ?? 0) + 1)

  const rowKeys = (name: string) => (e: React.KeyboardEvent<HTMLTableRowElement>) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(name) }
    const next = e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.key === 'ArrowUp' ? e.currentTarget.previousElementSibling : null
    if (next) { e.preventDefault(); (next as HTMLElement).focus() }
  }

  return (
    <>
      <div className="cl-register" hidden={!!open}>
        <section className="ops-section">
          <dl className="ops-facts">
            {([
              ['Clients', clients.length],
              ['Returning', clients.filter(FILTERS[1][2]).length],
              ['Came by referral', clients.filter(FILTERS[2][2]).length],
              ['Average satisfaction', rated.length ? `${(rated.reduce((a, b) => a + b, 0) / rated.length).toFixed(1)}%` : 'None'],
              ['Most common', [...kinds].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'None'],
            ] as [string, React.ReactNode][]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
        </section>
        <div className="cl-tools">
          <input className="field" type="search" value={query} placeholder="Search name, aircraft or referrer" aria-label="Search clients"
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && shown[0]) show(nameOf(shown[0]))
              if (e.key === 'Escape') setQuery('')
            }} />
          <div className="tr-seg" role="group" aria-label="Show">
            {FILTERS.map(([key, label, test]) => (
              <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label} {found.filter(test).length}</button>
            ))}
          </div>
        </div>
        <div className="cl-scroll">
          <table className="ledger cl-table">
            <thead>
              <tr>
                {COLUMNS.map(([key, label, , firstDown, cls]) => (
                  <th key={key} className={cls} aria-sort={sort.key === key ? sort.down ? 'descending' : 'ascending' : undefined}>
                    <button onClick={() => setSort({ key, down: sort.key === key ? !sort.down : firstDown })}>{label}</button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map(c => {
                const name = nameOf(c), score = scoreOf(c)
                return (
                  <tr key={c.id} className="fl-tail" data-client={name} tabIndex={0} onClick={() => show(name)} onKeyDown={rowKeys(name)}>
                    <td>
                      <span className="cl-who">
                        <ClientAvatar name={name} size={32} />
                        <span><b>{name}</b><span className="ops-sub">{c.archetype ?? c.client_type}</span></span>
                      </span>
                    </td>
                    <td className="text-right">{c.total_flights}</td>
                    <td className="text-right whitespace-nowrap cl-mid">{c.total_block_min ? fmtMin(c.total_block_min) : 'None'}</td>
                    <td className="cl-wide">{c.preferred_aircraft ?? 'None'}</td>
                    <td className="cl-wide">{c.referred_by_name ? `Referred by ${c.referred_by_name}` : 'Direct'}</td>
                    <td className="whitespace-nowrap cl-mid">{c.total_flights ? when(c.last_flown, false) : 'Not flown'}</td>
                    <td className="text-right">{score == null ? <span className="ops-muted">New</span> : <b>{score.toFixed(1)}%</b>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {shown.length === 0 && (
            <p className="cl-note">No clients match. <button className="ops-link" onClick={() => { setQuery(''); setFilter('all') }}>Clear filters</button></p>
          )}
        </div>
      </div>

      {open && (
        <div className="ops cl-page" key={open}>
          <ClientView name={open} onOpenClient={show} onBack={back} />
        </div>
      )}
    </>
  )
}
