// Manual live check, never in CI: a real local model (Ollama) found by "Find local servers", then Chat and Ricerca with
// the built-in SearXNG on the real web. Needs `ollama serve` with a pulled model and `npm run searxng && npm run build`.
//   OLLAMA_LIVE=qwen2.5:0.5b npx playwright test ollama-live
import { _electron as electron, expect, test, type Page } from '@playwright/test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import it from '../src/shared/locales/it.json'

const model = process.env.OLLAMA_LIVE
const root = join(__dirname, '../vendor/searxng')
test.skip(!model || !existsSync(join(root, 'python', 'python.exe')), 'OLLAMA_LIVE not set or vendor/searxng not built')
test.setTimeout(15 * 60_000)

async function ask(win: Page, mode: string, question: string) {
  const saved = win.locator('article.message.assistant:not([aria-busy="true"])')
  const before = await saved.count()
  await win.getByRole('radio', { name: it[`mode.${mode}` as 'mode.normal'], exact: true }).check()
  await win.getByRole('textbox', { name: it['composer.label'] }).fill(question)
  await win.getByRole('button', { name: it['composer.send'] }).click()
  await expect(saved.nth(before).or(win.getByRole('alert'))).toBeVisible({ timeout: 10 * 60_000 })
  const alert = (await win.getByRole('alert').count()) ? await win.getByRole('alert').textContent() : null
  return { alert, reply: alert ? null : saved.nth(before) }
}

test('live: local Ollama model found and used for Chat and Ricerca on the real web', async () => {
  const app = await electron.launch({
    args: ['.', '--lang=it-IT'],
    env: { ...process.env, LEARNAING_DATA_DIR: test.info().outputPath('dati'), LEARNAING_SEARXNG_DIR: root }
  })
  const win = await app.firstWindow()
  const errors: string[] = []
  win.on('pageerror', (e) => errors.push(e.message))

  await win.getByRole('button', { name: it['settings.open'], exact: true }).click()
  await win.getByRole('button', { name: it['provider.discover'] }).click()
  const enable = win.getByRole('checkbox', { name: `${it['models.enabled']}: ${model}` })
  await enable.click()
  await expect(enable).toBeChecked({ timeout: 120_000 })
  await win.getByRole('button', { name: it['settings.back'] }).click()

  const chat = await ask(win, 'chat', 'Spiegami in breve che cos’è la fotosintesi.')
  console.log('CHAT alert:', chat.alert, '\nCHAT:', (await chat.reply?.locator('.prose').textContent())?.slice(0, 800))
  expect(chat.alert).toBeNull()

  const research = await ask(win, 'normal', 'Qual è la capitale della Mongolia?')
  console.log('RICERCA alert:', research.alert)
  if (research.reply) {
    console.log('RICERCA:', (await research.reply.locator('.prose').textContent())?.slice(0, 800))
    console.log('FONTI:', await research.reply.locator('details.sources a').evaluateAll((a) => a.map((x) => (x as HTMLAnchorElement).href)))
  }
  expect(research.alert).toBeNull()
  await expect(research.reply!.locator('details.sources')).toBeVisible()
  expect(errors).toEqual([])
  await app.close()
})
