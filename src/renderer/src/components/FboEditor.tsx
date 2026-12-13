import React, { useEffect, useState } from 'react'
import { Trash2, X, RotateCcw, Loader2 } from 'lucide-react'
import type { EditableFbos } from '../types'

const SOURCE_LABEL: Record<EditableFbos['source'], string> = {
  user: 'Your list',
  none: 'No FBOs on file for this airport',
}

export default function FboEditor({ icao, onClose, onSaved }: {
  icao: string
  onClose: () => void
  onSaved?: (data: EditableFbos) => void
}) {
  const [data, setData]     = useState<EditableFbos | null>(null)
  const [rows, setRows]     = useState<string[]>([])
  const [busy, setBusy]     = useState(false)
  const [error, setError]   = useState<string | null>(null)

  useEffect(() => {
    window.skylife.fbo.getEditable(icao)
      .then(d => { setData(d); setRows(d.fbos.length ? d.fbos : ['']) })
      .catch(e => setError((e as Error).message))
  }, [icao])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const run = async (action: () => Promise<EditableFbos>) => {
    setBusy(true); setError(null)
    try {
      const d = await action()
      onSaved?.(d)
      onClose()
    } catch (e) {
      setError((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
      setBusy(false)
    }
  }

  const save  = () => run(() => window.skylife.fbo.save(icao, rows.filter(r => r.trim())))
  const reset = () => run(() => window.skylife.fbo.reset(icao))
  const named = rows.filter(r => r.trim()).length

  return (
    <div className="tr-scrim" onClick={onClose}>
      <div className="tr" role="dialog" aria-label={`Edit FBOs at ${icao.toUpperCase()}`} style={{ width: 'min(460px, 100%)', height: 'auto', maxHeight: '85vh' }} onClick={e => e.stopPropagation()}>
        <div className="tr-bar">
          <div className="min-w-0">
            <h2>Edit FBOs at {icao.toUpperCase()}</h2>
            {data && <p className="ops-sub" style={{ color: data.source === 'user' ? 'var(--sl-amber)' : undefined }}>{SOURCE_LABEL[data.source]}</p>}
          </div>
          <button className="ops-link" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>

        {!data && !error ? (
          <div className="flex justify-center py-8"><Loader2 size={16} className="animate-spin" style={{ color: 'var(--sl-tx-3)' }} /></div>
        ) : (
          <>
            <div className="overflow-y-auto flex flex-col gap-2" style={{ padding: '1rem 1.3rem' }}>
              {rows.map((name, i) => (
                <div key={i} className="flex gap-2 items-center">
                  <input
                    value={name} onChange={e => setRows(rs => rs.map((r, j) => j === i ? e.target.value : r))}
                    placeholder="For example, Signature Teterboro"
                    className="field flex-1" style={{ padding: '0.45rem 0.65rem', fontSize: '0.95rem' }}
                  />
                  <button className="tr-lock" onClick={() => setRows(rs => rs.filter((_, j) => j !== i))} title="Remove" aria-label="Remove this FBO" style={{ color: 'var(--sl-tx-3)' }}>
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
              <button className="ops-link self-start mt-1" onClick={() => setRows(rs => [...rs, ''])}>Add an FBO</button>

              {named === 0 && <p className="ops-sub">Saving an empty list marks this airport as having no FBO.</p>}
              {error && <p className="ops-tag bad" role="alert" style={{ display: 'block' }}>{error}</p>}
            </div>

            <div className="tr-foot">
              {data?.source === 'user' ? (
                <button className="btn-neutral btn-sm" onClick={reset} disabled={busy} title="Remove your list for this airport">
                  <RotateCcw size={12} /> Clear my list
                </button>
              ) : <span />}
              <div className="flex gap-2">
                <button className="btn-neutral" onClick={onClose}>Cancel</button>
                <button className="btn-primary" onClick={save} disabled={busy || !data}>
                  {busy && <Loader2 size={13} className="animate-spin" />} Save
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
