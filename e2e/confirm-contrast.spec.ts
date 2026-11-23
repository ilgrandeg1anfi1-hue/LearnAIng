// The delete confirmation (title and destructive button) at 4.5:1 in both themes (QA 2026-11-23). The background is
// composed by Chromium itself on a canvas, so color-mix() colours are read as drawn, not parsed.
import { _electron as electron, expect, test } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import it from '../src/shared/locales/it.json'
import { lowContrast } from './contrast'
import { addMockProvider, startMockProvider } from './mock-provider'

let mock: Awaited<ReturnType<typeof startMockProvider>>
test.beforeAll(async () => (mock = await startMockProvider()))
test.afterAll(() => mock.close())

const ratio = (a: number[], b: number[]) => {
  const lum = (c: number[]) => {
    const [r, g, bb] = c.slice(0, 3).map((v) => {
      const s = v / 255
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * bb
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

test('delete confirmation: title and destructive button reach 4.5:1 in both themes', async () => {
  test.setTimeout(150_000)
  const dir = mkdtempSync(join(tmpdir(), 'learnaing-e2e-contrast-'))
  const app = await electron.launch({
    args: ['.', '--lang=it-IT'],
    env: { ...process.env, LEARNAING_DATA_DIR: dir, LEARNAING_TEST_LOOPBACK: '1' }
  })
  const win = await app.firstWindow()
  try {
    await win.emulateMedia({ colorScheme: null })
    await addMockProvider(win, mock.url)
    const box = win.getByRole('textbox', { name: it['composer.label'] })
    await box.fill('ciao')
    await box.press('Enter')
    await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
    for (const theme of ['light', 'dark'] as const) {
      await win.getByLabel(it['settings.theme']).selectOption(theme)
      await expect.poll(() => app.evaluate(({ nativeTheme }) => nativeTheme.shouldUseDarkColors)).toBe(theme === 'dark')
      await win.locator('[data-action="delete"]').first().click()
      const info = await win.evaluate(() => {
        for (const a of document.getAnimations()) a.finish()
        const paint = (layers: string[]) => {
          const c = document.createElement('canvas')
          c.width = c.height = 1
          const ctx = c.getContext('2d', { willReadFrequently: true })!
          for (const l of layers) {
            ctx.fillStyle = l
            ctx.fillRect(0, 0, 1, 1)
          }
          return Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3))
        }
        // Background layers from the root down to the element (transparent ones add nothing).
        const layers = (el: Element) => {
          const out: string[] = []
          for (let e: Element | null = el; e; e = e.parentElement) out.unshift(getComputedStyle(e).backgroundColor)
          return out
        }
        const measure = (el: HTMLElement) => {
          const cs = getComputedStyle(el)
          const bg = layers(el)
          return { fg: cs.color, bgRaw: cs.backgroundColor, size: cs.fontSize, bg: paint(bg), fgOn: paint([...bg, cs.color]) }
        }
        return {
          title: measure(document.querySelector('.confirm-delete .title') as HTMLElement),
          button: measure(document.querySelector('.confirm-delete button.destructive') as HTMLElement)
        }
      })
      for (const k of ['title', 'button'] as const) {
        const m = info[k]
        const r = ratio(m.fgOn, m.bg)
        expect.soft(r, `${theme} ${k}`).toBeGreaterThanOrEqual(4.5)
      }
      expect(await lowContrast(win)).toEqual([])
      await win.keyboard.press('Escape')
    }
  } finally {
    await app.close()
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      /* the SQLite file may still be locked on Windows */
    }
  }
})
