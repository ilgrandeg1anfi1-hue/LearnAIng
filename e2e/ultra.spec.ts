import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { execSync } from 'node:child_process'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import it from '../src/shared/locales/it.json'
import { translate } from '../src/shared/i18n'
import { lowContrast } from './contrast'
import { addMockProvider, startMockProvider } from './mock-provider'

// Conoscenza Ultra (ADR 018) against the mock model and a fake SearXNG whose results depend on the query: "api" finds
// the page on bees (and an off-topic one), "bombi" the page on bumblebees. The mock's gap analysis asks for "api", then
// "bombi", then nothing: three iterations, the last one finding nothing left to add.
const pageErrors: Error[] = []
test.afterEach(() => expect(pageErrors.splice(0)).toEqual([]))

let mock: Awaited<ReturnType<typeof startMockProvider>>
let sites: Server[]
let base: string
const hits: string[] = []
test.beforeAll(async () => {
  mock = await startMockProvider()
  const urls = () => sites.map((s) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`)
  const handler = (req: IncomingMessage, res: ServerResponse) => {
    hits.push(req.url!)
    const html = (title: string, text: string) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end(`<html><head><title>${title}</title></head><body><p>${text}</p></body></html>`)
    }
    if (req.url!.startsWith('/search?')) {
      const q = new URL(req.url!, 'http://x').searchParams.get('q')
      const [a, b, c] = urls()
      const results = q === 'api' ? [`${a}/api`, `${b}/cucina`] : q === 'bombi' ? [`${c}/bombi`] : []
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ results: results.map((url) => ({ url, title: '', content: '' })) }))
    } else if (req.url === '/api') html('Le api', 'Le api impollinano il 75% delle colture.')
    else if (req.url === '/bombi') html('I bombi', 'I bombi, come le api, volano anche a 5 gradi.')
    else if (req.url === '/cucina') html('Ricette', 'OFFTOPIC ricette di cucina.')
    else {
      res.writeHead(404)
      res.end()
    }
  }
  sites = [createServer(handler), createServer(handler), createServer(handler)]
  await Promise.all(sites.map((s) => new Promise<void>((resolve) => s.listen(0, '127.0.0.1', resolve))))
  base = urls()[0]
})
test.afterAll(async () => {
  for (const s of sites) {
    s.closeAllConnections()
    await new Promise((r) => s.close(r))
  }
  await mock.close()
})

async function launch(dataDir: string) {
  const app = await electron.launch({ args: ['.', '--lang=it-IT'], env: { ...process.env, LEARNAING_DATA_DIR: dataDir, LEARNAING_TEST_LOOPBACK: '1' } })
  const win = await app.firstWindow()
  win.on('pageerror', (e) => pageErrors.push(e))
  return { app, win }
}

async function setUp(win: Page) {
  await addMockProvider(win, mock.url)
  await win.getByRole('button', { name: it['settings.open'], exact: true }).click()
  const form = win.getByRole('form', { name: it['search.title'] })
  await form.getByLabel(it['search.engine']).selectOption({ label: 'SearXNG' })
  await form.getByLabel(it['provider.endpoint']).fill(base)
  await form.getByRole('button', { name: it['search.save'] }).click()
  await expect(form.getByRole('status')).toContainText(base)
  await win.getByRole('button', { name: it['settings.back'] }).click()
}

async function readableInBothThemes(app: ElectronApplication, win: Page) {
  await win.emulateMedia({ colorScheme: null })
  for (const theme of ['light', 'dark'] as const) {
    await app.evaluate(({ nativeTheme }, source) => (nativeTheme.themeSource = source), theme)
    await expect.poll(() => app.evaluate(({ nativeTheme }) => nativeTheme.shouldUseDarkColors)).toBe(theme === 'dark')
    expect(await lowContrast(win)).toEqual([])
  }
  await app.evaluate(({ nativeTheme }) => (nativeTheme.themeSource = 'system'))
}

const ask = (win: Page, text: string) => win.getByRole('textbox', { name: it['composer.label'] }).fill(text).then(() => win.getByRole('button', { name: it['composer.send'] }).click())
const tr = (key: keyof typeof it, vars: Record<string, string>) => translate('it', key, vars)
const searches = (q: string) => hits.filter((h) => h.startsWith('/search?') && new URL(h, 'http://x').searchParams.get('q') === q).length

test('Conoscenza Ultra: limits confirmed first, progress, crash mid-run, resumed where it stopped', async () => {
  const dir = test.info().outputPath('dati')
  let { app, win } = await launch(dir)
  await setUp(win)
  await win.getByRole('radio', { name: it['mode.ultra'], exact: true }).check()

  // Nothing runs before the limits are confirmed: the form shows them with the estimate.
  const before = mock.requests.length
  await ask(win, 'Perché le api sono importanti?')
  const confirm = win.getByRole('form', { name: it['ultra.confirm'] })
  await expect(confirm.getByRole('status')).toContainText('Stima: circa')
  await expect(win.locator('.welcome')).toHaveCount(0) // the greeting would overlap the question being confirmed
  await expect(confirm.getByRole('status')).toContainText('0,00 USD') // the mock runs on loopback: a local model, free
  expect(mock.requests.length).toBe(before)
  await confirm.getByLabel(it['ultra.limit.iterations']).fill('0')
  await expect(confirm.getByRole('button', { name: it['ultra.start'] })).toBeDisabled() // out of bounds
  await confirm.getByLabel(it['ultra.limit.iterations']).fill('3')
  await readableInBothThemes(app, win)
  await confirm.getByRole('button', { name: it['ultra.start'] }).click()

  // The panel: iteration, stage, budgets, sources and gaps.
  const panel = win.getByRole('region', { name: it['ultra.panel'] })
  await expect(panel.getByRole('status')).toContainText(tr('ultra.iteration', { n: '1', limit: '3' }))
  await expect(panel.getByText('Le api', { exact: true })).toBeVisible() // the open gap
  await expect(panel.getByRole('meter', { name: it['ultra.budget.tokens'] })).toBeVisible()
  await expect(panel.getByRole('status')).toContainText(tr('ultra.iteration', { n: '2', limit: '3' }))
  // The bees page from iteration 1; under load iteration 2 may already have read the bumblebees too.
  await expect(panel.locator('summary')).toHaveText(/^Fonti raccolte \([12]\)$/)

  // Crash in iteration 2: the whole process tree dies at once, without any cleanup (a lone renderer left alive would
  // keep the single-instance lock).
  const dead = new Promise((resolve) => app.process().once('exit', resolve))
  execSync(`taskkill /pid ${app.process().pid} /t /f`, { stdio: 'ignore' })
  await dead
  ;({ app, win } = await launch(dir))
  await win.getByRole('button', { name: 'Perché le api sono importanti?' }).click()
  const interrupted = win.getByRole('region', { name: it['ultra.panel'] })
  await expect(interrupted).toContainText(tr('ultra.interrupted', { n: '2' }))
  const spent = Number((await interrupted.getByRole('meter', { name: it['ultra.budget.tokens'] }).getAttribute('value')) ?? 0)
  expect(spent).toBeGreaterThan(0) // the budget already spent is kept
  expect(searches('api')).toBe(1)

  await interrupted.getByRole('button', { name: it['ultra.resume'] }).click()
  const report = win.locator('article.message.assistant').last()
  await expect(report).toContainText('Le api impollinano gran parte delle colture', { timeout: 30_000 })
  await expect(win.getByRole('region', { name: it['ultra.panel'] })).toHaveCount(0)
  // Iteration 1 was not done again: its search and its page were not repeated; iteration 2 found the bumblebees.
  expect(searches('api')).toBe(1)
  expect(hits.filter((h) => h === '/api')).toHaveLength(1)
  expect(searches('bombi')).toBeGreaterThanOrEqual(1)
  await expect(report.locator('details.sources summary')).toHaveText(tr('research.sources', { count: '2' }))
  await report.getByText(it['research.analysis']).click()
  await expect(report).toContainText(tr('ultra.iterations', { used: '3', limit: '3' }))
  await expect(report).toContainText(tr('ultra.stop', { reason: it['ultra.stop.complete'] }))
  // Saved: still there after a restart, and no run left to resume.
  await app.close()
  ;({ app, win } = await launch(dir))
  await win.getByRole('button', { name: 'Perché le api sono importanti?' }).click()
  await expect(win.locator('article.message.assistant')).toHaveCount(1)
  await expect(win.getByRole('region', { name: it['ultra.panel'] })).toHaveCount(0)
  await app.close()
})

test('Conoscenza Ultra: stopped, nothing more runs; resumable or discarded', async () => {
  const { app, win } = await launch(test.info().outputPath('dati'))
  await setUp(win)
  await win.getByRole('radio', { name: it['mode.ultra'], exact: true }).check()
  await ask(win, 'Come volano i bombi?')
  await win.getByRole('form', { name: it['ultra.confirm'] }).getByRole('button', { name: it['ultra.start'] }).click()
  const panel = win.getByRole('region', { name: it['ultra.panel'] })
  await expect(panel.getByRole('status')).toContainText(it['ultra.stage.report']) // the report streams for 2 s
  await win.getByRole('button', { name: it['composer.stop'] }).click()
  await expect(panel).toContainText(tr('ultra.interrupted', { n: '1' }))
  const requests = mock.requests.length
  const pages = hits.length
  await win.waitForTimeout(3_000)
  expect(mock.requests.length).toBe(requests)
  expect(hits.length).toBe(pages)
  await expect(win.locator('article.message.assistant')).toHaveCount(0)

  await panel.getByRole('button', { name: it['ultra.discard'] }).click()
  await expect(panel).toHaveCount(0)
  // Escape on the limits gives the question back to the composer.
  await ask(win, 'Seconda domanda')
  await win.getByRole('form', { name: it['ultra.confirm'] }).getByLabel(it['ultra.limit.sources']).press('Escape')
  await expect(win.getByRole('textbox', { name: it['composer.label'] })).toHaveValue('Seconda domanda')
  await app.close()
})
