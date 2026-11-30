import { _electron as electron, expect, test, type Page } from '@playwright/test'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import it from '../src/shared/locales/it.json'
import { addMockProvider, modelRow, startMockProvider } from './mock-provider'

const pageErrors: Error[] = []
test.afterEach(() => expect(pageErrors.splice(0)).toEqual([]))

let mock: Awaited<ReturnType<typeof startMockProvider>>
test.beforeAll(async () => (mock = await startMockProvider()))
test.afterAll(() => mock.close())
test.beforeEach(() => {
  mock.requests.length = 0
})

/** Launches with everything the app prints (main stdout/stderr, renderer console) captured in `log`. */
async function launch(dataDir: string, log: string[] = []) {
  const app = await electron.launch({ args: ['.', '--lang=it-IT'], env: { ...process.env, LEARNAING_DATA_DIR: dataDir } })
  app.process().stdout?.on('data', (d) => log.push(String(d)))
  app.process().stderr?.on('data', (d) => log.push(String(d)))
  const win = await app.firstWindow()
  win.on('pageerror', (e) => pageErrors.push(e))
  win.on('console', (m) => log.push(m.text()))
  return { app, win, log }
}

async function ask(win: Page, text: string) {
  await win.getByRole('textbox', { name: it['composer.label'] }).fill(text)
  await win.getByRole('button', { name: it['composer.send'] }).click()
}

/** Every file under `dir` whose bytes contain `needle`. */
function filesContaining(dir: string, needle: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((f) => join(dir, f))
    .filter((f) => statSync(f).isFile() && readFileSync(f).includes(needle))
}

const KEY = 'sk-e2e"SECRET\\7f3a9c41d2' // gitleaks:allow (fake key with the characters JSON and URLs escape, only sent to the local mock)
const idle = (win: Page) => expect(win.locator('[aria-busy="true"]')).toHaveCount(0)

/** Every run of 6 characters of KEY, plain, JSON-escaped or URL-encoded: any echo of the key contains one of them. */
const keyFragments = () =>
  [KEY, JSON.stringify(KEY).slice(1, -1), encodeURIComponent(KEY)].flatMap((form) => Array.from({ length: form.length - 5 }, (_, i) => form.slice(i, i + 6)))

test('the API key stays in main: never in the renderer, IPC replies, logs or files on disk', async () => {
  const dir = test.info().outputPath('data')
  const log: string[] = []
  let { app, win } = await launch(dir, log)
  await addMockProvider(win, mock.url, KEY)
  // The key reached the provider (positive control for the checks below).
  expect(mock.requests[0].authorization).toBe(`Bearer ${KEY}`)

  await win.getByRole('button', { name: it['settings.open'], exact: true }).click()
  const card = win.getByRole('article', { name: 'Mock' })
  await expect(card.getByText(it['provider.keySet'])).toBeVisible()
  await expect(card.getByLabel(it['provider.keyLabel'].replace('{name}', 'Mock'))).toHaveValue('')
  await expect(win.getByRole('form', { name: it['provider.add'] }).getByLabel(it['provider.keyOptional'])).toHaveValue('')
  await win.getByRole('button', { name: it['settings.back'] }).click()

  await ask(win, 'Ciao')
  await expect(win.locator('.prose').last()).toContainText('Ciao')
  expect(mock.requests.at(-1)).toEqual({ authorization: `Bearer ${KEY}`, model: 'mock-model', system: expect.stringContaining('tutor') })

  // The provider echoes the key in its error: the user sees it masked.
  await ask(win, 'FAIL')
  const alert = win.getByRole('alert')
  await expect(alert).toContainText('Chiave API mancante o non valida')
  await expect(alert).toContainText('Incorrect API key provided: ***')
  await alert.getByRole('button').click()

  // A partial echo (prefix, stars, suffix) is masked too.
  await ask(win, 'PARTIAL')
  await expect(alert).toContainText('Incorrect API key provided: ***')
  await alert.getByRole('button').click()

  // Everything the renderer can obtain from main, plus the page itself.
  const visible = await win.evaluate(async () => {
    const api = window.api
    const chats = await api.listChats()
    return JSON.stringify([
      await api.listProviders(),
      await api.listModels(),
      chats,
      await api.getSettings(),
      await Promise.all(chats.map((c) => api.listMessages(c.id))),
      document.documentElement.outerHTML
    ])
  })
  expect(visible).toContain('mock-model') // the dump is real
  expect(visible).not.toContain(KEY)
  expect(keyFragments().filter((f) => visible.includes(f))).toEqual([])
  await app.close()

  // Restart: the key was stored encrypted and still works.
  ;({ app, win } = await launch(dir, log))
  await ask(win, 'Di nuovo')
  await expect(win.locator('.prose').last()).toContainText('Di nuovo')
  await idle(win)
  expect(mock.requests.at(-1)?.authorization).toBe(`Bearer ${KEY}`)

  // Removing the key: requests go out without it.
  await win.getByRole('button', { name: it['settings.open'], exact: true }).click()
  await win.getByRole('article', { name: 'Mock' }).getByRole('button', { name: it['provider.removeKey'] }).click()
  await expect(win.getByRole('article', { name: 'Mock' }).getByText(it['provider.keyMissing'])).toBeVisible()
  await win.getByRole('button', { name: it['settings.back'] }).click()
  await ask(win, 'Senza chiave')
  await idle(win)
  expect(mock.requests.at(-1)?.authorization).toBeUndefined()
  await app.close()

  expect(log.join('\n')).toContain('Incorrect API key provided: ***') // main did log the provider error…
  expect(log.join('\n')).not.toContain(KEY) // …but never the key
  expect(keyFragments().filter((f) => log.join('\n').includes(f))).toEqual([])
  expect(filesContaining(dir, KEY)).toEqual([]) // not in the database nor in Chromium's profile
  for (const f of keyFragments()) expect(filesContaining(dir, f)).toEqual([])
})

test('replies stream in and can be stopped; the partial answer is kept', async () => {
  const { app, win } = await launch(test.info().outputPath('data'))
  // No model yet: the composer points to the settings and cannot send.
  await expect(win.getByRole('button', { name: it['chat.noModel'] })).toBeVisible()
  await win.getByRole('textbox', { name: it['composer.label'] }).fill('Domanda')
  await expect(win.getByRole('button', { name: it['composer.send'] })).toBeDisabled()
  await addMockProvider(win, mock.url)

  // The first delta shows while the server is still sending.
  await ask(win, 'SLOW domanda')
  const answer = win.locator('[aria-busy="true"] .prose')
  await expect(answer).toContainText('partial')
  await win.getByRole('button', { name: it['composer.stop'] }).click()
  await idle(win)
  await expect(win.getByRole('article')).toHaveCount(2)
  await expect(win.locator('.prose').last()).toContainText('partial')
  await expect(win.getByRole('button', { name: it['composer.send'] })).toBeVisible()

  // Stopped before any text: nothing saved, the question goes back to the composer.
  await ask(win, 'SILENT domanda')
  await expect(win.getByRole('button', { name: it['composer.stop'] })).toBeVisible()
  await win.getByRole('button', { name: it['composer.stop'] }).click()
  await idle(win)
  await expect(win.getByRole('textbox', { name: it['composer.label'] })).toHaveValue('SILENT domanda')
  await expect(win.getByRole('article')).toHaveCount(2)

  // The stopped exchange was saved.
  await win.getByRole('button', { name: it['chat.new'] }).click()
  await win.getByRole('navigation', { name: it['chat.history'] }).getByRole('button', { name: 'SLOW domanda' }).click()
  await expect(win.getByRole('article')).toHaveCount(2)
  await expect(win.locator('.prose').last()).toContainText('partial')
  await app.close()
})

test('models are checked before use: a broken one is flagged and skipped, Automatic falls back', async () => {
  const { app, win } = await launch(test.info().outputPath('data'))
  await addMockProvider(win, mock.url)
  await win.getByRole('button', { name: it['settings.open'], exact: true }).click()

  // Enabling checks right away; the reason for a failure is shown under the model.
  await modelRow(win, 'mock-broken').getByRole('checkbox', { name: `${it['models.enabled']}: mock-broken` }).click()
  await expect(modelRow(win, 'mock-broken').getByText(it['models.failed'], { exact: true })).toBeVisible()
  await expect(win.getByRole('cell', { name: /mock-broken upstream exploded/ })).toBeVisible()

  // The pricier model wins "best"; it fails only on FALLBACK questions.
  await modelRow(win, 'mock-big').getByRole('checkbox', { name: `${it['models.enabled']}: mock-big` }).click()
  await expect(modelRow(win, 'mock-big').getByText(it['models.ok'], { exact: true })).toBeVisible()
  await modelRow(win, 'mock-big').getByLabel(`${it['models.costOut']}: mock-big`).fill('15')
  await modelRow(win, 'mock-big').getByLabel(`${it['models.costOut']}: mock-big`).blur()
  await expect(modelRow(win, 'mock-big').getByLabel(`${it['models.costOut']}: mock-big`)).toHaveValue('15')
  await win.getByRole('button', { name: it['settings.back'] }).click()

  const picker = win.getByRole('combobox', { name: it['chat.model'] })
  const auto = picker.locator('option').first()
  await expect(auto).toHaveText(it['chat.auto'].replace('{model}', 'mock-big'))
  // A model that failed its check is not offered; the provider name only shows when two models share a name.
  await expect(picker.locator('option', { hasText: 'mock-broken' })).toHaveCount(0)
  await expect(picker.locator('option', { hasText: 'mock-model' })).toHaveText('mock-model')

  // mock-big fails before writing anything: the next candidate answers, mock-broken is never tried.
  await ask(win, 'FALLBACK domanda')
  await idle(win)
  await expect(win.locator('.prose').last()).toContainText('FALLBACK domanda')
  expect(mock.requests.slice(-2).map((r) => r.model)).toEqual(['mock-big', 'mock-model'])
  // The fallback is said under the answer, not hidden (ADR 013).
  const notes = win.locator('.reply-notes').last()
  await expect(notes).toContainText(it['reply.model'].replace('{model}', 'mock-model'))
  await expect(notes.locator('.warning')).toHaveText(it['reply.fallback'].replace('{from}', 'mock-big').replace('{model}', 'mock-model'))
  // Its check only (Gemini retries a 500 twice before giving up, ADR 022).
  expect(mock.requests.filter((r) => r.model === 'mock-broken')).toHaveLength(test.info().project.name === 'gemini' ? 3 : 1)
  await expect(auto).toHaveText(it['chat.auto'].replace('{model}', 'mock-model')) // mock-big is now flagged

  // "Check" again clears the flag.
  await win.getByRole('button', { name: it['settings.open'], exact: true }).click()
  await expect(modelRow(win, 'mock-big').getByText(it['models.failed'], { exact: true })).toBeVisible()
  await modelRow(win, 'mock-big').getByRole('button', { name: it['models.checkLabel'].replace('{name}', 'mock-big') }).click()
  await expect(modelRow(win, 'mock-big').getByText(it['models.ok'], { exact: true })).toBeVisible()
  await app.close()
})

test('automatic choice follows the rules, a chat can pin a model, errors are explained', async () => {
  const dir = test.info().outputPath('data')
  let { app, win } = await launch(dir)
  await addMockProvider(win, mock.url)

  // Enable the second model and give it a price: "best" (chat) picks the pricier one.
  await win.getByRole('button', { name: it['settings.open'], exact: true }).click()
  const card = win.getByRole('article', { name: 'Mock' })
  await card.getByRole('checkbox', { name: `${it['models.enabled']}: mock-big` }).click()
  await expect(card.getByRole('checkbox', { name: `${it['models.enabled']}: mock-big` })).toBeChecked()
  await card.getByLabel(`${it['models.costIn']}: mock-big`).fill('3')
  await card.getByLabel(`${it['models.costOut']}: mock-big`).fill('15')
  await card.getByLabel(`${it['models.costOut']}: mock-big`).blur()
  await expect(card.getByLabel(`${it['models.costOut']}: mock-big`)).toHaveValue('15')
  await win.getByRole('button', { name: it['settings.back'] }).click()

  const picker = win.getByRole('combobox', { name: it['chat.model'] })
  await expect(picker.locator('option').first()).toHaveText(it['chat.auto'].replace('{model}', 'mock-big'))
  await ask(win, 'Prima')
  await idle(win)
  expect(mock.requests.at(-1)?.model).toBe('mock-big')

  // Pin the cheaper model for this chat; it survives a restart.
  await picker.selectOption({ label: 'mock-model' })
  await ask(win, 'Seconda')
  await idle(win)
  expect(mock.requests.at(-1)?.model).toBe('mock-model')
  await app.close()

  ;({ app, win } = await launch(dir))
  await win.getByRole('navigation', { name: it['chat.history'] }).getByRole('button', { name: 'Prima' }).click()
  await expect(win.getByRole('combobox', { name: it['chat.model'] })).toHaveValue(/\d+/)
  await ask(win, 'Terza')
  await idle(win)
  expect(mock.requests.at(-1)?.model).toBe('mock-model')

  // A provider that is not running: a clear message, not a stack trace.
  await win.getByRole('button', { name: it['settings.open'], exact: true }).click()
  const form = win.getByRole('form', { name: it['provider.add'] })
  await form.getByLabel(it['provider.preset']).selectOption({ label: it['provider.custom'] })
  await form.getByLabel(it['provider.name']).fill('Spento')
  await form.getByLabel(it['provider.endpoint']).fill('http://127.0.0.1:9/v1')
  await form.getByRole('button', { name: it['provider.add'] }).click()
  await expect(win.getByRole('alert')).toContainText('Impossibile contattare il provider')
  await expect(win.getByRole('alert')).not.toContainText('Error invoking remote method')
  await expect(win.getByRole('article', { name: 'Spento' })).toBeVisible()
  await app.close()
})
