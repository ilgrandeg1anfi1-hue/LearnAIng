// Provider errors in the real app (QA 2026-11-23): a 400 for one request does not disable the model, and a stream cut
// off without [DONE] is an error, not a complete answer. Fake OpenAI-compatible server on 127.0.0.1, port 0.
import { _electron as electron, expect, test, type Page } from '@playwright/test'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import it from '../src/shared/locales/it.json'
import { modelRow } from './mock-provider'

const pageErrors: Error[] = []
test.afterEach(() => expect(pageErrors.splice(0)).toEqual([]))

// qa-model: answers "Risposta breve" and ends with [DONE]. A last user message with TOOLONG gets HTTP 400 (context too long).
// qa-cut: streams "Il " and "mondo", then closes the connection without [DONE] and without finish_reason.
let server: Server
let url: string
test.beforeAll(async () => {
  server = createServer((req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('connection', 'close')
    if (req.method === 'GET' && req.url === '/v1/models') {
      res.end(JSON.stringify({ data: [{ id: 'qa-model' }, { id: 'qa-cut' }] }))
      return
    }
    let raw = ''
    req.on('data', (d) => (raw += d))
    req.on('end', () => {
      const { model, messages } = JSON.parse(raw) as { model: string; messages: { role: string; content: string }[] }
      const last = messages.filter((m) => m.role === 'user').at(-1)?.content ?? ''
      if (model === 'qa-model' && last.includes('TOOLONG')) {
        res.writeHead(400, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { message: "This model's maximum context length is 8192 tokens. However, you requested 9000 tokens." } }))
        return
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const send = (content: string) => res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`)
      if (model === 'qa-cut') {
        send('Il ')
        send('mondo')
        res.end()
        return
      }
      send('Risposta ')
      send('breve')
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`)
      res.end('data: [DONE]\n\n')
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
})
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

/** Adds the fake as a custom provider and enables one model, waiting for its check (same steps as the mock helper). */
async function addProvider(win: Page, model: string) {
  await win.getByRole('button', { name: it['settings.open'], exact: true }).click()
  const form = win.getByRole('form', { name: it['provider.add'] })
  await form.getByLabel(it['provider.preset']).selectOption({ label: it['provider.custom'] })
  await form.getByLabel(it['provider.name']).fill('QA')
  await form.getByLabel(it['provider.endpoint']).fill(url)
  await form.getByRole('button', { name: it['provider.add'] }).click()
  const enable = win.getByRole('article', { name: 'QA' }).getByRole('checkbox', { name: `${it['models.enabled']}: ${model}` })
  await enable.click() // not check(): the box turns checked only after main confirms
  await expect(enable).toBeChecked()
  await expect(modelRow(win, model).getByText(it['models.ok'], { exact: true })).toBeVisible()
  await win.getByRole('button', { name: it['settings.back'] }).click()
}

async function ask(win: Page, text: string) {
  await win.getByRole('textbox', { name: it['composer.label'] }).fill(text)
  await win.getByRole('button', { name: it['composer.send'] }).click()
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
}

async function launch(dataDir: string) {
  const app = await electron.launch({ args: ['.', '--lang=it-IT'], env: { ...process.env, LEARNAING_DATA_DIR: dataDir, LEARNAING_TEST_LOOPBACK: '1' } })
  const win = await app.firstWindow()
  win.on('pageerror', (e) => pageErrors.push(e))
  return { app, win }
}

test('baseline: a normal stream ending with [DONE] shows the answer with no alert and no warning', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'learnaing-e2e-provider-errors-'))
  const { app, win } = await launch(dir)
  try {
    await addProvider(win, 'qa-model')
    await ask(win, 'Ciao')
    await expect(win.locator('.prose').last()).toContainText('Risposta breve')
    await expect(win.getByRole('alert')).toHaveCount(0)
    await expect(win.locator('.reply-notes .warning')).toHaveCount(0)
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a 400 caused by a too-long request does not disable the model for later chats', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'learnaing-e2e-provider-errors-'))
  const { app, win } = await launch(dir)
  try {
    await addProvider(win, 'qa-model')
    await ask(win, 'TOOLONG domanda')
    // The request is refused and the user is told why.
    await expect(win.getByRole('alert')).toContainText('HTTP 400')
    // The model itself is healthy: a short question must be answered by it.
    await win.getByRole('alert').getByRole('button', { name: it['error.dismiss'] }).click()
    // The composer still sends: the 400 did not flag the model (a flagged model disables Send, renderer route()).
    await win.getByRole('textbox', { name: it['composer.label'] }).fill('Ciao')
    await expect(win.getByRole('button', { name: it['composer.send'] })).toBeEnabled()
    await ask(win, 'Ciao')
    await expect(win.locator('.prose').last()).toContainText('Risposta breve')
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a stream closed without [DONE] is not presented as a complete answer', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'learnaing-e2e-provider-errors-'))
  const { app, win } = await launch(dir)
  try {
    await addProvider(win, 'qa-cut')
    await ask(win, 'Ciao')
    // The cut is said, not silently accepted as complete.
    await expect(win.getByRole('alert').or(win.locator('.reply-notes .warning'))).toBeVisible()
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
