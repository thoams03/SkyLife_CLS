import React, { useState } from 'react'
import { X } from 'lucide-react'

type State = Awaited<ReturnType<typeof window.skylife.scenery.get>>

const rowStyle = { borderBottom: '1px solid var(--sl-wire-dim)' }

function PackRow({ pack, codes, name, onSave }: {
  pack: string; codes: string; name?: string; onSave: (pack: string, codes: string) => void
}) {
  const [val, setVal] = useState(codes)
  const changed = val.trim().toUpperCase() !== codes
  return (
    <div className="flex items-center gap-3 px-4 py-1.5" style={rowStyle}>
      <input
        value={val}
        onChange={e => setVal(e.target.value.toUpperCase())}
        onKeyDown={e => e.key === 'Enter' && changed && onSave(pack, val)}
        placeholder="ICAO" title="One or more ICAO codes, separated by spaces"
        className="w-28 rounded-lg px-2 py-1 font-mono text-xs focus:outline-none flex-shrink-0"
        style={{ background: 'var(--sl-surface-base)', border: `1px solid ${changed ? 'var(--sl-blue-border)' : 'var(--sl-wire-dim)'}`, color: 'var(--sl-blue)' }}
      />
      <span className="flex-1 min-w-0 truncate text-xs" style={{ color: 'var(--sl-tx-1)' }}>
        {name || <span style={{ color: 'var(--sl-tx-3)' }}>No airport assigned</span>}
        <span style={{ color: 'var(--sl-tx-3)' }} title={pack}> ({pack})</span>
      </span>
      {changed
        ? <button onClick={() => onSave(pack, val)} className="btn-ghost btn-sm">{codes ? 'SAVE' : 'SET ICAO'}</button>
        : <span className="font-mono flex-shrink-0" style={{ fontSize: 'max(11px,0.6875rem)', color: codes ? 'var(--sl-green)' : 'var(--sl-amber)' }}>FOUND</span>}
      <button onClick={() => onSave(pack, '')} className="btn-neutral btn-sm" title="Not an airport; stop listing it">Ignore</button>
    </div>
  )
}

export default function SceneryMapModal({ state, onClose, onChanged }: {
  state: State; onClose: () => void; onChanged: () => void
}) {
  const [err, setErr] = useState('')

  const save = async (pack: string, codes: string) => {
    const r = await window.skylife.scenery.mapPack(pack, codes)
    setErr(r.success ? '' : r.error ?? '')
    if (r.success) onChanged()
  }
  const undo = async (pack: string) => {
    await window.skylife.scenery.unmapPack(pack)
    await window.skylife.scenery.scan()
    onChanged()
  }

  const live = state.entries.filter(e => !e.hidden)
  const byPack = new Map<string, typeof live>()
  for (const e of live) if (e.pack) byPack.set(e.pack, [...(byPack.get(e.pack) ?? []), e])
  const loose = live.filter(e => !e.pack)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-8" style={{ background: 'rgba(14,13,12,0.6)' }} onClick={onClose}>
      <div className="tile w-full max-w-3xl max-h-full flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3" style={rowStyle}>
          <h2 className="font-sans font-semibold text-sm" style={{ color: 'var(--sl-tx-1)' }}>
            Scenery mapping, {live.length} airports{state.unmapped.length > 0 && `, ${state.unmapped.length} need an ICAO`}
          </h2>
          <button onClick={onClose} style={{ color: 'var(--sl-tx-3)' }}><X size={14} /></button>
        </div>

        <div className="overflow-y-auto">
          <p className="px-4 pt-3 pb-1 font-mono" style={{ fontSize: 'max(11px,0.6875rem)', color: 'var(--sl-tx-3)' }}>
            Edit any code to correct a wrong match. Use spaces for packs covering several airports.
          </p>
          {err && <p className="px-4 py-2 font-mono" style={{ fontSize: 'max(11px,0.6875rem)', color: 'var(--sl-red)' }}>{err}</p>}

          {state.unmapped.map(pack => <PackRow key={pack} pack={pack} codes="" onSave={save} />)}
          {[...byPack].map(([pack, es]) => (
            <PackRow key={pack + es.map(e => e.icao).join()} pack={pack}
              codes={es.map(e => e.icao).join(' ')} name={es.map(e => e.name).join(', ')} onSave={save} />
          ))}

          {loose.length > 0 && (
            <>
              <p className="px-4 pt-3 pb-1 font-mono" style={{ fontSize: 'max(11px,0.6875rem)', color: 'var(--sl-tx-3)' }}>ADDED BY HAND (NO FOLDER)</p>
              {loose.map(e => (
                <div key={e.icao} className="flex items-center gap-3 px-4 py-1.5" style={rowStyle}>
                  <span className="font-mono text-xs w-28" style={{ color: 'var(--sl-blue)' }}>{e.icao}</span>
                  <span className="flex-1 truncate text-xs" style={{ color: 'var(--sl-tx-1)' }}>{e.name}</span>
                  <span className="font-mono" style={{ fontSize: 'max(11px,0.6875rem)', color: 'var(--sl-tx-3)' }}>MANUAL</span>
                </div>
              ))}
            </>
          )}

          {state.ignored.length > 0 && (
            <>
              <p className="px-4 pt-3 pb-1 font-mono" style={{ fontSize: 'max(11px,0.6875rem)', color: 'var(--sl-tx-3)' }}>IGNORED FOLDERS</p>
              {state.ignored.map(pack => (
                <div key={pack} className="flex items-center gap-3 px-4 py-1.5" style={{ ...rowStyle, opacity: 0.7 }}>
                  <span className="flex-1 truncate text-xs" title={pack}>{pack}</span>
                  <button onClick={() => undo(pack)} className="btn-neutral btn-sm">Undo</button>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
