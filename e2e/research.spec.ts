import { _electron as electron, expect, test, type Page } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import it from '../src/shared/locales/it.json'
import { translate } from '../src/shared/i18n'
import { addMockProvider, startMockProvider } from './mock-provider'

const pageErrors: Error[] = []
test.afterEach(() => expect(pageErrors.splice(0)).toEqual([]))

// A fake SearXNG and the pages its results point to, on 127.0.0.1 (allowed only in unpackaged test runs, see
// LEARNAING_TEST_LOOPBACK). One result points to 127.0.0.2, which stays blocked: it must never be requested.
let mock: Awaited<ReturnType<typeof startMockProvider>>
let web: Server
let base: string
const hits: string[] = []
test.beforeAll(async () => {
  mock = await startMockProvider()
  web = createServer((req, res) => {
    hits.push(req.url!)
    const html = (title: string, text: string) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end(`<html><head><title>${title}</title></head><body><p>${text}</p></body></html>`)
    }
    if (req.url!.startsWith('/search?')) {
      const port = (web.address() as AddressInfo).port
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          results: [
            { url: `${base}/api`, title: 'Api', content: '' },
            { url: `http://127.0.0.2:${port}/secret`, title: 'Interno', content: '' },
            { url: `${base}/cucina`, title: 'Cucina', content: '' },
            { url: `${base}/bombi`, title: 'Bombi', content: '' }
          ]
        })
      )
    } else if (req.url === '/api') html('Le api', 'Le api impollinano il 75% delle colture.')
    else if (req.url === '/bombi') html('I bombi', 'I bombi volano anche a 5 gradi.')
    else if (req.url === '/cucina') html('Ricette', 'OFFTOPIC ricette di cucina.')
    else {
      res.writeHead(404)
      res.end()
    }
  })
  await new Promise<void>((resolve) => web.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(web.address() as AddressInfo).port}`
})
test.afterAll(async () => {
  web.closeAllConnections()
  await new Promise((r) => web.close(r))
  await mock.close()
})

async function launch(dataDir: string) {
  const app = await electron.launch({
    args: ['.', '--lang=it-IT'],
    env: { ...process.env, LEARNAING_DATA_DIR: dataDir, LEARNAING_TEST_LOOPBACK: '1' }
  })
  const win = await app.firstWindow()
  win.on('pageerror', (e) => pageErrors.push(e))
  return { app, win }
}

async function send(win: Page, text: string) {
  await win.getByRole('textbox', { name: it['composer.label'] }).fill(text)
  await win.getByRole('button', { name: it['composer.send'] }).click()
}

test('web research: progress, report with checked citations, sources saved with the chat', async () => {
  const dir = test.info().outputPath('dati')
  let { app, win } = await launch(dir)
  await addMockProvider(win, mock.url)
  await win.getByLabel(it['mode.label']).selectOption({ label: it['mode.normal'] })

  // No engine yet: explained, nothing saved.
  await send(win, 'Perché le api sono importanti?')
  await expect(win.getByRole('alert')).toContainText(it['research.noEngine'])
  await win.getByRole('button', { name: it['error.dismiss'] }).click()

  await win.getByRole('button', { name: it['settings.open'], exact: true }).click()
  const form = win.getByRole('form', { name: it['search.title'] })
  await form.getByLabel(it['search.engine']).selectOption({ label: 'SearXNG' })
  await form.getByLabel(it['provider.endpoint']).fill(base)
  await form.getByRole('button', { name: it['search.save'] }).click()
  await expect(form.getByRole('status')).toContainText(base)
  await win.getByRole('button', { name: it['settings.back'] }).click()

  // The mode stays chosen; the composer kept the text of the failed send.
  await win.getByRole('button', { name: it['composer.send'] }).click()
  await expect(win.getByRole('status').filter({ hasText: it['research.synthesize'] })).toBeVisible() // the report takes 1 s
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)

  const report = win.locator('.message.assistant').last()
  await expect(report.getByRole('heading', { name: 'Risposta' })).toBeVisible()
  const cite = translate('it', 'cite.open', { n: '1' })
  await expect(report.getByRole('button', { name: cite })).toBeVisible()
  await expect(report).toContainText('Dato inventato [7].') // not a source it was given: stays text
  const sources = report.locator('details.sources')
  await expect(sources.locator('summary')).toHaveText(translate('it', 'research.sources', { count: '2' })) // off-topic page dropped
  await sources.locator('summary').click()
  await expect(sources.getByRole('link')).toHaveText(['Le api', 'I bombi'])
  expect(hits.some((h) => h.includes('secret'))).toBe(false)

  await report.getByRole('button', { name: cite }).click()
  const evidence = win.getByRole('complementary', { name: it['evidence.label'] })
  await expect(evidence).toContainText('Le api impollinano il 75% delle colture.')
  await expect(evidence.getByRole('link')).toHaveText(`${base}/api`)
  await win.keyboard.press('Escape')

  // The model saw the pages as fenced, untrusted data.
  const extract = mock.requests.find((r) => r.research && r.user?.includes('<page url='))
  expect(extract?.user).toContain(`<page url="${base}/api"`)

  // Saved: still there after a restart, with its sources.
  await app.close()
  ;({ app, win } = await launch(dir))
  await win.getByRole('button', { name: 'Perché le api sono importanti?' }).click()
  await expect(win.locator('.message.assistant details.sources summary')).toHaveText(translate('it', 'research.sources', { count: '2' }))
  await app.close()
})
