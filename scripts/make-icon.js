const { app, BrowserWindow } = require('electron')
const assert = require('assert'), fs = require('fs'), path = require('path')

const root = path.join(__dirname, '..')
const font = fs.readFileSync(path.join(root, 'node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2')).toString('base64')
const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256]
const THEMES = {
  'icon.ico': { bg: '#0B0B0C', edge: '#46464B', ink: '#F2F2F3' },
  'icon-light.ico': { bg: '#F2F2F3', edge: '#A0A0A8', ink: '#151517' }
}

function svg({ bg, edge, ink }, size) {
  const px = 256 / size
  const line = Math.max(4, px), r = size < 32 ? 40 : 28
  const text = (s, x, y, fs, weight, anchor) => `<text x="${x}" y="${y}" text-anchor="${anchor}" fill="${ink}" font-family="A" font-size="${fs}" font-weight="${weight}" style="font-stretch:122%">${s}</text>`
  const tiny = size <= 20
  const body = size >= 48
    ? text('Sky', 28, 118, 100, 600, 'start') + text('Life', 28, 208, 100, 600, 'start')
    : tiny
      ? text('SL', 128, 182, 152, 700, 'middle')
      : text('SL', 128, 175, 136, 600, 'middle')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="${size}" height="${size}">
<style>@font-face{font-family:A;src:url(data:font/woff2;base64,${font});font-weight:100 900;font-stretch:62% 125%}</style>
<rect x="${line / 2}" y="${line / 2}" width="${256 - line}" height="${256 - line}" rx="${r}" fill="${bg}" stroke="${edge}" stroke-width="${line}"/>${body}</svg>`
}

function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(pngs.length, 4)
  let offset = head.length
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i
    head.writeUInt8(size % 256, e)
    head.writeUInt8(size % 256, e + 1)
    head.writeUInt16LE(1, e + 4)
    head.writeUInt16LE(32, e + 6)
    head.writeUInt32LE(data.length, e + 8)
    head.writeUInt32LE(offset, e + 12)
    offset += data.length
  })
  return Buffer.concat([head, ...pngs.map(p => p.data)])
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false })
  await win.loadURL('data:text/html,')
  const draw = (markup, size) => win.webContents.executeJavaScript(`(async () => {
    const img = new Image(); img.src = 'data:image/svg+xml;base64,${Buffer.from(markup).toString('base64')}'
    await img.decode(); await new Promise(r => setTimeout(r, 150))
    const c = document.createElement('canvas'); c.width = c.height = ${size}
    c.getContext('2d').drawImage(img, 0, 0, ${size}, ${size})
    return c.toDataURL('image/png').split(',')[1] })()`).then(b => Buffer.from(b, 'base64'))

  const preview = process.argv[2] && !process.argv[2].endsWith('.js') ? process.argv[2] : null
  fs.mkdirSync(path.join(root, 'build'), { recursive: true })
  for (const [file, theme] of Object.entries(THEMES)) {
    const pngs = []
    for (const size of SIZES) {
      const data = await draw(svg(theme, size), size)
      assert.strictEqual(data.readUInt32BE(16), size, `${file} ${size}px has the wrong width`)
      if (preview) fs.writeFileSync(path.join(preview, `${file}-${size}.png`), data)
      pngs.push({ size, data })
    }
    fs.writeFileSync(path.join(root, 'build', file), ico(pngs))
    console.log(`build/${file}: ${SIZES.join(', ')}px`)
  }
  app.quit()
}).catch(err => { console.error(err); app.exit(1) })
