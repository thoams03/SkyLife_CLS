const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync } = require('child_process')
const Papa = require('papaparse')

const OUT = path.join(__dirname, '..', 'data', 'restricted_airports.json')
const INDEX = 'https://www.faa.gov/air_traffic/flight_info/aeronav/aero_data/NASR_Subscription/'
const UA = { 'User-Agent': 'Mozilla/5.0 (SkyLife data refresh)' }
const MILITARY_OWNERS = { MA: 'Air Force', MR: 'Army', MN: 'Navy', CG: 'Coast Guard' }

async function text(url) {
  const res = await fetch(url, { headers: UA })
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return res.text()
}

function militaryOnly(rows) {
  return rows
    .filter(r => r.SITE_TYPE_CODE === 'A' && MILITARY_OWNERS[r.OWNERSHIP_TYPE_CODE])
    .filter(r => !(r.FACILITY_USE_CODE === 'PU' && r.JOINT_USE_FLAG === 'Y'))
    .map(r => ({ ident: (r.ICAO_ID || r.ARPT_ID).trim(), name: r.ARPT_NAME.trim(), owner: MILITARY_OWNERS[r.OWNERSHIP_TYPE_CODE] }))
    .sort((a, b) => a.ident.localeCompare(b.ident))
}

async function main() {
  const today = new Date().toISOString().slice(0, 10)
  const editions = [...(await text(INDEX)).matchAll(/NASR_Subscription\/(\d{4}-\d{2}-\d{2})/g)].map(m => m[1])
  const edition = [...new Set(editions)].filter(d => d <= today).sort().pop()
  if (!edition) throw new Error('No current NASR edition found on ' + INDEX)
  const zipUrl = (await text(INDEX + edition)).match(/https?:\/\/[^"']+_APT_CSV\.zip/)?.[0]
  if (!zipUrl) throw new Error('No APT_CSV.zip link on the ' + edition + ' page')

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'faa-apt-'))
  try {
    const zip = path.join(dir, 'apt.zip')
    const res = await fetch(zipUrl, { headers: UA })
    if (!res.ok) throw new Error(`${zipUrl}: HTTP ${res.status}`)
    fs.writeFileSync(zip, Buffer.from(await res.arrayBuffer()))
    const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar'
    execFileSync(tar, ['-xf', zip, '-C', dir, 'APT_BASE.csv'])
    const { data } = Papa.parse(fs.readFileSync(path.join(dir, 'APT_BASE.csv'), 'latin1'), { header: true, skipEmptyLines: true })
    if (data.length < 5000) throw new Error(`APT_BASE.csv looks wrong (${data.length} rows)`)

    const military = militaryOnly(data)
    if (military.length < 100) throw new Error(`Only ${military.length} military fields found; refusing to write`)
    const existing = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {}
    fs.writeFileSync(OUT, JSON.stringify({ ...existing, faaEdition: edition, military }, null, 2) + '\n')
    console.log(`Wrote ${military.length} military-only US fields (FAA edition ${edition}) to ${path.relative(process.cwd(), OUT)}`)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

if (require.main === module) main().catch(e => { console.error(e.message); process.exit(1) })
module.exports = { militaryOnly }
