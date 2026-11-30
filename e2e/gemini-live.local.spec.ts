// Manual live check of Google Gemini (ADR 022), never in CI. Real API, real web (built-in SearXNG), real spending.
//   npm run searxng && npm run build
//   $env:GEMINI_API_KEY = '<key>'; $env:GEMINI_MODEL = '<model id, optional>'; npx playwright test gemini-live
// The key is typed into the app like a user would and never printed. Fresh data folder in test-results, deleted after.
import { _electron as electron, expect, test, type Page } from '@playwright/test'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import it from '../src/shared/locales/it.json'
import { connect } from '../src/main/providers'

const key = process.env.GEMINI_API_KEY
const searxng = join(__dirname, '../vendor/searxng')
test.skip(!key, 'GEMINI_API_KEY not set')
test.setTimeout(45 * 60_000)

const BASE = 'https://generativelanguage.googleapis.com/v1beta'
const log = (...a: unknown[]) => console.log('[gemini-live]', ...a)

/** Sends `q` and waits until the answer is saved or an error shows; returns timings and the text. */
async function ask(win: Page, q: string, limit = 20 * 60_000) {
  const saved = win.locator('.message.assistant:not([aria-busy])')
  const before = await saved.count()
  const t0 = Date.now()
  await win.getByRole('textbox', { name: it['composer.label'] }).fill(q)
  await win.getByRole('button', { name: it['composer.send'] }).click()
  let firstText: number | undefined
  while ((await saved.count()) <= before && !(await win.getByRole('alert').count())) {
    if (Date.now() - t0 > limit) throw new Error(`no answer within ${limit / 1000} s`)
    if (firstText === undefined && (await win.locator('[aria-busy="true"] .prose').count())) firstText = Date.now() - t0
    await win.waitForTimeout(200)
  }
  const alert = (await win.getByRole('alert').count()) ? await win.getByRole('alert').textContent() : null
  return { alert, firstText, total: Date.now() - t0, text: alert ? '' : ((await saved.last().textContent()) ?? '') }
}

test('Gemini live: listing, check, streamed chat, deep research, Conoscenza Ultra and its token count', async () => {
  // 1. The adapter alone: billed output (thinking included) against the app's character estimate.
  const direct = connect({ kind: 'gemini', baseUrl: BASE, apiKey: key })
  const listed = await direct.models()
  log('models listed:', listed.length, listed.slice(0, 8).map((m) => `${m.name} (${m.context ?? '?'})`).join(', '))
  expect(listed.length).toBeGreaterThan(0)
  expect(listed.some((m) => /embedding/.test(m.name))).toBe(false)
  const model = process.env.GEMINI_MODEL ?? listed.find((m) => /flash/.test(m.name) && !/image|tts|live|audio/.test(m.name))?.name
  expect(model, 'no Flash model: set GEMINI_MODEL').toBeTruthy()
  let text = ''
  let billed: number | undefined
  let deltas = 0
  for await (const d of direct.stream([{ role: 'user', content: 'Elenca cinque pianeti, uno per riga.' }], { model: model!, maxTokens: 2048, onOutputTokens: (n) => (billed = n) })) {
    text += d
    deltas++
  }
  log(`direct: ${deltas} deltas, ${text.length} chars, billed output ${billed} tokens, app estimate ${Math.ceil(text.length / 3)}`)
  expect(text.length).toBeGreaterThan(0)
  expect(billed).toBeGreaterThan(0)

  // 2. The app, from a fresh data folder: preset, key, listing, check.
  const dir = test.info().outputPath('data')
  const env = { ...process.env, LEARNAING_DATA_DIR: dir, ...(existsSync(join(searxng, 'python', 'python.exe')) && { LEARNAING_SEARXNG_DIR: searxng }) }
  const app = await electron.launch({ args: ['.', '--lang=it-IT'], env })
  try {
    const win = await app.firstWindow()
    await win.getByRole('button', { name: it['settings.open'], exact: true }).click()
    const form = win.getByRole('form', { name: it['provider.add'] })
    await form.getByLabel(it['provider.preset']).selectOption({ label: 'Google Gemini' })
    await form.getByLabel(it['provider.keyOptional']).fill(key!)
    await form.getByRole('button', { name: it['provider.add'] }).click()
    const card = win.getByRole('article', { name: 'Google Gemini' })
    await expect(card.getByText(it['provider.keySet'])).toBeVisible({ timeout: 30_000 })
    const row = win.getByRole('row').filter({ has: win.getByRole('rowheader', { name: model!, exact: true }) })
    await row.getByRole('checkbox', { name: `${it['models.enabled']}: ${model}` }).click()
    await expect(row.getByText(it['models.ok'], { exact: true })).toBeVisible({ timeout: 60_000 })
    log('app: listed and checked', model)
    await win.getByRole('button', { name: it['settings.back'] }).click()

    // 3. Chat, streamed: the first text shows before the answer is saved.
    await win.getByRole('radio', { name: it['mode.chat'], exact: true }).check()
    const chat = await ask(win, 'Spiega in tre frasi che cos’è la fotosintesi.')
    log(`chat: first text ${chat.firstText} ms, saved ${chat.total} ms, alert ${chat.alert}`)
    expect(chat.alert).toBeNull()
    expect(chat.firstText).toBeLessThan(chat.total)

    // 4. Deep research on the real web.
    await win.getByRole('radio', { name: it['mode.deep'], exact: true }).check()
    const deep = await ask(win, 'Quali sono le cause principali del declino delle api selvatiche in Europa?')
    const sources = await win.locator('.message.assistant').last().locator('details.sources summary').textContent().catch(() => null)
    log(`deep: ${deep.total} ms, ${sources}, alert ${deep.alert}`)
    expect(deep.alert).toBeNull()

    // 5. Conoscenza Ultra, one iteration.
    await win.getByRole('radio', { name: it['mode.ultra'], exact: true }).check()
    await win.getByRole('textbox', { name: it['composer.label'] }).fill('Come funziona la crittografia a chiave pubblica?')
    await win.getByRole('button', { name: it['composer.send'] }).click()
    const confirm = win.getByRole('form', { name: it['ultra.confirm'] })
    await confirm.getByLabel(it['ultra.limit.iterations']).fill('1')
    await confirm.getByRole('button', { name: it['ultra.start'] }).click()
    await expect(win.getByRole('region', { name: it['ultra.panel'] })).toHaveCount(0, { timeout: 30 * 60_000 })
    await expect(win.getByRole('alert')).toHaveCount(0)
  } finally {
    await app.close()
  }
  const db = new DatabaseSync(join(dir, 'learnaing.db'), { readOnly: true })
  const run = db.prepare('SELECT status, used FROM ultra_runs ORDER BY id DESC LIMIT 1').get() as { status: string; used: string }
  const answer = db.prepare("SELECT length(content) AS n, model FROM messages WHERE role = 'assistant' ORDER BY id DESC LIMIT 1").get()
  db.close()
  log('ultra:', run.status, run.used, 'report', JSON.stringify(answer), '— compare tokens with the usage page of Google AI Studio')
  expect(run.status).toBe('done')
  rmSync(dir, { recursive: true, force: true })
})
