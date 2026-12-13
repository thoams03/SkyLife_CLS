import React, { useEffect, useMemo, useState, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { MapContainer, Polyline, CircleMarker, Tooltip } from 'react-leaflet'
import BaseTiles from '../components/BaseTiles'
import { Fit } from '../components/RouteParts'
import { Download, Loader2 } from 'lucide-react'
import { useCareerStore } from '../store/careerStore'
import { getRankProgress, RANK_LADDER } from '../lib/rankProgress'
import { Section, Row, Facts } from '../components/OpsParts'
import { pilotStats, fmtDate, fmtMonth, fmtMin, GRADES, TYPE_LABEL } from '../utils/pilotStats'
import { getTouchdownMetrics } from '../utils/touchdownMetrics'
import type { LogbookEntry, LogbookProfileStats, LogbookRoute } from '../types'

interface AirportCoord {
  ident: string
  name: string
  lat: number
  lon: number
  isHome: boolean
  isCurrent: boolean
  flightCount: number
}

interface RouteLegPath {
  id: number
  depIcao: string
  arrIcao: string
  trackPoints: [number, number][]
  clientName: string | null
  aircraftType: string
  date: string
}

function CareerNetworkMap({ logbook, homeBase, currentBase }: { logbook: LogbookRoute[]; homeBase: string | null; currentBase: string | null }) {
  const [coordsMap, setCoordsMap] = useState<Record<string, AirportCoord>>({})
  const [legs, setLegs] = useState<RouteLegPath[]>([])
  const [loadingMap, setLoadingMap] = useState(true)

  useEffect(() => {
    if (logbook.length === 0) { setLoadingMap(false); return }
    setLoadingMap(true)

    const allAirports = Array.from(
      new Set(logbook.flatMap(l => [l.departure_icao, l.arrival_icao]).filter(Boolean))
    )
    if (homeBase && !allAirports.includes(homeBase)) allAirports.push(homeBase)
    if (currentBase && !allAirports.includes(currentBase)) allAirports.push(currentBase)

    const counts: Record<string, number> = {}
    logbook.forEach(l => {
      if (l.departure_icao) counts[l.departure_icao] = (counts[l.departure_icao] || 0) + 1
      if (l.arrival_icao) counts[l.arrival_icao] = (counts[l.arrival_icao] || 0) + 1
    })

    Promise.all(
      allAirports.map(icao =>
        (window.skylife.airportInfo(icao) as Promise<{ name?: string; latitude_deg?: number; longitude_deg?: number } | null>)
          .then(info => ({ icao, info }))
          .catch(() => ({ icao, info: null }))
      )
    ).then(results => {
      const map: Record<string, AirportCoord> = {}
      for (const { icao, info } of results) {
        if (info && info.latitude_deg != null && info.longitude_deg != null) {
          map[icao] = {
            ident: icao,
            name: info.name ?? icao,
            lat: info.latitude_deg,
            lon: info.longitude_deg,
            isHome: icao === homeBase,
            isCurrent: icao === currentBase,
            flightCount: counts[icao] ?? 0,
          }
        }
      }
      setCoordsMap(map)

      const parsedLegs: RouteLegPath[] = []
      logbook.forEach(l => {
        let pts: [number, number][] = l.track
        if (pts.length < 2 && map[l.departure_icao] && map[l.arrival_icao]) {
          pts = [
            [map[l.departure_icao].lat, map[l.departure_icao].lon],
            [map[l.arrival_icao].lat, map[l.arrival_icao].lon],
          ]
        }
        if (pts.length >= 2) {
          parsedLegs.push({
            id: l.id,
            depIcao: l.departure_icao,
            arrIcao: l.arrival_icao,
            trackPoints: pts,
            clientName: l.client_name,
            aircraftType: l.aircraft_type,
            date: l.created_at,
          })
        }
      })
      setLegs(parsedLegs)
      setLoadingMap(false)
    })
  }, [logbook, homeBase, currentBase])

  const allPoints = Object.values(coordsMap).map(c => [c.lat, c.lon] as [number, number])

  if (loadingMap) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-content-tertiary flex items-center gap-2">
          <Loader2 size={14} className="animate-spin" /> Loading route map
        </p>
      </div>
    )
  }

  if (allPoints.length === 0) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-content-secondary">Your flown routes are drawn here once you log a leg.</p>
      </div>
    )
  }

  return (
    <div className="h-full">
      <MapContainer
        center={allPoints[0]}
        zoom={5}
        style={{ height: '100%', width: '100%' }}
        zoomControl={false}
        attributionControl={false}
      >
        <BaseTiles />
        <Fit points={allPoints} />

        {legs.map(leg => (
          <Polyline
            key={leg.id}
            positions={leg.trackPoints}
            pathOptions={{
              color: 'var(--sl-blue)',
              weight: 2.5,
              opacity: 0.75,
            }}
          >
            <Tooltip sticky className="font-mono text-xs">
              <div className="font-bold">{leg.depIcao} to {leg.arrIcao}</div>
              <div className="ops-sub">{leg.aircraftType}{leg.clientName ? `, ${leg.clientName}` : ''}</div>
            </Tooltip>
          </Polyline>
        ))}

        {Object.values(coordsMap).map(ap => {
          const isHome = ap.isHome
          const isCurr = ap.isCurrent
          const strokeColor = isHome ? 'var(--sl-green)' : isCurr ? 'var(--sl-blue)' : 'var(--sl-tx-3)'
          const fillColor = isHome ? 'var(--sl-green)' : isCurr ? 'var(--sl-blue)' : 'var(--sl-tx-4)'
          const radius = isHome || isCurr ? 7 : 5

          return (
            <CircleMarker
              key={ap.ident}
              center={[ap.lat, ap.lon]}
              radius={radius}
              pathOptions={{
                color: strokeColor,
                fillColor: fillColor,
                fillOpacity: 0.9,
                weight: 2,
              }}
            >
              <Tooltip sticky>
              <div className="text-center">
                <div className="font-mono font-bold">{ap.ident}{isHome ? ', home base' : isCurr ? ', current location' : ''}</div>
                <div>{ap.name}</div>
                <div className="ops-sub">{ap.flightCount} flight{ap.flightCount !== 1 ? 's' : ''} logged</div>
              </div>
            </Tooltip>
            </CircleMarker>
          )
        })}
      </MapContainer>
    </div>
  )
}

const pct = (v: number | null) => v == null ? 'None' : `${v.toFixed(1)}%`
const fpm = (v: number | null) => v == null ? 'None' : `${Math.round(v)} fpm`
const grade = (l: LogbookEntry) => getTouchdownMetrics(l.landing_vs_fpm, l.landing_g_force)
export default function PilotProfile() {
  const { activeCareer } = useCareerStore()
  const navigate = useNavigate()
  const [data, setData] = useState<{ entries: LogbookEntry[]; stats: LogbookProfileStats } | null>(null)
  const [failed, setFailed] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    if (!activeCareer?.id) return
    let live = true
    setData(null)
    setFailed(false)
    Promise.all([
      window.skylife.logbook.list(activeCareer.id, -1, 0),
      window.skylife.logbook.profileStats(activeCareer.id),
    ]).then(([entries, stats]) => {
      if (live) setData({ entries: entries as LogbookEntry[], stats })
    }).catch(err => {
      console.error('[PilotProfile] Load error:', err)
      if (live) setFailed(true)
    })
    return () => { live = false }
  }, [activeCareer?.id])

  const s = useMemo(() => pilotStats(data?.entries ?? []), [data])
  const routes = useMemo(() => data?.stats.routes ?? [], [data])

  if (!activeCareer) return null
  if (!data) return <p className="p-6 text-content-secondary">{failed ? 'The pilot record could not be loaded.' : 'Loading pilot record'}</p>

  const rank = getRankProgress(activeCareer)
  const rankIdx = RANK_LADDER.indexOf(rank.current)
  const visited = data.stats.visitedAirports
  const homeBase = activeCareer.home_base ?? data.stats.firstDeparture ?? activeCareer.current_base ?? ''
  const current = activeCareer.current_base
  const legs = data.entries.length
  const grades = s.touchdowns.map(l => grade(l).vsLabel)
  const worst = s.hardest ? Math.abs(s.hardest.landing_vs_fpm!) : 0
  const months = s.months.slice(-12)
  const busiest = Math.max(1, ...months.map(m => m.blockMin))
  const openLeg = (id: number) => navigate('/app/logbook', { state: { id } })

  const generateCareerCard = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    canvas.width = 900
    canvas.height = 500

    ctx.fillStyle = '#0B0B0C'
    ctx.fillRect(0, 0, 900, 500)
    ctx.strokeStyle = '#F2F2F3'
    ctx.lineWidth = 2
    ctx.strokeRect(20, 20, 860, 460)

    ctx.fillStyle = '#F2F2F3'
    ctx.font = '500 38px "Archivo Variable", sans-serif'
    ctx.fillText(activeCareer.pilot_name, 50, 88)

    ctx.fillStyle = '#C0C0C5'
    ctx.font = '500 18px "Archivo Variable", sans-serif'
    ctx.fillText(`${rank.current.rank}, ${activeCareer.company_name}`, 50, 122)

    const stat = (x: number, y: number, label: string, val: string) => {
      ctx.fillStyle = '#8E8E95'
      ctx.font = '500 14px "Archivo Variable", sans-serif'
      ctx.fillText(label, x, y)
      ctx.fillStyle = '#F2F2F3'
      ctx.font = '500 30px "Archivo Variable", sans-serif'
      ctx.fillText(val, x, y + 38)
    }
    ctx.strokeStyle = '#26262A'
    ctx.lineWidth = 1
    ctx.beginPath(); ctx.moveTo(50, 160); ctx.lineTo(850, 160); ctx.stroke()

    stat(50, 210, 'Block time', `${activeCareer.total_block_hours.toFixed(1)} h`)
    stat(320, 210, 'Legs flown', `${activeCareer.total_legs}`)
    stat(590, 210, 'Softest touchdown', s.softest ? `${s.softest.landing_vs_fpm} fpm` : 'None')
    stat(50, 320, 'Airports visited', `${visited.length}`)
    stat(320, 320, 'Client rating', pct(s.rating.all))
    stat(590, 320, 'Greaser or smooth landings', `${grades.filter(g => g === 'Greaser' || g === 'Smooth').length}`)

    ctx.fillStyle = '#5E5E65'
    ctx.font = '400 13px "Archivo Variable", sans-serif'
    ctx.fillText(`SkyLife career record, ${new Date().toLocaleDateString()}`, 50, 445)
    ctx.fillStyle = '#F2F2F3'
    ctx.font = '500 20px "Archivo Variable", sans-serif'
    ctx.fillText('SkyLife', 770, 445)

    const link = document.createElement('a')
    link.download = `SkyLife_Career_Card_${activeCareer.pilot_name}.png`
    link.href = canvas.toDataURL('image/png')
    link.click()
  }

  const recentSide = (label: string) => label && <span className="ops-sub">Last 5: {label}</span>

  return (
    <div className="ops">
      <div className="ops-col">
        <section className="ops-section">
          <h1 className="font-display text-[1.75rem] leading-tight text-content-primary">{activeCareer.pilot_name}</h1>
          <p className="text-content-secondary mt-1">{rank.current.rank}, {activeCareer.company_name}</p>
          <Facts items={[
            ['Block time', `${activeCareer.total_block_hours.toFixed(1)} h`],
            ['Flight time', `${activeCareer.total_flight_hours.toFixed(1)} h`],
            ['Legs', activeCareer.total_legs],
            ['Average leg', s.avgBlockMin == null ? 'None' : fmtMin(s.avgBlockMin)],
            ['Longest leg', s.longestBlockMin ? fmtMin(s.longestBlockMin) : 'None'],
            ['Joined', fmtDate(activeCareer.created_at)],
            ['Last flown', fmtDate(activeCareer.last_flown_at)],
            ['Home base', homeBase || 'None'],
            ['Now at', current ?? 'None'],
          ]} />
        </section>

        <Section title="Rank" side={<span className="ops-muted">{rank.next ? `${Math.ceil(rank.hoursToGo)} h to ${rank.next.rank}` : 'Top rank'}</span>}>
          <div className="ops-bar" role="progressbar" aria-label="Progress to next rank" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(rank.progress * 100)}>
            <i style={{ width: `${rank.progress * 100}%` }} />
          </div>
          {RANK_LADDER.map((r, i) => (
            <Row key={r.rank} label={i === rankIdx ? <b>{r.rank}</b> : r.rank} sub={`${r.minHours.toLocaleString()} block hours`}>
              {i === rankIdx ? <span className="ops-tag good">Current</span> : i < rankIdx ? 'Reached' : <span className="ops-muted">Not yet</span>}
            </Row>
          ))}
        </Section>

        <Section title={`Airports visited (${visited.length})`}>
          {visited.length === 0 && <p className="ops-muted">No legs logged yet.</p>}
          <p className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[0.85rem] text-content-secondary">
            {visited.map(icao => <span key={icao} className={icao === homeBase ? 'text-content-primary font-bold underline underline-offset-4' : undefined}>{icao}</span>)}
          </p>
          {visited.includes(homeBase) && <p className="ops-sub mt-1">Home base is underlined.</p>}
          <button onClick={generateCareerCard} className="btn-ghost w-full mt-4">
            <Download size={14} /> Save career card as PNG
          </button>
        </Section>
      </div>

      <div className="ops-mid">
        <div className="ops-map">
          <CareerNetworkMap logbook={routes} homeBase={homeBase} currentBase={current ?? null} />
        </div>
        <div className="ops-wx">
          <Section title="Landing history" side={s.rate.count > 0 && <span className="ops-muted">Oldest to newest</span>}>
            {s.rate.count === 0 ? <p className="ops-muted">Touchdown rates appear here once legs are logged.</p> : (
              <>
                <div className="pr-chart" role="group" aria-label="Touchdown rate for each leg">
                  {s.touchdowns.slice(-60).map(l => {
                    const label = `${l.departure_icao} to ${l.arrival_icao}, ${fmtDate(l.created_at)}: ${l.landing_vs_fpm} fpm, ${grade(l).vsLabel}`
                    return (
                      <button key={l.id} title={label} aria-label={label} onClick={() => openLeg(l.id)}>
                        <i style={{ height: `${Math.max(4, Math.abs(l.landing_vs_fpm!) / worst * 100)}%`, background: grade(l).vsColor }} />
                      </button>
                    )
                  })}
                </div>
                <Facts items={[
                  ['Average rate', <>{fpm(s.rate.all)}{recentSide(s.rate.recent == null ? '' : fpm(s.rate.recent))}</>],
                  ['Average G', s.avgG == null ? 'None' : `${s.avgG.toFixed(2)} G`],
                  ['Softest', <>{s.softest!.landing_vs_fpm} fpm<span className="ops-sub">{s.softest!.arrival_icao}, {fmtDate(s.softest!.created_at)}</span></>],
                  ['Hardest', <>{s.hardest!.landing_vs_fpm} fpm<span className="ops-sub">{s.hardest!.arrival_icao}, {fmtDate(s.hardest!.created_at)}</span></>],
                ]} />
                <div className="mt-3">
                  {GRADES.map(([g, range]) => (
                    <Row key={g} label={<>{g} <span className="ops-muted">{range}</span></>}>{grades.filter(x => x === g).length}</Row>
                  ))}
                </div>
              </>
            )}
            {legs > s.rate.count && <p className="ops-sub mt-2">{legs - s.rate.count === 1 ? '1 leg has' : `${legs - s.rate.count} legs have`} no touchdown recorded.</p>}
          </Section>

          <Section title="Activity by month" side={s.months.length > 12 && <span className="ops-muted">Last 12 months</span>}>
            {months.length === 0 && <p className="ops-muted">Nothing logged yet.</p>}
            {[...months].reverse().map(m => (
              <div key={m.month} className="ops-row pr-month">
                <span>{fmtMonth(m.month)}</span>
                <div className="ops-bar" aria-hidden="true"><i style={{ width: `${m.blockMin / busiest * 100}%` }} /></div>
                <span className="ops-val">{fmtMin(m.blockMin)}, {m.legs} {m.legs === 1 ? 'leg' : 'legs'}</span>
              </div>
            ))}
          </Section>
        </div>
      </div>

      <div className="ops-col">
        <Section title="Service record">
          <Facts items={[
            ['Client rating', <>{pct(s.rating.all)}{recentSide(s.rating.recent == null ? '' : pct(s.rating.recent))}</>],
            ['Punctuality', <>{pct(s.punctuality.all)}{recentSide(s.punctuality.recent == null ? '' : pct(s.punctuality.recent))}</>],
            ['On time or early', s.punctuality.count ? `${s.onTime} of ${s.punctuality.count}` : 'None'],
            ['Passengers carried', s.passengers],
          ]} />
          <div className="mt-3">
            {s.types.map(([type, n]) => <Row key={type} label={TYPE_LABEL[type] ?? type}>{n} {n === 1 ? 'leg' : 'legs'}</Row>)}
          </div>
        </Section>

        <Section title="Recent flights" side={<button className="ops-link" onClick={() => navigate('/app/logbook')}>Open logbook</button>}>
          {s.recent.length === 0 && <p className="ops-muted">Nothing logged yet.</p>}
          {s.recent.map(l => (
            <Row key={l.id}
              label={<button className="ops-link font-semibold" onClick={() => openLeg(l.id)}>{l.departure_icao} to {l.arrival_icao}</button>}
              sub={`${fmtDate(l.created_at)}, ${l.client_name ?? 'no client'}`}>
              {l.landing_vs_fpm ? <>{l.landing_vs_fpm} fpm, {grade(l).vsLabel}</> : 'No touchdown'}
              <span className="ops-sub">{l.client_name && l.client_rating != null ? `Rated ${Math.round(l.client_rating)}%` : 'Not rated'}</span>
            </Row>
          ))}
        </Section>
      </div>

      <canvas ref={canvasRef} className="hidden" />
    </div>
  )
}
