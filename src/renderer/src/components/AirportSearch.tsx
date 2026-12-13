import React, { useEffect, useRef, useState } from 'react'

export interface AirportHit { ident: string; name: string; municipality: string | null; iso_country: string }

export default function AirportSearch({ placeholder, onPick, clearOnPick = false, autoFocus = false, className = '' }: {
  placeholder?: string; onPick: (a: AirportHit) => void; clearOnPick?: boolean; autoFocus?: boolean; className?: string
}) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<AirportHit[]>([])
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState(0)
  const seq = useRef(0)

  useEffect(() => {
    const term = q.trim()
    if (term.length < 2) { setHits([]); return }
    const mine = ++seq.current
    const t = setTimeout(async () => {
      const r = (await window.skylife.airports.search(term)) as (AirportHit & { type: string })[]
      if (mine !== seq.current) return
      const rank = (a: AirportHit & { type: string }) =>
        (a.ident === term.toUpperCase() ? 0 : 10) + ({ large_airport: 0, medium_airport: 1, small_airport: 2 }[a.type] ?? 3)
      setHits([...r].sort((a, b) => rank(a) - rank(b)).slice(0, 7)); setAt(0)
    }, 160)
    return () => clearTimeout(t)
  }, [q])

  const pick = (a: AirportHit) => {
    onPick(a); setOpen(false); setQ(clearOnPick ? '' : a.ident)
  }

  return (
    <div className={'relative ' + className}>
      <input
        value={q} autoFocus={autoFocus} placeholder={placeholder}
        onChange={e => { setQ(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={e => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setAt(i => Math.min(i + 1, hits.length - 1)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(i => Math.max(i - 1, 0)) }
          else if (e.key === 'Enter' && open && hits[at]) { e.preventDefault(); pick(hits[at]) }
          else if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false) }
        }}
        className="field" style={{ padding: '0.45rem 0.65rem', fontSize: '0.95rem' }}
      />
      {open && hits.length > 0 && (
        <div className="absolute left-0 right-0 mt-1 overflow-hidden" style={{ zIndex: 1000, background: 'var(--sl-surface-raised)', border: '1px solid var(--sl-wire-base)', animation: 'ops-fade .15s ease-out both' }}>
          {hits.map((a, i) => (
            <button key={a.ident} onMouseDown={e => { e.preventDefault(); pick(a) }} onMouseEnter={() => setAt(i)}
              className="w-full flex items-baseline gap-2 px-3 py-1.5 text-left"
              style={{ background: i === at ? 'var(--sl-blue-faint)' : undefined }}>
              <span className="font-semibold w-12 flex-shrink-0">{a.ident}</span>
              <span className="font-sans text-sm text-content-secondary truncate">{a.name}</span>
              <span className="font-sans text-caption text-content-tertiary ml-auto flex-shrink-0">{a.municipality}{a.municipality ? ', ' : ''}{a.iso_country}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
