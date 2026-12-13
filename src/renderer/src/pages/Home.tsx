import React, { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Trash2, ArrowRight } from 'lucide-react'
import { useCareerStore } from '../store/careerStore'
import { useMissionStore } from '../store/missionStore'
import { useSimStore } from '../store/simStore'
import { useClock } from '../store/settingsStore'
import { getRankProgress } from '../lib/rankProgress'
import TitleBar from '../components/TitleBar'
import type { Career, LogbookEntry } from '../types'
import { formatDistanceToNow } from 'date-fns'
import { inkOn } from '../utils/theme'

function parseTs(t: string | null | undefined) {
  if (!t) return 0
  return new Date(t.includes('Z') || t.includes('+') ? t : t.replace(' ', 'T') + 'Z').getTime() || 0
}

function lastFlown(c: Career) {
  const t = parseTs(c.last_flown_at)
  return t ? formatDistanceToNow(new Date(t), { addSuffix: true }) : 'Not flown yet'
}

export function LiveryMark({ name, color, size = 32 }: { name: string; color?: string; size?: number }) {
  const initials = name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase()
  return (
    <div
      className="rounded-[4px] flex items-center justify-center flex-shrink-0 font-bold"
      style={{ width: size, height: size, fontSize: size * 0.36, background: color ?? 'var(--sl-blue)', color: inkOn(color ?? 'var(--sl-blue)') }}
      aria-hidden
    >
      {initials}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-[0.75rem] text-content-tertiary">{label}</p>
      <p className="font-mono text-[1.375rem] leading-tight text-content-primary mt-0.5">{value}</p>
    </div>
  )
}

function SimStatus() {
  const { connected, simType } = useSimStore()
  return (
    <span className="flex items-center gap-2">
      <span className="w-2 h-2 rounded-full" style={{ background: connected ? 'var(--sl-green)' : 'var(--sl-tx-3)' }} aria-hidden />
      {connected ? `${simType === 'xplane' ? 'X-Plane' : 'MSFS'} connected` : 'Simulator offline'}
    </span>
  )
}

const greeting = () => { const h = new Date().getHours(); return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening' }

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5 border-t border-line-dim first:border-t-0">
      <span className="text-[0.8125rem] text-content-tertiary">{label}</span>
      <span className="text-[0.9375rem] text-content-primary text-right">{children}</span>
    </div>
  )
}

function Continue({ career, livery, legs, onSelect }: { career: Career; livery?: string; legs: LogbookEntry[] | null; onSelect: (c: Career) => void }) {
  const { active, pending, loadMissions } = useMissionStore()
  const [missionsReady, setMissionsReady] = useState(false)
  useEffect(() => {
    let live = true
    loadMissions(career.id).catch(() => {}).finally(() => live && setMissionsReady(true))
    return () => { live = false }
  }, [career.id, loadMissions])
  const ready = missionsReady && legs !== null
  const last = legs?.[0] ?? null
  const rank = getRankProgress(career)
  const first = career.pilot_name.split(' ')[0]

  return (
    <section className="tile overflow-hidden flex flex-col animate-slide-up">
      <div className="p-7 flex flex-col gap-5 flex-1">
      <div className="flex items-start gap-4">
        <LiveryMark name={career.company_name} color={livery} size={44} />
        <div className="min-w-0">
          <p className="text-[0.875rem] text-content-tertiary">{greeting()}, {first}. Last flown {lastFlown(career).replace('Not flown yet', 'never')}.</p>
          <h2 className="font-display text-[2.125rem] leading-tight text-content-primary truncate">{career.pilot_name}</h2>
          <p className="text-[0.875rem] text-content-secondary">{rank.current.rank} at {career.company_name}</p>
        </div>
      </div>

      <div>
        <div className="ops-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(rank.progress * 100)}><i style={{ width: `${rank.progress * 100}%` }} /></div>
        <p className="text-[0.8125rem] text-content-tertiary">{rank.next ? `${Math.ceil(rank.hoursToGo)} h to ${rank.next.rank}` : 'Top rank'}</p>
      </div>

      <div className="grid grid-cols-2 gap-8 border-t border-line-dim pt-5">
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 content-start">
          <Stat label="Block time" value={<>{career.total_block_hours.toFixed(0)}<span className="text-[0.875rem] text-content-tertiary"> h</span></>} />
          <Stat label="Legs flown" value={career.total_legs} />
          <Stat label="Current location" value={career.current_base || 'None'} />
          <Stat label="Home base" value={career.home_base || 'None'} />
        </div>
        <div className="min-h-[8.5rem]">
          <p className="text-[0.8125rem] font-semibold text-content-secondary mb-1">Where you left off</p>
          {ready && (
            <div className="animate-fade-in">
              <Line label="Booked trip">
                {active ? <>{active.departure_icao} to {active.arrival_icao}{active.is_empty_leg ? ', repositioning' : ''}</>
                  : pending.length ? `${pending.length} offers waiting` : 'No offers yet'}
              </Line>
              <Line label="Last aircraft">{last ? `${last.aircraft_type}, ${last.tail_number}` : 'None yet'}</Line>
              <Line label="Last leg">{last ? `${last.departure_icao} to ${last.arrival_icao}` : 'None logged yet'}</Line>
            </div>
          )}
        </div>
      </div>

      <div>
        <button onClick={() => onSelect(career)} className="btn-primary btn-lg">
          Continue as {first} <ArrowRight size={16} />
        </button>
      </div>
      </div>
    </section>
  )
}

function SlotRow({ slot, career, livery, onSelect, onDelete }: {
  slot: number; career: Career | null; livery?: string
  onSelect: (c: Career) => void; onDelete: (slot: number) => void
}) {
  const navigate = useNavigate()
  const [confirm, setConfirm] = useState(false)

  if (!career) {
    return (
      <tr>
        <td className="font-mono text-content-tertiary w-10">{slot}</td>
        <td colSpan={2} className="text-content-tertiary">Empty slot</td>
        <td className="text-right">
          <button className="btn-ghost btn-sm" onClick={() => navigate(`/setup?slot=${slot}`)}>
            <Plus size={13} /> Start a career
          </button>
        </td>
      </tr>
    )
  }

  return (
    <tr className="cursor-pointer" onClick={() => !confirm && onSelect(career)}>
      <td className="font-mono text-content-tertiary w-10">{slot}</td>
      <td>
        <div className="flex items-center gap-3">
          <LiveryMark name={career.company_name} color={livery} size={26} />
          <div className="min-w-0">
            <p className="font-semibold text-content-primary truncate">{career.pilot_name}</p>
            <p className="text-[0.75rem] text-content-tertiary truncate">{career.rank} at {career.company_name}</p>
          </div>
        </div>
      </td>
      <td className="text-right whitespace-nowrap">
        <p className="font-mono text-content-primary">{career.total_block_hours.toFixed(0)} h</p>
        <p className="text-[0.75rem] text-content-tertiary">{lastFlown(career)}</p>
      </td>
      <td className="text-right whitespace-nowrap" onClick={e => e.stopPropagation()}>
        {confirm ? (
          <span className="inline-flex items-center gap-2">
            <span className="text-[0.75rem] text-content-secondary">Delete for good?</span>
            <button className="btn-danger btn-sm !text-[var(--sl-red)] !border-[var(--sl-red-border)]" onClick={() => onDelete(slot)}>Delete career</button>
            <button className="btn-neutral btn-sm" onClick={() => setConfirm(false)}>Keep</button>
          </span>
        ) : (
          <span className="inline-flex items-center gap-2">
            <button className="btn-icon border-transparent" aria-label={`Delete ${career.pilot_name}`} title="Delete career" onClick={() => setConfirm(true)}>
              <Trash2 size={14} />
            </button>
            <button className="btn-neutral btn-sm" onClick={() => onSelect(career)}>Open</button>
          </span>
        )}
      </td>
    </tr>
  )
}

export default function Home() {
  const [version, setVersion] = useState('')
  useEffect(() => { window.skylife.app.version().then(v => setVersion(v as string)) }, [])
  const { careers, setActiveCareer, deleteCareer } = useCareerStore()
  const navigate = useNavigate()
  const clock = useClock(5000)

  const [livery, setLivery] = useState<Record<string, string>>({})
  useEffect(() => {
    ;(window.skylife as unknown as { company: { list: () => Promise<{ id: string; accentColor?: string }[]> } })
      .company.list()
      .then(companies => {
        const map: Record<string, string> = {}
        for (const c of companies) if (c.accentColor) map[c.id] = c.accentColor
        setLivery(map)
      })
      .catch(() => {})
  }, [])

  const handleSelect = (c: Career) => { setActiveCareer(c); navigate('/app/dashboard') }
  const filled = careers.filter(Boolean) as Career[]
  const recent = filled.reduce<Career | null>(
    (best, c) => (!best || parseTs(c.last_flown_at) > parseTs(best.last_flown_at) ? c : best), null)

  const [legs, setLegs] = useState<LogbookEntry[] | null>(null)
  useEffect(() => {
    if (!recent) return
    let live = true
    setLegs(null)
    window.skylife.logbook.list(recent.id, 5).then(r => { if (live) setLegs(r as LogbookEntry[]) }).catch(() => live && setLegs([]))
    return () => { live = false }
  }, [recent?.id])

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-surface-base">
      <TitleBar showLogo title="Career select">
        <span className="font-mono text-[0.8125rem] text-content-secondary" title={clock.label}>{clock.text}</span>
      </TitleBar>

      <div className="flex-1 overflow-y-auto">
        <div className="min-h-full flex items-center">
        <div className="w-full max-w-[780px] mx-auto px-6 py-8 flex flex-col gap-5">
          {recent ? (
            <Continue career={recent} livery={livery[recent.company_id]} legs={legs} onSelect={handleSelect} />
          ) : (
            <section className="tile p-8 animate-slide-up">
              <h2 className="font-display text-[2.125rem] leading-tight text-content-primary">Fly for an operator</h2>
              <p className="mt-3 max-w-[52ch] text-[0.875rem] text-content-secondary leading-relaxed">
                Pick a charter company and a home base. SkyLife then offers you trips,
                dispatches them with live weather and logs every leg from your simulator.
              </p>
              <button className="btn-primary btn-lg mt-8" onClick={() => navigate('/setup?slot=1')}>
                <Plus size={16} /> Start your first career
              </button>
            </section>
          )}

          <section className="tile overflow-hidden">
            <div className="flex items-baseline justify-between px-3 pt-4 pb-3">
              <h2 className="font-display text-[1.25rem] text-content-primary">Careers</h2>
              <span className="text-[0.75rem] text-content-tertiary">{filled.length} of 5 slots used</span>
            </div>
            <table className="ledger">
              <tbody>
                {careers.map((c, i) => (
                  <SlotRow key={i} slot={i + 1} career={c} livery={c ? livery[c.company_id] : undefined}
                    onSelect={handleSelect} onDelete={deleteCareer} />
                ))}
              </tbody>
            </table>
          </section>
        </div>
        </div>
      </div>

      <footer className="flex-shrink-0 px-10 py-2 flex items-center justify-between text-[max(11px,0.75rem)] text-content-tertiary border-t border-line-dim">
        <span className="text-content-ghost">SkyLife {version}</span>
        <SimStatus />
      </footer>
    </div>
  )
}
