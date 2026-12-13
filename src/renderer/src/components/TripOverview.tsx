import React from 'react'
import { Plane, Users, Route } from 'lucide-react'
import { useMissionStore } from '../store/missionStore'

const fmtBlock = (min: number) => `${Math.floor(min / 60)}h ${String(Math.round(min % 60)).padStart(2, '0')}m`

export default function TripOverview() {
  const queue = useMissionStore(s => s.queue)
  if (queue.length < 2) return null

  const totalNm = queue.reduce((s, m) => s + (m.estimated_dist_nm ?? 0), 0)
  const totalMin = queue.reduce((s, m) => s + (m.estimated_block_time_min ?? 0), 0)

  return (
    <div className="tile px-5 py-4">
      <div className="flex items-center justify-between gap-4 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <Route size={13} className="text-content-tertiary" />
          <p className="label-section flex-shrink-0">Booked trip, {queue.length} {queue.length === 1 ? 'leg' : 'legs'}</p>
        </div>
        <p className="font-mono text-caption text-content-secondary flex-shrink-0">
          {totalNm} NM, {fmtBlock(totalMin)} block
        </p>
      </div>
      <div className="flex flex-col">
        {queue.map((m, i) => {
          const current = i === 0
          return (
            <div key={m.id} className="flex items-center gap-3 py-2"
              style={{ borderTop: i ? '1px solid var(--sl-wire-base)' : undefined, opacity: current ? 1 : 0.85 }}>
              <span className="font-mono text-caption w-5 flex-shrink-0 text-content-secondary">{i + 1}</span>
              <span className={`font-mono font-medium text-data-lg ${m.is_empty_leg ? 'text-content-secondary' : ''}`}>{m.departure_icao}</span>
              <Plane size={11} className="text-content-tertiary" />
              <span className={`font-mono font-medium text-data-lg ${m.is_empty_leg ? 'text-content-secondary' : ''}`}>{m.arrival_icao}</span>
              <span className="text-caption text-content-secondary truncate flex-1 min-w-0">
                {m.is_empty_leg ? '' : m.client_name ?? ''}
              </span>
              {m.is_empty_leg ? <span className="badge badge-ghost flex-shrink-0">Repositioning</span> : null}
              {m.pax_count > 0 && (
                <span className="font-mono text-caption text-content-secondary flex items-center gap-1 flex-shrink-0">
                  <Users size={9} />{m.pax_count}
                </span>
              )}
              {m.estimated_dist_nm != null && (
                <span className="font-mono text-caption text-content-secondary flex-shrink-0">{m.estimated_dist_nm} NM</span>
              )}
              {m.estimated_block_time_min != null && (
                <span className="font-mono text-caption text-content-secondary flex-shrink-0">{fmtBlock(m.estimated_block_time_min)}</span>
              )}
              {current && <span className="badge badge-active flex-shrink-0">Current</span>}
            </div>
          )
        })}
      </div>
    </div>
  )
}
