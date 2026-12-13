const fs = require('fs')
const path = require('path')
const root = path.join(__dirname, '..')
const bundled = ['react', 'react-dom', 'react-router-dom', 'leaflet', 'react-leaflet', 'maplibre-gl', '@maplibre/maplibre-gl-leaflet', 'framer-motion',
  'lucide-react', 'date-fns', 'zustand', '@fontsource-variable/archivo']

const mit = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`

function notice(name, pkg, dir) {
  const files = fs.readdirSync(dir)
  const read = f => fs.readFileSync(path.join(dir, f), 'utf8')
  const file = files.find(f => /^(license|licence|copying)/i.test(f))
  if (file) return read(file).trim()
  const readme = files.find(f => /^readme/i.test(f))
  const text = readme ? read(readme) : ''
  const at = text.search(/^(#+ *)?licen[sc]e *\r?$/im)
  if (at >= 0 && text.slice(at).includes('Permission is hereby granted')) return text.slice(at).split(/^\[[^\]]+\]:/m)[0].trim()
  const author = name === 'murmurhash-js' ? '2011 Gary Court' : pkg.author?.name ?? pkg.author
  if (pkg.license !== 'MIT' || !author) throw new Error(`No license text for ${name}`)
  return `Copyright (c) ${author}\n\n${mit}`
}

const seen = new Map()
const walked = new Set()
function visit(name, from = root, keep = () => true, deep = true) {
  let dir = from, found
  while (!found) {
    const p = path.join(dir, 'node_modules', name)
    if (fs.existsSync(path.join(p, 'package.json'))) found = p
    else if (dir === root) return
    else dir = path.dirname(dir)
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(found, 'package.json'), 'utf8'))
  const id = `${name} ${pkg.version}`
  if (walked.has(id)) return
  walked.add(id)
  if (keep(found)) seen.set(id, `${id} (${pkg.license})\n\n${notice(name, pkg, found)}`)
  if (deep) for (const dep of Object.keys(pkg.dependencies ?? {})) visit(dep, found, keep)
}
bundled.forEach(n => visit(n))
visit('tailwindcss', root, () => true, false)

walked.clear()
const noLicenseFile = dir => !fs.readdirSync(dir).some(f => /^(license|licence|copying)/i.test(f))
Object.keys(require('../package.json').dependencies).forEach(n => visit(n, root, noLicenseFile))

const rule = '\n\n' + '-'.repeat(70) + '\n\n'
fs.writeFileSync(path.join(root, 'THIRD-PARTY-LICENSES.txt'), [...seen.keys()].sort().map(n => seen.get(n)).join(rule) + '\n')
console.log(`${seen.size} packages`)
