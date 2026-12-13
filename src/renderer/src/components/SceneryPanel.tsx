import React, { useEffect, useState } from 'react'
import { FolderOpen, RefreshCw, Plus, X, RotateCcw } from 'lucide-react'
import SceneryMapModal from './SceneryMapModal'

type State = Awaited<ReturnType<typeof window.skylife.scenery.get>>

const field = {
  background: 'var(--sl-surface-base)',
  border: '1px solid var(--sl-wire-dim)',
  color: 'var(--sl-tx-1)',
}

export default function SceneryPanel() {
  const [st, setSt] = useState<State | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [add, setAdd] = useState('')
  const [showHidden, setShowHidden] = useState(false)
  const [mapOpen, setMapOpen] = useState(false)

  const refresh = () => window.skylife.scenery.get().then(setSt)
  useEffect(() => { refresh() }, [])

  const scan = async () => {
    setBusy(true); setMsg('')
    const r = await window.skylife.scenery.scan()
    setMsg(r.success ? `Found ${r.found} airport${r.found === 1 ? '' : 's'} in your Community folder.` : r.error ?? 'Scan failed.')
    setBusy(false); refresh()
  }
  const pick = async () => { if (await window.skylife.scenery.pickPath()) { await refresh(); scan() } }
  const useAuto = async () => { await window.skylife.scenery.setPath(''); refresh() }
  const addManual = async () => {
    const r = await window.skylife.scenery.add(add)
    if (r.success) setAdd('')
    setMsg(r.success ? '' : r.error ?? '')
    refresh()
  }

  if (!st) return null
  const hidden = st.entries.filter(e => e.hidden)
  const shown = st.entries.filter(e => !e.hidden)

  return (
    <div className="py-3">
      {mapOpen && <SceneryMapModal state={st} onClose={() => setMapOpen(false)} onChanged={refresh} />}
      <p className="font-sans text-sm" style={{ color: 'var(--sl-tx-1)' }}>Community folder</p>
      <p className="font-mono mt-0.5 mb-2.5 break-all" style={{ fontSize: 'max(11px,0.6875rem)', color: 'var(--sl-tx-3)' }}>
        {st.resolvedPath || 'Not found. Choose your Community folder.'}
        {st.customPath ? ' (custom)' : st.resolvedPath ? ' (auto-detected)' : ''}
      </p>
      <div className="flex gap-2 flex-wrap">
        <button onClick={pick} className="btn-neutral btn-sm"><FolderOpen size={10} /> Choose folder</button>
        {st.customPath && <button onClick={useAuto} className="btn-neutral btn-sm">Use auto-detect</button>}
        <button onClick={() => setMapOpen(true)} className="btn-neutral btn-sm">
          View mapping{st.unmapped.length > 0 && `, ${st.unmapped.length} unmatched`}
        </button>
        <button onClick={scan} disabled={busy || !st.resolvedPath} className="btn-ghost btn-sm">
          <RefreshCw size={10} className={busy ? 'animate-spin' : ''} /> {busy ? 'Scanning' : 'Scan now'}
        </button>
      </div>
      <p className="mt-2 text-[0.75rem] text-content-tertiary">
        {st.scannedAt ? `Last scan ${new Date(st.scannedAt).toLocaleString()}` : 'Not scanned yet'}
        {msg && <span style={{ color: 'var(--sl-blue)' }}>. {msg}</span>}
      </p>

      <div className="flex gap-2 mt-4">
        <input
          value={add}
          onChange={e => setAdd(e.target.value.toUpperCase())}
          onKeyDown={e => e.key === 'Enter' && add.trim() && addManual()}
          placeholder="Add an airport, e.g. KTEB"
          maxLength={7}
          className="flex-1 rounded-xl px-3.5 py-2 font-mono text-sm focus:outline-none"
          style={field}
        />
        <button onClick={addManual} disabled={!add.trim()} className="btn-ghost btn-sm disabled:opacity-30">
          <Plus size={10} /> Add
        </button>
      </div>

      <p className="mt-4 mb-1.5 text-[0.75rem] text-content-tertiary">
        {shown.length} {shown.length === 1 ? 'airport' : 'airports'} with scenery
      </p>
      <div className="max-h-56 overflow-y-auto rounded-md" style={{ border: '1px solid var(--sl-wire-dim)' }}>
        {shown.length === 0 && (
          <p className="px-3 py-3 text-[0.75rem] text-content-tertiary">None yet. Scan or add one.</p>
        )}
        {shown.map(e => (
          <div key={e.icao} className="flex items-center gap-3 px-3 py-1.5" style={{ borderBottom: '1px solid var(--sl-wire-dim)' }}>
            <span className="font-mono text-xs w-12" style={{ color: 'var(--sl-blue)' }}>{e.icao}</span>
            <span className="flex-1 min-w-0 truncate text-xs" style={{ color: 'var(--sl-tx-2)' }} title={e.pack}>{e.name}</span>
            <span className="text-[0.75rem] text-content-tertiary">{e.source === 'manual' ? 'Added by hand' : 'Scanned'}</span>
            <button onClick={() => window.skylife.scenery.remove(e.icao).then(refresh)} aria-label={`Remove ${e.icao}`} style={{ color: 'var(--sl-tx-3)' }}>
              <X size={12} />
            </button>
          </div>
        ))}
      </div>

      {hidden.length > 0 && (
        <div className="mt-2">
          <button onClick={() => setShowHidden(v => !v)} className="font-mono" style={{ fontSize: 'max(11px,0.6875rem)', color: 'var(--sl-tx-3)' }}>
            {showHidden ? 'Hide' : 'Show'} {hidden.length} removed
          </button>
          {showHidden && hidden.map(e => (
            <div key={e.icao} className="flex items-center gap-3 px-3 py-1" style={{ opacity: 0.6 }}>
              <span className="font-mono text-xs w-12">{e.icao}</span>
              <span className="flex-1 truncate text-xs">{e.name}</span>
              <button onClick={() => window.skylife.scenery.remove(e.icao, true).then(refresh)} title="Restore">
                <RotateCcw size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
