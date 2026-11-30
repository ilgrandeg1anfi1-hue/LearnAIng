import { _electron as electron, expect, test } from '@playwright/test'
import it from '../src/shared/locales/it.json'
import { addMockProvider, modelRow, startMockProvider } from './mock-provider'

// Runs only in the "gemini" project (playwright.config.ts): what is specific to the Gemini protocol (ADR 022). The
// features themselves run there too, through the other specs.
const pageErrors: Error[] = []
test.afterEach(() => expect(pageErrors.splice(0)).toEqual([]))

let mock: Awaited<ReturnType<typeof startMockProvider>>
test.beforeAll(async () => (mock = await startMockProvider()))
test.afterAll(() => mock.close())

const KEY = 'AIza-e2e-FAKE-7f3a9c41d2' // gitleaks:allow (fake key, only sent to the local mock)

test('Gemini from the settings preset: key in its header only, text models only, chat streamed and stoppable', async () => {
  const app = await electron.launch({ args: ['.', '--lang=it-IT'], env: { ...process.env, LEARNAING_DATA_DIR: test.info().outputPath('data') } })
  const win = await app.firstWindow()
  win.on('pageerror', (e) => pageErrors.push(e))

  // The preset fills the official endpoint; the test points it at the mock.
  await win.getByRole('button', { name: it['settings.open'], exact: true }).click()
  const form = win.getByRole('form', { name: it['provider.add'] })
  await form.getByLabel(it['provider.preset']).selectOption({ label: 'Google Gemini' })
  await expect(form.getByLabel(it['provider.name'])).toHaveValue('Google Gemini')
  await expect(form.getByLabel(it['provider.endpoint'])).toHaveValue('https://generativelanguage.googleapis.com/v1beta')
  await win.getByRole('button', { name: it['settings.back'] }).click()
  await addMockProvider(win, mock.url, KEY)

  // Every request carried the key as x-goog-api-key, never as a Bearer header or in the URL.
  expect(mock.gemini.length).toBeGreaterThanOrEqual(2) // listing + the check run when the model was enabled
  for (const r of mock.gemini) {
    expect(r.key).toBe(KEY)
    expect(r.authorization).toBeUndefined()
    expect(r.url).not.toContain(KEY)
  }

  // The listing: chat models with Gemini's input limit; the embedding model is left out.
  await win.getByRole('button', { name: it['settings.open'], exact: true }).click()
  await expect(modelRow(win, 'mock-model')).toBeVisible()
  await expect(modelRow(win, 'mock-model').getByRole('spinbutton', { name: `${it['models.context']}: mock-model` })).toHaveValue('1048576')
  await expect(modelRow(win, 'mock-embedding')).toHaveCount(0)
  await expect(win.getByRole('article', { name: 'Mock' }).getByText(it['provider.keySet'])).toBeVisible()
  await win.getByRole('button', { name: it['settings.back'] }).click()

  // Chat: the tutor prompt goes as systemInstruction, the answer streams in.
  await win.getByRole('textbox', { name: it['composer.label'] }).fill('Ciao Gemini')
  await win.getByRole('button', { name: it['composer.send'] }).click()
  await expect(win.locator('.prose').last()).toContainText('Ciao Gemini')
  const chat = mock.gemini.at(-1)!.body as { systemInstruction: { parts: { text: string }[] }; contents: { role: string }[] }
  expect(chat.systemInstruction.parts[0].text).toContain('tutor')
  expect(chat.contents.at(-1)?.role).toBe('user')

  // Stopped while streaming: the partial answer is kept.
  await win.getByRole('textbox', { name: it['composer.label'] }).fill('SLOW domanda')
  await win.getByRole('button', { name: it['composer.send'] }).click()
  await expect(win.locator('[aria-busy="true"] .prose')).toContainText('partial')
  await win.getByRole('button', { name: it['composer.stop'] }).click()
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
  await expect(win.locator('.prose').last()).toContainText('partial')

  // A wrong key: Gemini's error, shown as a key problem, masked.
  await win.getByRole('textbox', { name: it['composer.label'] }).fill('FAIL')
  await win.getByRole('button', { name: it['composer.send'] }).click()
  await expect(win.getByRole('alert')).toContainText('Chiave API mancante o non valida')
  await expect(win.getByRole('alert')).not.toContainText(KEY)
  await app.close()
})
