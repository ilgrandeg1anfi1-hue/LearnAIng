// Manual live check of the built-in SearXNG (ADR 021), never in CI: it searches the real web and reads real pages.
//   npm run searxng && npm run build && SEARXNG_LIVE=1 npx playwright test searxng
// The model is the mock (e2e/mock-provider.ts); search, page download and the three research modes are real.
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import it from '../src/shared/locales/it.json'
import { addMockProvider, startMockProvider } from './mock-provider'

const root = join(__dirname, '../vendor/searxng')
test.skip(!process.env.SEARXNG_LIVE || !existsSync(join(root, 'python', 'python.exe')), 'SEARXNG_LIVE not set or vendor/searxng not built')
test.setTimeout(15 * 60_000)

let mock: Awaited<ReturnType<typeof startMockProvider>>
test.beforeAll(async () => (mock = await startMockProvider()))
test.afterAll(() => mock.close())

/** The SearXNG python.exe started by this app (and only it: other Pythons on the PC are left alone). */
async function searxngPids(app: ElectronApplication): Promise<number[]> {
  // app.process() is a launcher on Windows: the main process is its child.
  const main = await app.evaluate(() => process.pid)
  const ps = `Get-CimInstance Win32_Process -Filter "Name='python.exe' AND ParentProcessId=${main}" | ForEach-Object { $_.ProcessId }`
  return execFileSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' }).split(/\s+/).filter(Boolean).map(Number)
}
const alive = (pid: number) => execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/NH'], { encoding: 'utf8' }).includes(String(pid))

async function ask(win: Page, mode: string, question: string) {
  await win.getByRole('radio', { name: it[`mode.${mode}` as 'mode.normal'], exact: true }).check()
  await win.getByRole('textbox', { name: it['composer.label'] }).fill(question)
  await win.getByRole('button', { name: it['composer.send'] }).click()
}

/** The last answer is saved with web sources, and no error was shown. */
async function answeredWithSources(win: Page) {
  const report = win.locator('article.message.assistant:not([aria-busy="true"])').last()
  await expect(report.locator('details.sources summary').or(win.getByRole('alert'))).toBeVisible({ timeout: 10 * 60_000 })
  await expect(win.getByRole('alert')).toHaveCount(0)
}

test('built-in SearXNG: Ricerca, Ricerca profonda and Conoscenza Ultra on the real web; restarted after a crash; gone on quit', async () => {
  const dir = test.info().outputPath('dati')
  const app = await electron.launch({ args: ['.', '--lang=it-IT'], env: { ...process.env, LEARNAING_DATA_DIR: dir, LEARNAING_SEARXNG_DIR: root } })
  const win = await app.firstWindow()
  await addMockProvider(win, mock.url)

  // No engine set up: the built-in one is in use, already started at launch.
  await win.getByRole('button', { name: it['settings.open'], exact: true }).click()
  await expect(win.getByRole('form', { name: it['search.title'] }).getByRole('status')).toHaveText(it['search.bundledCurrent'])
  await win.getByRole('button', { name: it['settings.back'] }).click()
  await expect.poll(async () => (await searxngPids(app)).length, { timeout: 60_000 }).toBe(1)

  await ask(win, 'normal', 'Perché le api sono importanti per l’agricoltura?')
  await answeredWithSources(win)

  // Killed behind the app's back: the next research starts a new one and still works.
  const [first] = await searxngPids(app)
  execFileSync('taskkill', ['/F', '/PID', String(first)])
  await ask(win, 'deep', 'Come volano i bombi a basse temperature?')
  await answeredWithSources(win)
  const [second] = await searxngPids(app)
  expect(second).toBeGreaterThan(0)
  expect(second).not.toBe(first)

  await ask(win, 'ultra', 'Perché le api sono importanti?')
  const confirm = win.getByRole('form', { name: it['ultra.confirm'] })
  await confirm.getByLabel(it['ultra.limit.iterations']).fill('2')
  await confirm.getByRole('button', { name: it['ultra.start'] }).click()
  await answeredWithSources(win)

  await app.close()
  await expect.poll(() => alive(second), { timeout: 15_000 }).toBe(false)

  // Every source is a real web page found by the search, never a local address.
  const db = new DatabaseSync(join(dir, 'learnaing.db'), { readOnly: true })
  const urls = (db.prepare('SELECT url FROM sources').all() as { url: string }[]).map((r) => r.url)
  db.close()
  expect(urls.length).toBeGreaterThan(0)
  for (const url of urls) expect(url).toMatch(/^https?:\/\/(?!127\.|localhost)/)
  console.log(`${urls.length} sources:\n${urls.join('\n')}`)
})
