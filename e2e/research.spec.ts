import { _electron as electron, expect, test, type Page } from '@playwright/test'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import it from '../src/shared/locales/it.json'
import { translate } from '../src/shared/i18n'
import { addMockProvider, startMockProvider } from './mock-provider'

const pageErrors: Error[] = []
test.afterEach(() => expect(pageErrors.splice(0)).toEqual([]))

// A fake SearXNG and the pages its results point to, on 127.0.0.1 (allowed only in unpackaged test runs, see
// LEARNAING_TEST_LOOPBACK). One result points to 127.0.0.2, which stays blocked: it must never be requested.
// The same handler listens on three ports: each port is its own site, since research takes few pages per site.
let mock: Awaited<ReturnType<typeof startMockProvider>>
let web: Server
let sites: Server[]
let base: string
let site2: string
let site3: string
const hits: string[] = []
test.beforeAll(async () => {
  mock = await startMockProvider()
  const handler = (req: IncomingMessage, res: ServerResponse) => {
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
            { url: `${site2}/cucina`, title: 'Cucina', content: '' },
            { url: `${site3}/bombi`, title: 'Bombi', content: '' }
          ]
        })
      )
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
  ;[base, site2, site3] = sites.map((s) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`)
  web = sites[0]
})
test.afterAll(async () => {
  for (const s of sites) {
    s.closeAllConnections()
    await new Promise((r) => s.close(r))
  }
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
  // Without the extract step, a page sharing no word with the question is dropped by the keyword check.
  await expect(sources.locator('summary')).toHaveText(translate('it', 'research.sources', { count: '2' }))
  await sources.locator('summary').click()
  await expect(sources.getByRole('link')).toHaveText(['Le api', 'I bombi'])
  expect(hits).toContain('/cucina') // read, then judged off topic
  expect(hits.some((h) => h.includes('secret'))).toBe(false)

  await report.getByRole('button', { name: cite }).first().click()
  const evidence = win.getByRole('complementary', { name: it['evidence.label'] })
  await expect(evidence).toContainText('Le api impollinano il 75% delle colture.')
  await expect(evidence.getByRole('link')).toHaveText(`${base}/api`)
  await win.keyboard.press('Escape')

  // A deep follow-up in the same chat: the lead plans angles with the earlier turns, agents run, the lead reviews,
  // pages go through extract, and the report streams with its analysis folded and the unchecked number flagged.
  const plans = () => mock.requests.filter((r) => r.research && r.user?.includes('<question>') && !r.user.includes('<page') && !r.user.includes('<sources>'))
  const plansBefore = plans().length
  await win.getByRole('radio', { name: it['mode.deep'] }).check()
  await send(win, 'E i bombi?')
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
  await expect(win.locator('.message.assistant')).toHaveCount(2)
  const followUp = plans().slice(plansBefore)
  expect(followUp.length).toBe(2) // the angles, then the review
  expect(followUp[1].user).toContain('<angles>\n- Le api\n- I bombi\n</angles>')
  expect(followUp[0].user).toContain('<conversation>')
  expect(followUp[0].user).toContain('Perché le api sono importanti?')
  await expect(win.getByRole('radio', { name: it['mode.deep'] })).toBeChecked() // the mode stays chosen
  // The model saw the pages as fenced, untrusted data.
  expect(mock.requests.some((r) => r.research && r.user?.includes(`<page url="${base}/api"`))).toBe(true)
  const deep = win.locator('.message.assistant').last()
  await expect(deep.locator('details.sources summary')).toHaveText(translate('it', 'research.sources', { count: '2' })) // off-topic page dropped
  // The answer comes first; the check of the sources is folded until opened.
  const analysis = deep.locator('details', { has: win.locator('summary', { hasText: it['research.analysis'] }) })
  await expect(analysis.getByText(/^ANALISI/)).toBeHidden()
  await analysis.locator('summary').click()
  await expect(analysis.getByText(/^ANALISI/)).toBeVisible()
  await expect(analysis.getByRole('button', { name: translate('it', 'cite.open', { n: '2' }) })).toBeVisible()
  await expect(analysis).toContainText(it['research.angles'])
  await expect(analysis.getByRole('listitem')).toHaveText(['Le api', 'I bombi'])
  await expect(deep.locator('blockquote')).toContainText(translate('it', 'research.unchecked', { numbers: '99' }))
  expect(await deep.innerText()).not.toContain('analysis -->')
  const reportRequest = mock.requests.findLast((r) => r.research && r.user?.includes('<sources>'))
  expect(reportRequest?.user).toContain('<conflicts>\n- CONFLITTO tra [1] e [2]\n</conflicts>')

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
  await expect(win.locator('.message.assistant details.sources summary').first()).toHaveText(translate('it', 'research.sources', { count: '2' }))
  await app.close()
})

test('Automatica: a news question searches the web by itself; a failed search still gets an answer, flagged', async () => {
  const { app, win } = await launch(test.info().outputPath('dati'))
  await addMockProvider(win, mock.url)
  const setEngine = async (url: string) => {
    await win.getByRole('button', { name: it['settings.open'], exact: true }).click()
    const form = win.getByRole('form', { name: it['search.title'] })
    await form.getByLabel(it['search.engine']).selectOption({ label: 'SearXNG' })
    await form.getByLabel(it['provider.endpoint']).fill(url)
    await form.getByRole('button', { name: it['search.save'] }).click()
    await expect(form.getByRole('status')).toContainText(url)
    await win.getByRole('button', { name: it['settings.back'] }).click()
  }
  await setEngine(base)
  await expect(win.getByRole('radio', { name: it['mode.auto'] })).toBeChecked()
  const researchCalls = () => mock.requests.filter((r) => r.research).length

  const before = researchCalls()
  await send(win, 'Quali sono le ultime notizie sulle api?')
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
  expect(researchCalls() - before).toBe(1) // fast research, as if "Ricerca" had been picked
  const report = win.locator('.message.assistant').last()
  await expect(report.locator('details.sources')).toBeVisible()
  await expect(report.locator('.reply-notes')).toContainText(translate('it', 'task.summary', { what: it['task.web.normal'] }))

  // A question that needs no web: answered in chat, no search.
  await send(win, 'Calcola 2 + 2')
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
  expect(researchCalls() - before).toBe(1)
  await expect(win.locator('.message.assistant').last().locator('.prose strong').first()).toHaveText('echo')

  // The engine fails (404): the answer comes from the model alone, with a warning; no error.
  await setEngine(`${base}/giu`)
  await send(win, 'Quali sono le ultime notizie sui bombi?')
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
  await expect(win.getByRole('alert')).toHaveCount(0)
  const fallback = win.locator('.message.assistant').last()
  await expect(fallback.locator('.reply-notes .warning')).toHaveText(it['task.searchFailed'])
  await expect(fallback.locator('details.sources')).toHaveCount(0)
  expect(mock.requests.filter((r) => r.system !== undefined).at(-1)?.system).toContain('No web search was possible')
  await app.close()
})
