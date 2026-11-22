import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import it from '../src/shared/locales/it.json'
import { addMockProvider, startMockProvider } from './mock-provider'

let mock: Awaited<ReturnType<typeof startMockProvider>>
test.beforeAll(async () => (mock = await startMockProvider()))
test.afterAll(() => mock.close())

/** Window content sizes: default, slightly smaller, both sides of the 760px breakpoint, low heights. */
const sizes = [
  [1200, 800],
  [1100, 720],
  [1000, 680],
  [900, 620],
  [800, 560],
  [761, 520],
  [760, 520],
  [640, 480],
  [520, 420],
  [1000, 420]
] as const

async function resize(app: ElectronApplication, win: Page, w: number, h: number) {
  await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [w, h])
  // At 125% scaling some sizes round to the next pixel.
  await win.waitForFunction(([w, h]) => Math.abs(innerWidth - w) <= 1 && Math.abs(innerHeight - h) <= 1, [w, h])
  await win.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
}

/**
 * Layout problems in the current view: page scroll, boxes outside the screen or spilling out of their parent,
 * overlapping siblings, content cut or scrolling sideways.
 */
function problems() {
  const out: string[] = []
  const name = (e: Element) =>
    e.tagName.toLowerCase() + (e.classList.length ? '.' + [...e.classList].join('.') : '') + ` "${(e.textContent ?? '').trim().slice(0, 30)}"`
  const shown = (e: Element) => {
    const s = getComputedStyle(e)
    const r = e.getBoundingClientRect()
    // Visually hidden text (.sr-only, or the same rule applied by a container query) is meant to be cut.
    return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 0 && r.height > 0 && s.clipPath !== 'inset(50%)' && !e.closest('.sr-only, svg, option')
  }
  const inFlow = (e: Element) => !/absolute|fixed/.test(getComputedStyle(e).position)
  const scrolls = (overflow: string) => /auto|scroll/.test(overflow)
  const root = document.documentElement
  if (root.scrollWidth > root.clientWidth || root.scrollHeight > root.clientHeight)
    out.push(`page scrolls: ${root.scrollWidth}x${root.scrollHeight} in ${root.clientWidth}x${root.clientHeight}`)

  for (const e of document.querySelectorAll('#root *')) {
    if (!shown(e)) continue
    const r = e.getBoundingClientRect()
    const s = getComputedStyle(e)
    let reachable = false // inside a scroll container: the part outside the screen can be scrolled to
    for (let a = e.parentElement; a && a !== root; a = a.parentElement) {
      const as = getComputedStyle(a)
      if (scrolls(as.overflowX) || scrolls(as.overflowY)) reachable = true
    }
    if (!reachable && (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1))
      out.push(`off screen: ${name(e)}`)

    const p = e.parentElement!
    const ps = getComputedStyle(p)
    const pr = p.getBoundingClientRect()
    if (inFlow(e) && p.id !== 'root' && ((ps.overflowX === 'visible' && (r.left < pr.left - 1 || r.right > pr.right + 1)) || (ps.overflowY === 'visible' && (r.top < pr.top - 1 || r.bottom > pr.bottom + 1))))
      out.push(`spills out: ${name(e)} from ${name(p)}`)

    // Code blocks and text fields scroll their own content by design.
    if (e.scrollWidth > e.clientWidth + 1 && s.overflowX !== 'visible' && !['PRE', 'TEXTAREA', 'INPUT'].includes(e.tagName)) {
      const ellipsis = s.textOverflow === 'ellipsis' && s.whiteSpace === 'nowrap'
      if (!ellipsis) out.push(`${scrolls(s.overflowX) ? 'scrolls sideways' : 'cut'}: ${name(e)} ${e.scrollWidth} > ${e.clientWidth}`)
    }

    if (!inFlow(e)) continue
    for (let n = e.nextElementSibling; n; n = n.nextElementSibling) {
      if (!shown(n) || !inFlow(n)) continue
      const q = n.getBoundingClientRect()
      if (Math.min(r.right, q.right) - Math.max(r.left, q.left) > 1 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 1)
        out.push(`overlap: ${name(e)} / ${name(n)}`)
    }
  }
  return out
}

test('every view fits the window at any size down to the minimum', async () => {
  const app = await electron.launch({ args: ['.', '--lang=it-IT', '--disable-backgrounding-occluded-windows'], env: { ...process.env, LEARNAING_DATA_DIR: test.info().outputPath('data') } })
  const win = await app.firstWindow()
  // Other tests' windows run in parallel: a covered window counts as hidden and its page stops resizing.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setAlwaysOnTop(true))
  await addMockProvider(win, mock.url)

  // Chat: a long title in the history, wide markdown, an unbroken word and the error bar.
  const box = win.getByRole('textbox', { name: it['composer.label'] })
  await box.fill(
    'Una domanda abbastanza lunga da occupare più righe nella colonna e un titolo lungo nella cronologia\n\n' +
      '| Modello | Contesto | Costo input | Costo output | Latenza media | Licenza |\n|---|---|---|---|---|---|\n| llama-3.3-70b-instruct | 128.000 | 0,59 $ | 0,79 $ | 420 ms | Llama 3.3 Community |\n\n' +
      '```\nconst x = "una riga di codice molto lunga che non va a capo e deve scorrere dentro il proprio blocco"\n```\n\n' +
      'parolasenzaspazimoltolungaparolasenzaspazimoltolungaparolasenzaspazimoltolunga'
  )
  await box.press('Enter')
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
  await box.fill('FAIL')
  await box.press('Enter')
  await expect(win.getByRole('alert')).toBeVisible()
  // The error bar slides in: measured mid-animation it can overlap the thread (seen under parallel load).
  await win.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished)))

  // The smallest window the app allows.
  const minimum = await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0]
    w.setSize(1, 1)
    return w.getContentSize() as [number, number]
  })
  expect(minimum[0]).toBeGreaterThanOrEqual(400)
  expect(minimum[1]).toBeGreaterThanOrEqual(360)
  const all = [...sizes, minimum]

  const report: Record<string, string[]> = {}
  for (const [w, h] of all) {
    await resize(app, win, w, h)
    report[`chat ${w}x${h}`] = await win.evaluate(problems)
    await win.screenshot({ path: test.info().outputPath(`chat-${w}x${h}.png`) })
  }

  // Settings: a model name as long as real gateway ones, a failed check with its reason.
  await win.getByRole('button', { name: it['settings.open'], exact: true }).click()
  await win.getByRole('checkbox', { name: `${it['models.enabled']}: mock-broken` }).click()
  await expect(win.getByRole('cell', { name: /mock-broken upstream exploded/ })).toBeVisible()
  for (const [w, h] of all) {
    await resize(app, win, w, h)
    report[`settings ${w}x${h}`] = await win.evaluate(problems)
    await win.screenshot({ path: test.info().outputPath(`settings-${w}x${h}.png`) })
  }
  await app.close()

  expect(Object.fromEntries(Object.entries(report).filter(([, p]) => p.length))).toEqual({})
})
