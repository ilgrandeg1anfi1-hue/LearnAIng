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
  await win.getByRole('radio', { name: it['mode.normal'], exact: true }).check()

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

  // Fast research ("Ricerca"): the question is searched as asked, one model call, the answer streams in.
  const researchCalls = () => mock.requests.filter((r) => r.research).length
  const before = researchCalls()
  // The mode stays chosen; the composer kept the text of the failed send.
  await win.getByRole('button', { name: it['composer.send'] }).click()
  await expect(win.getByRole('status').filter({ hasText: it['research.synthesize'] })).toBeVisible() // the answer starts after 1 s
  await expect(win.locator('[aria-busy="true"]').getByRole('heading', { name: 'Risposta' })).toBeVisible() // streamed: shown before the end
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
  expect(researchCalls() - before).toBe(1) // no plan, no extract calls
  const answerRequest = mock.requests.at(-1)!
  expect(answerRequest.user).toContain(`<source n="1" url="${base}/api"`) // passages fenced as untrusted data

  const report = win.locator('.message.assistant').last()
  await expect(report.getByRole('heading', { name: 'Risposta' })).toBeVisible()
  const cite = translate('it', 'cite.open', { n: '1' })
  await expect(report.getByRole('button', { name: cite }).first()).toBeVisible()
  await expect(report).toContainText('Dato inventato [7].') // not a source it was given: stays text
  // Hovering a citation names its source.
  await report.getByRole('button', { name: cite }).first().hover()
  await expect(report.getByRole('button', { name: cite }).first()).toHaveAttribute('data-source', 'Le api')
  expect(await report.getByRole('button', { name: cite }).first().evaluate((b) => getComputedStyle(b, '::after').content)).toBe('"Le api"')
  await expect(report.locator('details', { has: win.locator('summary', { hasText: it['research.analysis'] }) })).toHaveCount(0) // fast mode: no analysis
  const sources = report.locator('details.sources')
  // No relevance check without the extract step: every page read is a source.
  await expect(sources.locator('summary')).toHaveText(translate('it', 'research.sources', { count: '3' }))
  await sources.locator('summary').click()
  await expect(sources.getByRole('link')).toHaveText(['Le api', 'Ricette', 'I bombi'])
  expect(hits.some((h) => h.includes('secret'))).toBe(false)

  await report.getByRole('button', { name: cite }).first().click()
  const evidence = win.getByRole('complementary', { name: it['evidence.label'] })
  await expect(evidence).toContainText('Le api impollinano il 75% delle colture.')
  await expect(evidence.getByRole('link')).toHaveText(`${base}/api`)
  await win.keyboard.press('Escape')

  // A deep follow-up in the same chat: the planner gets the earlier turns, the second round runs, pages go through extract,
  // and a structured report with a folded analysis is saved.
  const plans = () => mock.requests.filter((r) => r.research && r.user?.includes('<question>') && !r.user.includes('<page') && !r.user.includes('<sources>'))
  const plansBefore = plans().length
  await win.getByRole('radio', { name: it['mode.deep'] }).check()
  await send(win, 'E i bombi?')
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
  await expect(win.locator('.message.assistant')).toHaveCount(2)
  const followUp = plans().slice(plansBefore)
  expect(followUp.length).toBe(2) // one plan per round
  expect(followUp[0].user).toContain('<conversation>')
  expect(followUp[0].user).toContain('Perché le api sono importanti?')
  await expect(win.getByRole('radio', { name: it['mode.deep'] })).toBeChecked() // the mode stays chosen
  // The model saw the pages as fenced, untrusted data.
  const extract = mock.requests.find((r) => r.research && r.user?.includes('<page url='))
  expect(extract?.user).toContain(`<page url="${base}/api"`)
  const deep = win.locator('.message.assistant').last()
  await expect(deep.locator('details.sources summary')).toHaveText(translate('it', 'research.sources', { count: '2' })) // off-topic page dropped
  // The answer comes first; the check of the sources is folded until opened.
  const analysis = deep.locator('details', { has: win.locator('summary', { hasText: it['research.analysis'] }) })
  await expect(analysis.getByText(/^ANALISI/)).toBeHidden()
  await analysis.locator('summary').click()
  await expect(analysis.getByText(/^ANALISI/)).toBeVisible()
  await expect(analysis.getByRole('button', { name: translate('it', 'cite.open', { n: '2' }) })).toBeVisible()

  // Stopped mid-research: nothing saved, the text comes back, and the next research starts normally.
  await send(win, 'Domanda interrotta')
  await expect(win.getByRole('status').filter({ hasText: it['research.synthesize'] })).toBeVisible()
  await win.getByRole('button', { name: it['composer.stop'] }).click()
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
  await expect(win.getByRole('textbox', { name: it['composer.label'] })).toHaveValue('Domanda interrotta')
  await expect(win.locator('.message.assistant')).toHaveCount(2)
  await win.getByRole('radio', { name: it['mode.normal'], exact: true }).check()
  await win.getByRole('button', { name: it['composer.send'] }).click()
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
  await expect(win.locator('.message.assistant')).toHaveCount(3)
  await expect(win.getByRole('alert')).toHaveCount(0)

  // Saved: still there after a restart, with its sources.
  await app.close()
  ;({ app, win } = await launch(dir))
  await win.getByRole('button', { name: 'Perché le api sono importanti?' }).click()
  await expect(win.locator('.message.assistant details.sources summary').first()).toHaveText(translate('it', 'research.sources', { count: '3' }))
  await app.close()
})
