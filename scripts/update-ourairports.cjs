const path = require('path')

async function main() {
  const { downloadReferenceData } = await import('../src/main/services/referenceData.ts')
  const { version, rows } = await downloadReferenceData(path.join(__dirname, '..', 'data'))
  for (const [name, n] of Object.entries(rows)) console.log(`${name}.csv: ${n} rows`)
  console.log(`\nOurAirports data dated ${version}; the app refreshes its copy on next launch.`)
}

main().catch(e => {
  console.error('Update failed, existing data left unchanged:', e.message)
  process.exit(1)
})
