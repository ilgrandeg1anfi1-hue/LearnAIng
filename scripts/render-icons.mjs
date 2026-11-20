// Renders build/icon.svg into the exe and Microsoft Store PNGs. Run: npx electron scripts/render-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Buffer } from 'node:buffer'
import { stdout } from 'node:process'
import { app, BrowserWindow } from 'electron'

const build = join(import.meta.dirname, '..', 'build')
// [file, width, height, plate]: icons keep the rounded plate (transparent corners);
// Store tiles are opaque, so the plate's gradient fills the whole tile instead.
const targets = [
  ['icon.png', 256, 256, true],
  ['appx/StoreLogo.png', 50, 50, true],
  ['appx/Square44x44Logo.png', 44, 44, true],
  ['appx/Square150x150Logo.png', 150, 150, false],
  ['appx/Wide310x150Logo.png', 310, 150, false]
]

// Runs in the page: the SVG is rasterized by Chromium at the target size.
const draw = `async (svg, w, h, plate) => {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  if (!plate) doc.getElementById('plate').remove()
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(doc))
  await img.decode()
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  if (!plate) {
    const fill = ctx.createLinearGradient(0, 0, 0, h)
    fill.addColorStop(0, '#3a3a3d')
    fill.addColorStop(1, '#1c1c1e')
    ctx.fillStyle = fill
    ctx.fillRect(0, 0, w, h)
  }
  const size = plate ? w : h * 0.92
  ctx.drawImage(img, (w - size) / 2, (h - size) / 2, size, size)
  return canvas.toDataURL('image/png')
}`

// Not a top-level await: in an ESM entry Electron holds 'ready' until top-level code settles (deadlock).
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false })
  await win.loadURL('about:blank')
  const svg = readFileSync(join(build, 'icon.svg'), 'utf8')
  for (const [file, w, h, plate] of targets) {
    const png = await win.webContents.executeJavaScript(`(${draw})(${JSON.stringify(svg)}, ${w}, ${h}, ${plate})`)
    writeFileSync(join(build, file), Buffer.from(png.split(',')[1], 'base64'))
    stdout.write(`${file} ${w}x${h}\n`)
  }
  app.quit()
})
