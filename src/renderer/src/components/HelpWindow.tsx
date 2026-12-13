import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { Wordmark } from './TitleBar'
import { RANK_LADDER } from '../lib/rankProgress'

const List = ({ items }: { items: [string, React.ReactNode][] }) => (
  <dl>{items.map(([term, text]) => <div key={term}><dt>{term}</dt><dd>{text}</dd></div>)}</dl>
)

type Section = [id: string, title: string, content: React.ReactNode]

const GROUPS: [string, Section[]][] = [
  ['Start here', [
    ['start', 'Your first flight', <>
      <p>SkyLife gives your simulator flying a job to do. You fly for a charter company, take trips, brief them, fly them in your sim, and build a career from the flights you log.</p>
      <ol>
        <li><b>Operations:</b> pick an offer and accept it.</li>
        <li><b>Dispatch:</b> choose the aircraft, check the weather, plan the flight and sign the release.</li>
        <li><b>Live flight:</b> load the flight in your simulator and fly it. Times and the track are recorded for you.</li>
        <li>At your destination, shut down and press <b>Complete and log flight</b>.</li>
      </ol>
      <p>Live flight stays locked until you have a booked trip with a signed release.</p>
    </>],
  ]],
  ['Pages', [
    ['operations', 'Operations', <>
      <p>Your home page: what you are flying next, or what you could fly.</p>
      <List items={[
        ['Offers', 'Trips from where you are now. Some start with an empty leg to reach the client. Skip removes one, New offers draws more, and offers for an airport you have left are cleared.'],
        ['Filters', 'Limit offers to the aircraft types you want to fly, or to airports you have scenery for.'],
        ['Request a trip', 'Builds a multi-leg trip: how many clients, whether they fly out and back, and where it ends.'],
        ['Cancelling', 'Costs no rating. It removes only that leg, except that cancelling a reposition leg also drops the passenger trip behind it.'],
        ['Before you accept', 'Checks range, runway length at both ends, passenger seats and customs.'],
        ['Your progress', 'Rank, aircraft of your type nearby, recent legs and your landings.'],
        ['Range', 'A single leg is planned to at most 80 percent of the aircraft\'s maximum range.'],
        ['Where you can fly', 'Some aircraft stay in their home region, passenger flights inside a foreign country are not offered, and military fields are left out.'],
      ]} />
    </>],
    ['dispatch', 'Dispatch', <>
      <p>The briefing for your next leg. Signing the release is what clears you to fly.</p>
      <List items={[
        ['Aircraft', 'Pick a tail number before you can sign. Aircraft in maintenance or AOG cannot be chosen.'],
        ['FBO', 'The handler at each end. SkyLife comes with no FBO lists: add the ones at your airports, then pick one.'],
        ['Weather', 'Current reports and forecasts for both airports, with advisories along the route.'],
        ['SimBrief', 'Optional: you can sign and fly without it. Open a pre-filled plan on the SimBrief website, generate it there, then pull it back. The planned route then appears on the maps.'],
        ['SimBrief Pilot ID', 'Needed to pull a plan back. On simbrief.com, open Account and then Settings, then enter the ID in SkyLife\'s Settings.'],
        ['Customs and fuel stops', 'If the destination cannot clear your passengers, or is too far to fly in one go, the trip is split into two legs at a stop.'],
      ]} />
    </>],
    ['live', 'Live flight', <>
      <p>Follows your simulator. There is nothing to press during the flight.</p>
      <List items={[
        ['Connecting', 'Automatic: SkyLife looks for your simulator from the moment it starts. MSFS 2020 and 2024 connect through SimConnect, X-Plane 11 and 12 over its network data. X-Plane support has had only light testing.'],
        ['Your simulator', 'SkyLife does not check which aircraft or airport you load, so match them to your booked trip yourself.'],
        ['Map', 'The dashed line is your SimBrief plan, the solid line is where you flew.'],
        ['Finishing', 'Once stopped with engines off, a landing summary appears. The flight is only saved when you press Complete and log flight.'],
        ['Pause and time compression', 'Paused time does not count. Time compression is allowed but noted on the logbook entry.'],
        ['If the app closes', 'The flight in progress is kept for 12 hours and you are asked whether to continue it.'],
        ['Reset flight state', 'Throws away the current recording and returns to Parked.'],
      ]} />
    </>],
    ['logbook', 'Logbook', <>
      <p>Every leg you have logged.</p>
      <List items={[
        ['A flight', 'Its track, altitude and speed profile, landing, times and passengers.'],
        ['Replay', 'Plays the recorded track back.'],
        ['Notes', 'Your own remarks on any leg.'],
        ['Finding flights', 'Search and filter, or export to CSV.'],
        ['Diversions', 'Land somewhere else and the leg is logged to where you actually landed.'],
      ]} />
    </>],
    ['fleet', 'Fleet', <>
      <p>Your company's aircraft. The ones you are not flying move around, go in for checks and sometimes break down on their own.</p>
      <List items={[
        ['Available', 'Ready to fly.'],
        ['Maintenance', 'An inspection is due or under way. The interval is set by the company, usually in flying hours.'],
        ['AOG', 'Aircraft on ground with a fault. It returns after a few hours.'],
        ['Ferry flight', 'Books an empty leg to a maintenance base as your next flight. If the aircraft is already at one, it is serviced on the spot.'],
      ]} />
    </>],
    ['clients', 'Clients', <p>The people you have flown. Open one for their routes, flights, habits, companions and referrals.</p>],
    ['record', 'Pilot record', <p>Your career in one place: hours, airports visited, landing history, activity and service record. You can export a career card as an image.</p>],
    ['settings', 'Settings', <>
      <List items={[
        ['Careers', 'You can keep several. The arrow icon at the top right switches between them, and Settings can delete the current one.'],
        ['Scenery', 'Scan your Community folder, or add airports by hand, so offers can stick to places you have installed.'],
        ['Display and units', 'Theme, Zulu or local clock, 12 or 24 hour time, altimeter and temperature units.'],
        ['Data folder', 'Where your careers are saved. Back this folder up to keep them safe.'],
        ['Airport data', 'Update downloads the latest airports and runways from OurAirports, under About. It installs straight away and leaves your career as it is. During a flight it waits until you next start SkyLife.'],
        ['Your own companies', 'Put a company file in a folder named companies inside the data folder, then restart. It appears when you create a career. The README.txt and template in that folder explain how to write one.'],
      ]} />
    </>],
  ]],
  ['How your career works', [
    ['trips', 'Trip types', <>
      <p>Every offer is labelled with one of these.</p>
      <List items={[
        ['Charter', 'A one-off hire. Usually a group, from two passengers up to a full cabin.'],
        ['Jet card', 'A customer who has bought flying hours in advance. One to four passengers.'],
        ['Owner flight', 'A fractional owner who owns a share of an aircraft. One to three passengers.'],
        ['VIP charter', 'One or two passengers.'],
        ['Repositioning', 'An empty leg or ferry. No passengers, so it is not rated.'],
      ]} />
    </>],
    ['departures', 'Departure windows', <>
      <p>Passengers ask to leave within a window of time, shown on the offer, Operations, Dispatch and Live flight. Empty legs, ferries and the second half of a fuel or customs stop have none.</p>
      <List items={[
        ['Timing', 'It opens about 40 minutes to an hour after the leg becomes your next one and lasts 15 to 30 minutes. On an offer, the time moves with the clock until you accept. Later legs are timed once the one before is logged.'],
        ['How it is judged', 'On the moment you start to taxi. Leaving inside the window costs nothing.'],
        ['Early or late', 'Both cost the same, more the further outside you are. An executive notices far more than a nervous flyer.'],
        ['If you step away', 'If you have not moved and the window closed more than 2 hours ago, you get a new one. Closing the app overnight does not count against you.'],
      ]} />
    </>],
    ['ratings', 'Ratings and landings', <>
      <p>Each passenger flight is rated on punctuality, touchdown rate and touchdown G force. What matters most depends on the client type. Clients are executives unless they came to you by referral, who can be any of the three.</p>
      <table>
        <thead><tr><th>Client type</th><th>Punctuality</th><th>Touchdown rate</th><th>G force</th></tr></thead>
        <tbody>
          <tr><td>Executive</td><td>50%</td><td>25%</td><td>25%</td></tr>
          <tr><td>Celebrity</td><td>25%</td><td>40%</td><td>35%</td></tr>
          <tr><td>Nervous flyer</td><td>10%</td><td>30%</td><td>60%</td></tr>
        </tbody>
      </table>
      <p>Punctuality has two parts: leaving inside the departure window, and flying the leg in the planned time. With a SimBrief plan that means time in the air; otherwise block time. Beating the planned time earns a bonus.</p>
      <table>
        <thead><tr><th>Landing grade</th><th>Touchdown rate</th></tr></thead>
        <tbody>
          {[['Greaser', 'up to 120 fpm'], ['Smooth', 'up to 220 fpm'], ['Firm', 'up to 360 fpm'], ['Hard', 'up to 550 fpm'], ['Severe', 'over 550 fpm']].map(([g, v]) => <tr key={g}><td>{g}</td><td>{v}</td></tr>)}
        </tbody>
      </table>
    </>],
    ['satisfaction', 'Satisfaction and referrals', <>
      <List items={[
        ['Satisfaction', 'A client\'s running score. Each new flight counts for 30 percent and their history for 70 percent.'],
        ['Returning', 'Offers sometimes come from people you have flown before.'],
        ['Referrals', 'A rating of 85 percent or better from an existing client sometimes brings you someone new.'],
      ]} />
    </>],
    ['rank', 'Rank', <>
      <p>Your rank rises with your total block hours.</p>
      <table>
        <thead><tr><th>Rank</th><th>Block hours</th></tr></thead>
        <tbody>{RANK_LADDER.map(r => <tr key={r.rank}><td>{r.rank}</td><td>{r.minHours.toLocaleString()}</td></tr>)}</tbody>
      </table>
    </>],
  ]],
  ['Reference', [
    ['trouble', 'Troubleshooting', <>
      <List items={[
        ['The sim will not connect', 'There is nothing to press. Start the simulator and load a flight, and the top bar shows it within a few seconds. X-Plane must be on this computer.'],
        ['Live flight is locked', 'Accept a trip and sign its release in Dispatch.'],
        ['No Complete and log flight button', 'Come to a stop and shut the engines down.'],
        ['Times or track are wrong before you leave', 'Press Reset flight state on Live flight.'],
        ['No offers', 'Loosen your filters, especially scenery airports only, or use Request a trip.'],
        ['SimBrief plan will not pull', 'Check the Pilot ID in Settings, and generate the plan on the website first.'],
      ]} />
    </>],
    ['glossary', 'Glossary', <>
      <List items={[
        ['AOG', 'Aircraft on ground: grounded by a fault.'],
        ['Block time', 'From brakes release (Out) to shutdown (In).'],
        ['Empty leg', 'A flight with no passengers, usually to get into position.'],
        ['FBO', 'Fixed base operator: the private terminal that handles you at an airport.'],
        ['Ferry', 'An empty flight to move an aircraft, usually to maintenance.'],
        ['Flight time', 'From takeoff (Off) to touchdown (On).'],
        ['OFP', 'Operational flight plan: the plan SimBrief produces.'],
        ['Tail number', 'The registration that identifies one aircraft.'],
        ['Zulu', 'UTC, the time used in weather reports and flight plans.'],
      ]} />
    </>],
    ['credits', 'Credits', <>
      <List items={[
        ['Maps', 'OpenFreeMap © OpenMapTiles, data from OpenStreetMap. Drawn with MapLibre.'],
        ['Weather radar', 'NEXRAD imagery from the Iowa Environmental Mesonet.'],
        ['Weather', 'NOAA Aviation Weather Center, National Weather Service and NCEI. Backup reports from VATSIM.'],
        ['Airports and runways', 'OurAirports (public domain). Restricted military fields from FAA data.'],
        ['Customs airports', 'U.S. Customs and Border Protection, and the Canada Border Services Agency website.'],
        ['Flight planning', 'SimBrief, by Navigraph.'],
        ['SkyLife', 'GNU General Public License v3.0. Source: github.com/thoams03/SkyLife_CLS'],
        ['Typeface', 'Archivo by Omnibus-Type, SIL Open Font License 1.1.'],
        ['Icons', 'Lucide, ISC License.'],
        ['MIT License', 'Electron, React, React Router, Zustand, Framer Motion, Tailwind CSS, sql.js, Papa Parse, Axios and date-fns.'],
        ['BSD 2-Clause', 'Leaflet.'],
        ['BSD 3-Clause', 'MapLibre GL JS.'],
        ['ISC License', 'maplibre-gl-leaflet.'],
        ['Hippocratic 2.1', 'React Leaflet.'],
        ['LGPL 3.0 or later', 'node-simconnect.'],
      ]} />
      <p>SkyLife is not affiliated with or endorsed by Microsoft, Laminar Research, Navigraph or any aircraft operator. Names and trademarks belong to their owners.</p>
      <p>Weather and airport data here is for simulation only. Never use it for real navigation.</p>
    </>],
  ]],
]

const SECTIONS = GROUPS.flatMap(g => g[1])

export default function HelpWindow({ onClose }: { onClose: () => void }) {
  const [version, setVersion] = useState('')
  const [current, setCurrent] = useState('')
  const body = useRef<HTMLDivElement>(null)

  useEffect(() => { window.skylife.app.version().then(v => setVersion(v as string)) }, [])
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', esc, true)
    return () => { window.removeEventListener('keydown', esc, true); opener?.focus() }
  }, [])

  const track = () => {
    const box = body.current!
    const passed = [...box.querySelectorAll<HTMLElement>('[data-help]')].filter(s => s.offsetTop - box.scrollTop <= 80)
    const atEnd = box.scrollTop + box.clientHeight >= box.scrollHeight - 2
    setCurrent((atEnd ? SECTIONS[SECTIONS.length - 1][0] : passed[passed.length - 1]?.dataset.help) ?? '')
  }
  const go = (id: string) => body.current?.querySelector(`[data-help="${id}"]`)?.scrollIntoView({
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    block: 'start',
  })

  return createPortal(
    <div className="tr-scrim app-no-drag" onClick={onClose}>
      <div className="tr help" role="dialog" aria-modal="true" aria-label="Help" onClick={e => e.stopPropagation()}>
        <div className="tr-bar">
          <h2>Help</h2>
          <button className="btn-icon" autoFocus onClick={onClose} aria-label="Close help" title="Close (Esc)"><X size={14} /></button>
        </div>
        <div className="tr-body">
          <nav className="help-toc" aria-label="Contents">
            {GROUPS.map(([group, sections]) => (
              <React.Fragment key={group}>
                <p>{group}</p>
                {sections.map(([id, title]) => <button key={id} aria-current={current === id || undefined} onClick={() => go(id)}>{title}</button>)}
              </React.Fragment>
            ))}
          </nav>
          <div className="help-body" ref={body} onScroll={track} tabIndex={0}>
            <header>
              <Wordmark />
              <p className="help-sub">Corporate Life Simulator</p>
              <p>Version {version || 'None'}</p>
              <p>Created by thoams</p>
              <p className="help-links">
                <a href="https://discord.gg/RYBxxGyYZD" target="_blank" rel="noreferrer">Support and community on Discord</a>
                <a href="https://github.com/thoams03/SkyLife_CLS" target="_blank" rel="noreferrer">Source code and bug reports on GitHub</a>
              </p>
            </header>
            {SECTIONS.map(([id, title, content]) => (
              <section key={id} data-help={id}>
                <h3>{title}</h3>
                {content}
              </section>
            ))}
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
