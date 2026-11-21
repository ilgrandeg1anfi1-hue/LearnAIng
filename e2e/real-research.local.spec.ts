// Manual live check, never in CI: REAL_DATA=<copy of a data dir> REAL_MODE=chat|normal|deep REAL_Q="..." npx playwright test real-research
import { _electron as electron, expect, test } from '@playwright/test'
import it from '../src/shared/locales/it.json'

const dir = process.env.REAL_DATA
test.skip(!dir, 'REAL_DATA not set')
test.setTimeout(30 * 60_000)

test('live research', async () => {
  const app = await electron.launch({ args: ['.', '--lang=it-IT'], env: { ...process.env, LEARNAING_DATA_DIR: dir! } })
  app.process().stderr?.on('data', (d) => process.stdout.write(`[main] ${d}`))
  const win = await app.firstWindow()
  win.on('pageerror', (e) => console.log('[pageerror]', e.message))
  win.on('console', (m) => m.type() === 'error' && console.log('[console]', m.text()))
  await win.getByRole('button', { name: it['chat.new'] ?? 'Nuova chat' }).first().click().catch(() => {})
  const mode = process.env.REAL_MODE ?? 'normal'
  console.log('MODEL:', await win.getByRole('combobox', { name: it['chat.model'] }).evaluate((s) => (s as HTMLSelectElement).selectedOptions[0]?.text))
  await win.getByRole('radio', { name: it[`mode.${mode}` as 'mode.normal'], exact: true }).check()
  for (const q of (process.env.REAL_Q ?? 'Qual è la capitale della Mongolia e quanti abitanti ha?').split('||')) {
    const saved = win.locator('.message.assistant:not([aria-busy])')
    const before = await saved.count()
    const alerts = win.getByRole('alert')
    const t0 = Date.now()
    const at = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`
    await win.getByRole('textbox', { name: it['composer.label'] }).fill(q)
    await win.getByRole('button', { name: it['composer.send'] }).click()
    let last = ''
    // Until the reply is saved or an error shows (never waits on a missing element).
    while ((await saved.count()) <= before && !(await alerts.count())) {
      const writing = (await win.locator('[aria-busy="true"] .prose').count()) > 0
      const s = writing ? '(first text)' : ((await win.locator('.progress').textContent({ timeout: 200 }).catch(() => '')) ?? '')
      if (s !== last) console.log(`[${at()}] ${(last = s)}`)
      await win.waitForTimeout(200)
    }
    const total = at()
    const alert = (await alerts.count()) ? await alerts.textContent() : null
    console.log('ALERT:', alert, 'time', total)
    if (alert) {
      await win.getByRole('button', { name: it['error.dismiss'] }).click()
      continue
    }
    const report = saved.last()
    console.log('REPORT:', (await report.textContent())?.slice(0, 3000))
    console.log('SOURCES:', await report.locator('details.sources a').evaluateAll((a) => a.map((x) => (x as HTMLAnchorElement).href)))
    console.log('CITES:', await report.locator('button[data-cite]').count(), 'time', total)
    await win.screenshot({ path: test.info().outputPath(`shot-${Date.now()}.png`) })
  }
  await expect(win.locator('body')).toBeVisible()
  await app.close()
})
