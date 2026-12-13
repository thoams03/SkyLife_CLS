import React, { useState, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Save, FlaskConical, Clock,
  FolderOpen, SlidersHorizontal, Trash2, Check,
  Info, User2, ChevronRight, MoveRight, Building2, Pencil, MapPin
} from 'lucide-react'
import FboEditor from '../components/FboEditor'
import SceneryPanel from '../components/SceneryPanel'
import { useCareerStore } from '../store/careerStore'
import { useSettingsStore } from '../store/settingsStore'
import { useNavigate } from 'react-router-dom'

function Segments({ value, options, onChange }: {
  value: string
  options: { value: string; label: string }[]
  onChange: (v: string) => void
}) {
  return (
    <div className="flex p-0.5 rounded-md" role="radiogroup"
      style={{ background: 'var(--sl-surface-base)', border: '1px solid var(--sl-wire-dim)' }}>
      {options.map(o => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          role="radio" aria-checked={value === o.value}
          className="px-3 py-1 rounded font-sans font-medium transition-colors duration-150"
          style={{
            fontSize: '0.75rem',
            background: value === o.value ? 'var(--sl-blue-faint)' : 'transparent',
            border: `1px solid ${value === o.value ? 'var(--sl-blue-border)' : 'transparent'}`,
            color: value === o.value ? 'var(--sl-blue)' : 'var(--sl-tx-3)',
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function SettingRow({ label, hint, last = false, children }: {
  label: string; hint?: string; last?: boolean; children: React.ReactNode
}) {
  return (
    <div
      className="flex items-center justify-between gap-4 py-3"
      style={last ? undefined : { borderBottom: '1px solid var(--sl-wire-dim)' }}
    >
      <div className="min-w-0">
        <p className="font-sans text-sm" style={{ color: 'var(--sl-tx-1)' }}>{label}</p>
        {hint && <p className="mt-0.5 text-[0.75rem] text-content-tertiary">{hint}</p>}
      </div>
      <div className="flex-shrink-0">{children}</div>
    </div>
  )
}

function AirportDataRow() {
  const [info, setInfo] = useState<{ applied: string | null; downloaded: string | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [progress, setProgress] = useState<{ step: number; total: number; text: string } | null>(null)
  const refresh = () => window.skylife.app.airportDataInfo().then(setInfo)
  useEffect(() => { refresh() }, [])
  useEffect(() => window.skylife.app.onAirportDataProgress(setProgress), [])

  const day = (v: string) => new Date(`${v}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  const waiting = info?.downloaded && info.downloaded > (info.applied ?? '') ? info.downloaded : null
  const update = async () => {
    setBusy(true); setError(''); setDone(''); setProgress(null)
    const r = await window.skylife.app.updateAirportData()
    if (!r.success) setError(r.error ?? 'Unknown error')
    else setDone(r.installed ? 'Airport data updated.' : 'Downloaded. A flight is in progress, so it installs when you next start SkyLife.')
    await refresh()
    setBusy(false)
  }

  return (
    <div className="flex items-start justify-between gap-4 py-3" style={{ borderBottom: '1px solid var(--sl-wire-dim)' }}>
      <div className="min-w-0 flex-1" role="status">
        <p className="font-sans text-sm" style={{ color: 'var(--sl-tx-1)' }}>Airport data</p>
        <p className="mt-1 text-[0.75rem] text-content-tertiary">
          OurAirports, dated {info?.applied ? day(info.applied) : 'None'}
        </p>
        {busy && <div className="mt-2">
          <p className="text-[0.75rem] text-content-secondary">
            {progress ? `${progress.text}, step ${progress.step + 1} of ${progress.total}` : 'Starting'}
          </p>
          <div className="mt-1.5 h-[2px]" style={{ background: 'var(--sl-wire-dim)' }}>
            <div className="h-full origin-left transition-transform duration-200 motion-reduce:transition-none"
              style={{ background: 'var(--sl-tx-1)', transform: `scaleX(${progress ? (progress.step + 1) / progress.total : 0})` }} />
          </div>
        </div>}
        {!busy && done && <p className="mt-1 text-[0.75rem]" style={{ color: 'var(--sl-green)' }}>{done}</p>}
        {!busy && !done && waiting && <p className="mt-1 text-[0.75rem]" style={{ color: 'var(--sl-green)' }}>
          Downloaded data dated {day(waiting)}. Restart SkyLife to apply it.
        </p>}
        {error && <p className="mt-1 text-[0.75rem]" style={{ color: 'var(--sl-red)' }}>
          Update failed. {error}
        </p>}
      </div>
      <button className="btn-ghost flex-shrink-0" onClick={update} disabled={busy}>
        {busy ? 'Updating' : 'Update'}
      </button>
    </div>
  )
}

function Section({ icon: Icon, title, danger = false, dev = false, children }: {
  icon: React.ElementType; title: string
  danger?: boolean; dev?: boolean; children: React.ReactNode
}) {
  const accent = danger ? 'var(--sl-red)' : 'var(--sl-amber)'
  return (
    <div className="tile overflow-hidden"
      style={danger ? { borderColor: 'var(--sl-red-border)' } : dev ? { borderColor: 'var(--sl-amber-border)' } : undefined}>
      <div className="flex items-center gap-2 px-4 py-3"
        style={{ borderBottom: '1px solid var(--sl-wire-dim)' }}>
        <Icon size={14} style={{ color: danger || dev ? accent : 'var(--sl-tx-3)' }} aria-hidden />
        <h2 className="font-display text-[1.0625rem]"
          style={{ color: danger || dev ? accent : 'var(--sl-tx-1)' }}>
          {title}
        </h2>
      </div>
      <div className="px-4">{children}</div>
    </div>
  )
}

export default function Settings() {
  const { activeCareer, loadCareers } = useCareerStore()
  const { patch: patchSettings } = useSettingsStore()
  const navigate = useNavigate()

  const [simbriefId, setSimbriefId]     = useState('')
  const [simbriefSaved, setSimbriefSaved] = useState(false)
  const [theme, setTheme]               = useState('dark')
  const [clockMode, setClockMode]       = useState('zulu')
  const [timeFormat, setTimeFormat]     = useState('24h')
  const [altimeter, setAltimeter]       = useState('inhg')
  const [temperature, setTemperature]   = useState('f')
  const [appVersion, setAppVersion]     = useState('')
  const [dataFolder, setDataFolder]     = useState('')
  const devToolsAvailable = 'seedData' in window.skylife.dev
  const [devMode, setDevMode]           = useState(() => localStorage.getItem('sl_dev_mode') === '1')
  const [seedStatus, setSeedStatus]     = useState<'idle'|'seeding'|'done'|'error'>('idle')
  const [resetConfirm, setResetConfirm] = useState(false)
  const [resetting, setResetting]       = useState(false)
  const [moveNote, setMoveNote]         = useState('')
  const [moveStatus, setMoveStatus]     = useState<'idle'|'moving'|'done'|'error'>('idle')
  const [fboIcao, setFboIcao]           = useState('')
  const [fboEditing, setFboEditing]     = useState<string | null>(null)
  const [fboSaved, setFboSaved]         = useState<string | null>(null)

  const toggleDevMode = () => {
    const next = !devMode
    setDevMode(next)
    next ? localStorage.setItem('sl_dev_mode', '1') : localStorage.removeItem('sl_dev_mode')
  }

  useEffect(() => {
    const g = window.skylife.settings.get
    if (activeCareer) g('simbriefId', activeCareer.id).then(v => { if (v) setSimbriefId(v) })
    g('theme').then(v       => { if (v) setTheme(v)       })
    g('clockMode').then(v   => { if (v) setClockMode(v)   })
    g('timeFormat').then(v  => { if (v) setTimeFormat(v)  })
    g('altimeter').then(v   => { if (v) setAltimeter(v)   })
    g('temperature').then(v => { if (v) setTemperature(v) })
    window.skylife.app.version().then(v  => setAppVersion(v as string))
    window.skylife.app.dataFolder().then(v => setDataFolder(v))
  }, [activeCareer])

  const save = (key: string, val: string) => window.skylife.settings.set(key, val)
  const handleTheme       = (v: string) => {
    setTheme(v)
    save('theme', v)
    document.documentElement.setAttribute('data-theme', v)
    patchSettings({ theme: v as 'dark'|'light' })
  }
  const handleClockMode   = (v: string) => { setClockMode(v);   save('clockMode', v);   patchSettings({ clockMode:   v as 'zulu'|'local'    }) }
  const handleTimeFormat  = (v: string) => { setTimeFormat(v);  save('timeFormat', v);  patchSettings({ timeFormat:  v as '24h'|'12h'       }) }
  const handleAltimeter   = (v: string) => { setAltimeter(v);   save('altimeter', v);   patchSettings({ altimeter:   v as 'inhg'|'hpa'      }) }
  const handleTemperature = (v: string) => { setTemperature(v); save('temperature', v); patchSettings({ temperature: v as 'f'|'c'           }) }
  const handleSaveSimbrief = async () => {
    if (!activeCareer) return
    await window.skylife.settings.set('simbriefId', simbriefId, activeCareer.id)
    setSimbriefSaved(true)
    setTimeout(() => setSimbriefSaved(false), 2000)
  }

  const handleReset = async () => {
    if (!activeCareer) return
    setResetting(true)
    await window.skylife.career.delete(activeCareer.slot)
    await loadCareers()
    navigate('/')
  }

  return (
    <div className="h-full flex flex-col overflow-hidden" style={{ background: 'var(--sl-surface-base)' }}>

      <div className="flex-1 overflow-y-auto p-6">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: [0.25, 0.46, 0.45, 0.94] }}
          className="space-y-4"
        >

          <div className="grid grid-cols-2 gap-4 items-start">

            <div className="space-y-4">

              <Section icon={User2} title="Career">
                {activeCareer && (
                  <div className="flex items-center gap-3 py-3"
                    style={{ borderBottom: '1px solid var(--sl-wire-dim)' }}>
                    <div
                      className="w-9 h-9 rounded-full flex items-center justify-center font-mono font-black flex-shrink-0"
                      style={{ background: 'var(--sl-blue-faint)', border: '1px solid var(--sl-blue-border)', color: 'var(--sl-blue)', fontSize: '0.75rem' }}
                    >
                      {activeCareer.pilot_name.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-sans font-semibold text-sm truncate" style={{ color: 'var(--sl-tx-1)' }}>
                        {activeCareer.pilot_name}
                      </p>
                      <p className="font-mono truncate" style={{ fontSize: 'max(11px,0.6875rem)', color: 'var(--sl-tx-4)' }}>
                        {activeCareer.rank}, {activeCareer.company_name}
                      </p>
                    </div>
                    <ChevronRight size={12} style={{ color: 'var(--sl-tx-4)', flexShrink: 0 }}/>
                  </div>
                )}
                <div className="py-3">
                  <p className="font-sans text-sm mb-1" style={{ color: 'var(--sl-tx-1)' }}>SimBrief pilot ID</p>
                  <p className="mb-2.5 text-[0.75rem] text-content-tertiary">
                    On simbrief.com, open Account and then Settings
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={simbriefId}
                      onChange={e => setSimbriefId(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && handleSaveSimbrief()}
                      placeholder="e.g. 123456"
                      className="field flex-1 font-mono"
                    />
                    <button
                      onClick={handleSaveSimbrief}
                      disabled={!activeCareer}
                      className="btn-ghost flex-shrink-0"
                    >
                      {simbriefSaved ? <Check size={13}/> : <Save size={13}/>}
                      {simbriefSaved ? 'Saved' : 'Save'}
                    </button>
                  </div>
                </div>
              </Section>

              <Section icon={MapPin} title="Scenery">
                <SceneryPanel />
              </Section>

              <Section icon={Building2} title="FBO data">
                <div className="py-3">
                  <p className="font-sans text-sm mb-1" style={{ color: 'var(--sl-tx-1)' }}>Edit an airport's FBOs</p>
                  <p className="mb-2.5 text-[0.75rem] text-content-tertiary">
                    Add, rename or remove an FBO. Changes are saved to fbos.user.json in the data folder.
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={fboIcao}
                      onChange={e => setFboIcao(e.target.value.toUpperCase())}
                      onKeyDown={e => e.key === 'Enter' && fboIcao.trim() && setFboEditing(fboIcao.trim())}
                      placeholder="ICAO, e.g. KTEB"
                      maxLength={7}
                      className="field flex-1 font-mono"
                    />
                    <button
                      onClick={() => setFboEditing(fboIcao.trim())}
                      disabled={!fboIcao.trim()}
                      className="btn-ghost flex-shrink-0"
                    >
                      {fboSaved ? <Check size={13}/> : <Pencil size={13}/>}
                      {fboSaved ? `${fboSaved} saved` : 'Edit'}
                    </button>
                  </div>
                </div>
              </Section>
              <AnimatePresence>
                {fboEditing && (
                  <FboEditor
                    icao={fboEditing}
                    onClose={() => setFboEditing(null)}
                    onSaved={d => { setFboSaved(d.icao); setTimeout(() => setFboSaved(null), 2500) }}
                  />
                )}
              </AnimatePresence>

            </div>

            <div className="space-y-4">

              <Section icon={Clock} title="Display">
                <SettingRow label="Theme">
                  <Segments
                    value={theme}
                    options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]}
                    onChange={handleTheme}
                  />
                </SettingRow>
                <SettingRow label="Clock" hint="Time zone for every timestamp in the app">
                  <Segments
                    value={clockMode}
                    options={[{ value: 'zulu', label: 'Zulu' }, { value: 'local', label: 'Local' }]}
                    onChange={handleClockMode}
                  />
                </SettingRow>
                <SettingRow label="Time format" last>
                  <Segments
                    value={timeFormat}
                    options={[{ value: '24h', label: '24h' }, { value: '12h', label: '12h' }]}
                    onChange={handleTimeFormat}
                  />
                </SettingRow>
              </Section>

              <Section icon={SlidersHorizontal} title="Units">
                <SettingRow label="Altimeter" hint="QNH in weather briefings and dispatch">
                  <Segments
                    value={altimeter}
                    options={[{ value: 'inhg', label: 'inHg' }, { value: 'hpa', label: 'hPa' }]}
                    onChange={handleAltimeter}
                  />
                </SettingRow>
                <SettingRow label="Temperature" hint="Weather readouts" last>
                  <Segments
                    value={temperature}
                    options={[{ value: 'f', label: '°F' }, { value: 'c', label: '°C' }]}
                    onChange={handleTemperature}
                  />
                </SettingRow>
              </Section>

              <Section icon={Info} title="About">
                <SettingRow label="Version">
                  <span
                    className="font-mono"
                    style={{
                      fontSize: 'max(11px,0.6875rem)', color: 'var(--sl-tx-3)',
                      background: 'var(--sl-surface-base)',
                      border: '1px solid var(--sl-wire-dim)',
                      borderRadius: 6, padding: '3px 10px',
                    }}
                  >
                    v{appVersion}
                  </span>
                </SettingRow>
                <SettingRow label="Map data">
                  <span className="font-mono" style={{ fontSize: 'max(11px,0.6875rem)', color: 'var(--sl-tx-3)' }}>
                    OpenFreeMap © OpenMapTiles, data from OpenStreetMap
                  </span>
                </SettingRow>
                <AirportDataRow />
                <div className="flex items-start justify-between gap-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-sans text-sm" style={{ color: 'var(--sl-tx-1)' }}>Data folder</p>
                    {dataFolder && (
                      <button
                        onClick={() => navigator.clipboard.writeText(dataFolder)}
                        title="Click to copy full path"
                        className="flex items-center gap-1.5 mt-2 px-2.5 py-1.5 rounded-lg transition-all duration-150 w-full text-left"
                        style={{ background: 'var(--sl-surface-hover)', border: '1px solid var(--sl-wire-dim)' }}
                        onMouseEnter={e => (e.currentTarget.style.borderColor = 'var(--sl-wire-base)')}
                        onMouseLeave={e => (e.currentTarget.style.borderColor = 'var(--sl-wire-dim)')}
                      >
                        <FolderOpen size={10} style={{ color: 'var(--sl-tx-4)', flexShrink: 0 }}/>
                        <span
                          className="font-mono"
                          style={{ fontSize: 'max(11px,0.6875rem)', color: 'var(--sl-tx-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                        >
                          {dataFolder}
                        </span>
                      </button>
                    )}
                    {moveStatus === 'done' && (
                      <p className="font-mono mt-1" style={{ fontSize: 'max(11px,0.6875rem)', color: 'var(--sl-green)' }}>
                        Data moved. Restart SkyLife to use the new folder. {moveNote}
                      </p>
                    )}
                    {moveStatus === 'error' && (
                      <p className="font-mono mt-1" style={{ fontSize: 'max(11px,0.6875rem)', color: 'var(--sl-red)' }}>
                        {moveNote || 'Move failed. Check that the folder is writable.'}
                      </p>
                    )}
                  </div>
                  <button
                    onClick={async () => {
                      setMoveStatus('moving')
                      const res = await window.skylife.app.moveDataFolder()
                      if (res.canceled) { setMoveStatus('idle'); return }
                      const { error, warning } = res as { error?: string; warning?: string }
                      setMoveNote(error ?? warning ?? '')
                      if (res.success && res.path) {
                        setDataFolder(res.path)
                        setMoveStatus('done')
                      } else {
                        setMoveStatus('error')
                        setTimeout(() => setMoveStatus('idle'), 8000)
                      }
                    }}
                    disabled={moveStatus === 'moving'}
                    className="btn-ghost btn-sm flex-shrink-0"
                  >
                    {moveStatus === 'done' ? <Check size={11}/> : <MoveRight size={11}/>}
                    {moveStatus === 'moving' ? 'Moving' : moveStatus === 'done' ? 'Moved' : 'Move folder'}
                  </button>
                </div>
              </Section>

            </div>
          </div>


          {devToolsAvailable && devMode && (
            <Section icon={FlaskConical} title="Developer tools" dev>
              <div className="flex items-center justify-between gap-6 py-3">
                <div>
                  <p className="font-sans text-sm" style={{ color: 'var(--sl-tx-1)' }}>Seed demo data</p>
                  <p className="mt-0.5 text-[0.75rem] text-content-tertiary">
                    Populates the logbook with 18 realistic sample flights with altitude and speed profiles
                  </p>
                </div>
                <button
                  disabled={!activeCareer || seedStatus === 'seeding'}
                  onClick={async () => {
                    if (!activeCareer) return
                    setSeedStatus('seeding')
                    try {
                      const res = await window.skylife.dev.seedData(activeCareer.id) as { success: boolean }
                      setSeedStatus(res.success ? 'done' : 'error')
                    } catch { setSeedStatus('error') }
                    setTimeout(() => setSeedStatus('idle'), 3000)
                  }}
                  className="btn-ghost flex-shrink-0"
                >
                  <FlaskConical size={13}/>
                  {seedStatus === 'seeding' ? 'Seeding' : seedStatus === 'done' ? 'Seeded' : seedStatus === 'error' ? 'Error' : 'Seed demo data'}
                </button>
              </div>
            </Section>
          )}

          <Section icon={Trash2} title="Delete this career" danger>
            <div className="flex items-center justify-between gap-6 py-3">
              <div>
                <p className="font-sans text-sm" style={{ color: 'var(--sl-tx-1)' }}>Delete career</p>
                <p className="mt-0.5 text-[0.75rem] text-content-tertiary">
                  Removes this career, its logbook and its clients for good. There is no undo.
                </p>
              </div>
              {!resetConfirm ? (
                <button
                  onClick={() => setResetConfirm(true)}
                  disabled={!activeCareer}
                  className="btn-danger flex-shrink-0"
                >
                  <Trash2 size={13}/> Delete career
                </button>
              ) : (
                <div className="flex items-center gap-2 flex-shrink-0">
                  <p className="font-sans text-sm" style={{ color: 'var(--sl-tx-3)' }}>Delete for good?</p>
                  <button onClick={handleReset} disabled={resetting}
                    className="btn-danger">
                    {resetting ? 'Deleting' : 'Delete for good'}
                  </button>
                  <button onClick={() => setResetConfirm(false)}
                    className="btn-ghost">
                    Keep career
                  </button>
                </div>
              )}
            </div>
          </Section>

          {devToolsAvailable && <div className="flex items-center justify-between px-1 pt-1 pb-3">
            <div>
              <p className="font-sans text-xs font-medium" style={{ color: 'var(--sl-tx-4)' }}>Developer mode</p>
              <p className="font-mono" style={{ fontSize: 'max(11px,0.6875rem)', color: 'var(--sl-tx-4)', opacity: 0.6, marginTop: 2 }}>
                {devMode ? 'Developer tools visible above' : 'Shows seed data and test tools'}
              </p>
            </div>
            <button
              onClick={toggleDevMode}
              role="switch" aria-checked={devMode} aria-label="Developer mode"
              className="relative flex-shrink-0 rounded-full transition-colors duration-200"
              style={{ width: 36, height: 20, background: devMode ? 'var(--sl-amber)' : 'var(--sl-wire-base)' }}
            >
              <span
                className="absolute top-0.5 rounded-full bg-[var(--sl-tx-1)] transition-all duration-200"
                style={{ width: 16, height: 16, left: devMode ? '1.125rem' : '0.125rem' }}
              />
            </button>
          </div>}

        </motion.div>
      </div>
    </div>
  )
}
