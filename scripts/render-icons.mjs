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
  ['appx/Wide310x150Logo.png', 310, 150, false],
  // Partner Center "Store logos", uploaded by hand (not in the package): 2:3 poster and 1:1 box art carry the name.
  ['../docs/store/art/poster-1440x2160.png', 1440, 2160, false, true],
  ['../docs/store/art/boxart-2160x2160.png', 2160, 2160, false, true],
  ['../docs/store/art/tile-300x300.png', 300, 300, false]
]

// Runs in the page: the SVG is rasterized by Chromium at the target size.
const draw = `async (svg, w, h, plate, title) => {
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
  if (title) {
    // The Store overlays the bottom third: icon and name stay in the top two thirds.
    const size = Math.min(w, (h * 2) / 3) * 0.55
    ctx.drawImage(img, (w - size) / 2, h * 0.3 - size / 2, size, size)
    ctx.fillStyle = '#ffffff'
    ctx.font = '600 ' + Math.round(size * 0.2) + 'px "Segoe UI", system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('LearnAIng', w / 2, h * 0.3 + size / 2 + size * 0.29)
    return canvas.toDataURL('image/png')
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
  for (const [file, w, h, plate, title = false] of targets) {
    const png = await win.webContents.executeJavaScript(`(${draw})(${JSON.stringify(svg)}, ${w}, ${h}, ${plate}, ${title})`)
    writeFileSync(join(build, file), Buffer.from(png.split(',')[1], 'base64'))
    stdout.write(`${file} ${w}x${h}\n`)
  }
  app.quit()
})
