import React, { useEffect, useState } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { CircleHelp, Lock, LogOut, Settings } from 'lucide-react'
import { WindowControls, Wordmark } from './TitleBar'
import HelpWindow from './HelpWindow'
import { useCareerStore } from '../store/careerStore'
import { useMissionStore } from '../store/missionStore'
import { useSimStore } from '../store/simStore'
import { useClock } from '../store/settingsStore'
import { getRankProgress } from '../lib/rankProgress'

const STAGE_LABEL: Record<string, string> = {
  parked: 'Parked', taxi_out: 'Taxi out', takeoff: 'Takeoff', climb: 'Climb', cruise: 'Cruise',
  descent: 'Descent', approach: 'Approach', landing: 'Landing', taxi_in: 'Taxi in', arrived: 'On blocks'
}

function BarClock() {
  const { text, label } = useClock(5000)
  return <span className="bar-strong app-no-drag" data-tip={label}>{text}</span>
}

export default function TopBar() {
  const { activeCareer, setActiveCareer } = useCareerStore()
  const { active, dispatchSigned, checkDispatchSigned } = useMissionStore()
  const { connected, simType, stage, altFt, groundspeedKt } = useSimStore()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [helpOpen, setHelpOpen] = useState(false)

  useEffect(() => {
    if (activeCareer?.id && active) checkDispatchSigned(activeCareer.id)
  }, [active?.id, activeCareer?.id, pathname])

  if (!activeCareer) return null

  const liveLock = !active ? 'Accept a trip to begin tracking' : !dispatchSigned ? 'Sign the dispatch release to begin tracking' : null
  const links = [
    { to: '/app/dashboard', label: 'Operations' },
    { to: '/app/dispatch', label: 'Dispatch' },
    { to: '/app/tracking', label: 'Live flight', locked: liveLock },
    { to: '/app/logbook', label: 'Logbook' },
    { to: '/app/fleet', label: 'Fleet' },
    { to: '/app/clients', label: 'Clients' },
    { to: '/app/profile', label: 'Pilot record' },
  ]
  const airborne = connected && stage !== 'parked' && stage !== 'arrived'
  const rank = getRankProgress(activeCareer)
  const simName = simType === 'xplane' ? 'X-Plane' : 'MSFS'

  return (
    <header className="topbar app-drag">
      <Wordmark />
      <nav className="app-no-drag" aria-label="Main">
        {links.map(l => l.locked ? (
          <span key={l.to} className="topbar-link locked" data-tip={l.locked} aria-disabled="true" aria-label={`${l.label}, locked: ${l.locked}`}>
            <span className="flex items-center gap-1 opacity-60">{l.label} <Lock size={11} aria-hidden /></span>
          </span>
        ) : (
          <NavLink key={l.to} to={l.to} className={({ isActive }) => `topbar-link${isActive ? ' on' : ''}`}>{l.label}</NavLink>
        ))}
      </nav>

      <div className="topbar-meta">
        {airborne && active && (
          <button className="app-no-drag bar-strong" onClick={() => navigate('/app/tracking')}>
            {STAGE_LABEL[stage] ?? stage}, {Math.round(altFt).toLocaleString()} ft, {Math.round(groundspeedKt)} kt
          </button>
        )}
        <span className="flex items-center gap-2">
          <span className={connected ? 'dot dot-live' : 'dot dot-idle'} aria-hidden />
          {connected ? `${simName} connected` : 'Sim offline'}
        </span>
        <NavLink to="/app/profile" className="app-no-drag flex items-center gap-2 min-w-0"
          data-tip={`${activeCareer.pilot_name}, ${rank.current.rank}`}>
          <span className="w-6 h-6 rounded-xs flex items-center justify-center text-[max(11px,0.6875rem)] font-bold"
            style={{ background: 'var(--sl-livery)', color: 'var(--sl-livery-ink)' }} aria-hidden>
            {activeCareer.company_name.slice(0, 1).toUpperCase()}
          </span>
          <span className="truncate hidden 2xl:inline"><span className="bar-strong">{activeCareer.pilot_name}</span>, {activeCareer.company_name}</span>
        </NavLink>
        <BarClock />
        <button aria-label="Help" data-tip="Help" aria-haspopup="dialog" className="app-no-drag" onClick={() => setHelpOpen(true)}><CircleHelp size={16} /></button>
        <NavLink to="/app/settings" aria-label="Settings" data-tip="Settings" className="app-no-drag"><Settings size={16} /></NavLink>
        <button aria-label="Switch career" data-tip="Switch career" className="app-no-drag"
          onClick={() => { setActiveCareer(null); navigate('/') }}><LogOut size={16} /></button>
      </div>
      <div className="self-start h-9"><WindowControls /></div>
      {helpOpen && <HelpWindow onClose={() => setHelpOpen(false)} />}
    </header>
  )
}
