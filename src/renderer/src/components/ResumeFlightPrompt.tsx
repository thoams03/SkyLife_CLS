import React, { useEffect, useState } from 'react'
import { useSettingsStore, fmtClock } from '../store/settingsStore'

type Pending = { pilot: string | null; stage: string; departedAt: string | null; savedAt: string; blockTimeMin: number }

export default function ResumeFlightPrompt() {
  const [pending, setPending] = useState<Pending | null>(null)
  const { clockMode, timeFormat } = useSettingsStore()

  useEffect(() => {
    window.skylife.flight.pendingSnapshot().then(setPending).catch(() => setPending(null))
  }, [])

  if (!pending) return null
  const answer = async (resume: boolean) => {
    await (resume ? window.skylife.flight.resumeSnapshot() : window.skylife.flight.discardSnapshot())
    setPending(null)
  }
  const h = Math.floor(pending.blockTimeMin / 60), m = pending.blockTimeMin % 60

  return (
    <div className="tr-scrim">
      <div className="tr" role="dialog" aria-modal="true" aria-labelledby="resume-flight-title" style={{ width: 'min(440px, 100%)', height: 'auto' }}>
        <div className="tr-bar"><h2 id="resume-flight-title">Continue your incomplete flight?</h2></div>
        <p className="ops-muted" style={{ padding: '1rem 1.3rem' }}>
          SkyLife closed while {pending.pilot ? `${pending.pilot}'s flight` : 'a flight'} was in progress ({pending.stage.replace('_', ' ')}, {h}h {String(m).padStart(2, '0')}m block
          time). Last saved {new Date(pending.savedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: clockMode === 'zulu' ? 'UTC' : undefined })} at {fmtClock(pending.savedAt, clockMode, timeFormat)}.
        </p>
        <div className="tr-foot">
          <button className="btn-danger" onClick={() => answer(false)}>Reset flight</button>
          <button className="btn-primary" autoFocus onClick={() => answer(true)}>Continue flight</button>
        </div>
      </div>
    </div>
  )
}
