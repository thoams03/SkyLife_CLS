import React, { useEffect, useState } from 'react'

export default function OfferFilters({ careerId, types, open, busy, onSaved }: {
  careerId: number; types: string[]; open: boolean; busy: boolean; onSaved: () => void
}) {
  const [saved, setSaved] = useState<{ types: string[] | null; scenery: boolean }>({ types: null, scenery: false })
  const [picked, setPicked] = useState<string[] | null>(null)
  const [scenery, setScenery] = useState(false)
  const [count, setCount] = useState(0)

  useEffect(() => {
    let live = true
    Promise.all([
      window.skylife.settings.get('offerTypes', careerId),
      window.skylife.settings.get('offerSceneryOnly'),
      window.skylife.scenery.get(),
    ]).then(([t, s, list]) => {
      if (!live) return
      let parsed: unknown
      try { parsed = JSON.parse(t ?? 'null') } catch { parsed = null }
      setSaved({ types: Array.isArray(parsed) ? parsed : null, scenery: s === 'true' })
      setScenery(s === 'true')
      setPicked(null)
      setCount(list.entries.filter(e => !e.hidden).length)
    })
    return () => { live = false }
  }, [careerId, open])

  const stored = types.filter(t => saved.types?.includes(t))
  const savedTypes = stored.length ? stored : types
  const chosen = picked ?? savedTypes

  const apply = async () => {
    await window.skylife.settings.set('offerTypes', JSON.stringify(chosen.length === types.length ? null : chosen), careerId)
    await window.skylife.settings.set('offerSceneryOnly', String(scenery))
    setSaved({ types: chosen, scenery })
    setPicked(null)
    onSaved()
  }

  if (!open) {
    const parts = [
      savedTypes.length < types.length && savedTypes.join(', '),
      saved.scenery && 'scenery airports only',
    ].filter(Boolean)
    return parts.length ? <p className="ops-sub mb-2">Filtered to {parts.join('; ')}</p> : null
  }

  return (
    <div className="mb-3">
      <fieldset className="grid gap-1.5">
        <legend className="ops-sub mb-1.5">Aircraft you want offers for (at least one)</legend>
        {types.map(t => {
          const on = chosen.includes(t)
          return (
            <label key={t} className="tr-check">
              <input type="checkbox" checked={on} disabled={on && chosen.length === 1}
                onChange={() => setPicked(types.filter(x => x === t ? !on : chosen.includes(x)))} />
              <span>{t}</span>
            </label>
          )
        })}
      </fieldset>
      <label className="tr-check mt-3" style={{ opacity: count || scenery ? 1 : 0.5 }}>
        <input type="checkbox" checked={scenery} disabled={!count && !scenery} onChange={e => setScenery(e.target.checked)} />
        <span>Only airports I have scenery for<span className="ops-sub">{count ? `${count} airports. Your current airport is always allowed.` : 'Scan your Community folder in Settings first'}</span></span>
      </label>
      <button className="btn-neutral w-full mt-3" disabled={busy} onClick={apply}>Save and replace offers</button>
    </div>
  )
}
