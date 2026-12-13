import React, { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { CircleMarker, MapContainer, Tooltip } from 'react-leaflet'
import { ArrowRight, Check } from 'lucide-react'
import TitleBar from '../components/TitleBar'
import BaseTiles from '../components/BaseTiles'
import { Fit } from '../components/RouteParts'
import { LiveryMark } from './Home'
import { useCareerStore } from '../store/careerStore'
import { RANK_LADDER } from '../lib/rankProgress'

type FleetType = { type: string; category: string; tails: string[] }
type Company = { id: string; name: string; callsign?: string; accentColor?: string; domiciles: string[]; fleet: FleetType[] }
type Base = { icao: string; city: string; text: string }
type Pos = { latitude_deg: number | null; longitude_deg: number | null; municipality: string | null }

const sentence = (cat: string) => (cat.charAt(0).toUpperCase() + cat.slice(1)).replace(/_/g, ' ')
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

const defaultType = (c: Company) => c.fleet.reduce((a, b) => (b.tails.length > a.tails.length ? b : a)).type

const toBase = (d: string): Base => {
  const [icao, ...rest] = d.split(' - ')
  return { icao: icao.trim(), city: rest.join(' - ').trim(), text: d.toLowerCase() }
}

export default function SetupWizard() {
  const [searchParams] = useSearchParams()
  const slot = parseInt(searchParams.get('slot') ?? '1')
  const navigate = useNavigate()
  const { loadCareers, setActiveCareer } = useCareerStore()

  const [pilotName, setPilotName] = useState('')
  const [simbriefId, setSimbriefId] = useState('')
  const [companies, setCompanies] = useState<Company[] | null>(null)
  const [company, setCompany] = useState<Company | null>(null)
  const [base, setBase] = useState('')
  const [search, setSearch] = useState('')
  const [positions, setPositions] = useState<Record<string, Pos>>({})
  const [isCreating, setIsCreating] = useState(false)
  const [error, setError] = useState('')
  const picked = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    ;(window.skylife.company.list() as Promise<Company[]>)
      .then(setCompanies)
      .catch(() => { setCompanies([]); setError('Could not read the company files.') })
  }, [])

  const bases = company?.domiciles.map(toBase) ?? []

  useEffect(() => {
    setPositions({})
    if (!company) return
    let live = true
    Promise.all(company.domiciles.map(async d => {
      const { icao } = toBase(d)
      return [icao, await window.skylife.airportInfo(icao).catch(() => null)] as const
    })).then(rows => { if (live) setPositions(Object.fromEntries(rows.filter(r => r[1])) as Record<string, Pos>) })
    return () => { live = false }
  }, [company])

  useEffect(() => { picked.current?.scrollIntoView({ block: 'nearest' }) }, [base])

  const chooseCompany = (c: Company) => {
    setCompany(c)
    setSearch('')
    if (!c.domiciles.some(d => toBase(d).icao === base)) setBase('')
  }

  const cityOf = (b: Base) => b.city || positions[b.icao]?.municipality || ''
  const at = (icao: string): [number, number] | null => {
    const p = positions[icao]
    return p?.latitude_deg != null && p.longitude_deg != null ? [p.latitude_deg, p.longitude_deg] : null
  }
  const markers = bases.filter(b => at(b.icao)).sort((a, b) => Number(a.icao === base) - Number(b.icao === base))
  const shown = bases.filter(b => b.text.includes(search.trim().toLowerCase()))
  const chosenBase = bases.find(b => b.icao === base)

  const name = pilotName.trim()
  const missing = [name.length < 2 && 'your name', !company && 'an operator', !base && 'a home base'].filter(Boolean)

  const handleCreate = async () => {
    if (!company || missing.length) return
    setIsCreating(true)
    setError('')
    try {
      const res = await window.skylife.career.create({
        slot,
        pilotName: name,
        companyId: company.id,
        companyName: company.name,
        rank: RANK_LADDER[0].rank,
        aircraftType: defaultType(company),
        currentBase: base,
        simbriefPilotId: simbriefId.trim() || undefined,
      })
      if (!res.success) throw new Error(res.error)
      await loadCareers()
      const career = useCareerStore.getState().careers[slot - 1]
      if (!career) return navigate('/')
      setActiveCareer(career)
      navigate('/app/dashboard')
    } catch (err) {
      setError(`The career was not created. ${err instanceof Error ? err.message : ''}`)
      setIsCreating(false)
    }
  }

  return (
    <div className="flex flex-col h-screen bg-surface-base overflow-hidden">
      <TitleBar title={`New career, slot ${slot}`} />

      <div className="flex-1 min-h-0 overflow-auto">
        <div className="ops nc">
          <div className="ops-col">
            <section className="ops-section">
              <div className="ops-head"><h2>Pilot</h2></div>
              <label className="nc-label" htmlFor="nc-name">Your name</label>
              <input id="nc-name" className="field nc-field" value={pilotName} autoFocus maxLength={60}
                placeholder="First Last" onChange={e => setPilotName(e.target.value)} />
              <span className="ops-sub">Shown on your logbook, dispatch sheets and mission records.</span>

              <label className="nc-label mt-3" htmlFor="nc-simbrief">SimBrief Pilot ID <span className="ops-muted">(optional)</span></label>
              <input id="nc-simbrief" className="field nc-field font-mono" value={simbriefId}
                placeholder="123456" onChange={e => setSimbriefId(e.target.value)} />
              <span className="ops-sub">Pulls your SimBrief flight plans. You can change it later in Settings.</span>
            </section>

            <section className="ops-section">
              <div className="ops-head"><h2>Operator</h2></div>
              {companies?.map(c => {
                const on = company?.id === c.id
                return (
                  <button key={c.id} className={`nc-pick nc-operator ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => chooseCompany(c)}>
                    <LiveryMark name={c.name} color={c.accentColor} size={36} />
                    <span className="min-w-0 flex-1">
                      <b className="block truncate">{c.name}</b>
                      <span className="ops-sub">
                        {c.callsign ? `${c.callsign}, ` : ''}{c.fleet.reduce((n, f) => n + f.tails.length, 0)} aircraft, {plural(c.domiciles.length, 'base')}
                      </span>
                    </span>
                    {on && <Check size={16} aria-hidden />}
                  </button>
                )
              })}
              {companies?.length === 0 && <p className="ops-muted">No operators found.</p>}
              <span className="ops-sub mt-2">Add your own as JSON files in the companies folder beside your data, then restart.</span>
            </section>
          </div>

          <div className="ops-mid">
            <div className="ops-map">
              <MapContainer center={[35, -50]} zoom={3} zoomSnap={0.25} zoomControl={false} attributionControl={false} style={{ height: '100%', width: '100%' }}>
                <BaseTiles />
                <Fit points={markers.map(b => at(b.icao)!)} />
                {markers.map(b => {
                  const on = b.icao === base
                  return (
                    <CircleMarker key={`${company!.id}-${b.icao}-${on}`} center={at(b.icao)!} radius={on ? 8 : 4.5}
                      pathOptions={{ color: 'var(--sl-blue)', weight: 1.5, fillColor: on ? 'var(--sl-blue)' : 'var(--sl-surface-raised)', fillOpacity: 1 }}
                      eventHandlers={{ click: () => { setSearch(''); setBase(b.icao) } }}>
                      <Tooltip permanent={on} direction="top" offset={[0, -6]}>{b.icao}{cityOf(b) ? ` ${cityOf(b)}` : ''}</Tooltip>
                    </CircleMarker>
                  )
                })}
              </MapContainer>
            </div>

            <section className="nc-bases" aria-label="Home base">
              <div className="nc-bases-head">
                <h2>Home base</h2>
                <input className="field nc-field" type="search" value={search} disabled={!company} aria-label="Search bases by city or ICAO"
                  placeholder="Search by city or ICAO" onChange={e => setSearch(e.target.value)} />
              </div>
              <div className="nc-bases-list">
                {!company && <p className="ops-muted">Choose an operator to see where you can be based.</p>}
                {company && shown.length === 0 && <p className="ops-muted">No base matches that search.</p>}
                {shown.map(b => {
                  const on = b.icao === base
                  return (
                    <button key={b.icao} ref={on ? picked : undefined} className={`nc-pick ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setBase(b.icao)}>
                      <b className="font-mono">{b.icao}</b>
                      <span className="truncate" title={cityOf(b)}>{cityOf(b)}</span>
                    </button>
                  )
                })}
              </div>
            </section>
          </div>

          <div className="ops-col">
            <section className="ops-section">
              <h1 className={`font-display text-[1.75rem] leading-tight break-words ${name ? 'text-content-primary' : 'text-content-tertiary'}`}>{name || 'Your name'}</h1>
              <p className="text-content-secondary mt-1">{RANK_LADDER[0].rank}{company ? `, ${company.name}` : ''}</p>
              <dl className="ops-facts">
                <div><dt>Home base</dt><dd>{base || 'None'}</dd>{chosenBase && <span className="ops-sub">{cityOf(chosenBase)}</span>}</div>
                <div><dt>Callsign</dt><dd>{company?.callsign || 'None'}</dd></div>
                <div><dt>SimBrief ID</dt><dd>{simbriefId.trim() || 'None'}</dd></div>
                <div><dt>Save slot</dt><dd>{slot}</dd></div>
              </dl>

              <div className="flex flex-wrap gap-2 mt-4">
                <button className="btn-primary btn-lg" onClick={handleCreate} disabled={isCreating || missing.length > 0}>
                  {isCreating ? 'Creating career' : <>Start career <ArrowRight size={16} /></>}
                </button>
                <button className="btn-neutral btn-lg" onClick={() => navigate('/')} disabled={isCreating}>Back to careers</button>
              </div>
              <p className="ops-sub mt-2" aria-live="polite">
                {missing.length ? `Still needed: ${missing.join(', ')}.` : 'Your name, operator and home base stay fixed for the whole career.'}
              </p>
              {error && <p className="ops-sub mt-1 !text-[var(--sl-red)]" role="alert">{error}</p>}
            </section>

            {company && (
              <section className="ops-section" key={company.id}>
                <div className="ops-head"><h2>Fleet</h2><span className="ops-sub">{plural(company.fleet.length, 'type')}</span></div>
                <span className="ops-sub mb-2">Trips can be offered on any of these.</span>
                {company.fleet.map(f => (
                  <div className="ops-row" key={f.type}>
                    <span><b>{f.type}</b><span className="ops-sub">{sentence(f.category)}</span></span>
                    <span className="ops-val whitespace-nowrap">{f.tails.length} in fleet</span>
                  </div>
                ))}
              </section>
            )}

            <section className="ops-section">
              <div className="ops-head"><h2>Ranks</h2><span className="ops-sub">By block hours</span></div>
              {RANK_LADDER.map((r, i) => (
                <div className="ops-row" key={r.rank}>
                  <span>{r.rank}</span>
                  <span className="ops-val">{i === 0 ? 'You start here' : `${r.minHours.toLocaleString()} h`}</span>
                </div>
              ))}
            </section>
          </div>
        </div>
      </div>
    </div>
  )
}
