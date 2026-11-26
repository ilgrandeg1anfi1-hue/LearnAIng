import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import it from '../src/shared/locales/it.json'
import { translate } from '../src/shared/i18n'
import { addMockProvider, modelRow, startMockProvider } from './mock-provider'

const pageErrors: Error[] = []
test.afterEach(() => expect(pageErrors.splice(0)).toEqual([]))

let mock: Awaited<ReturnType<typeof startMockProvider>>
test.beforeAll(async () => (mock = await startMockProvider()))
test.afterAll(() => mock.close())

async function launch(dataDir: string) {
  const app = await electron.launch({ args: ['.', '--lang=it-IT'], env: { ...process.env, LEARNAING_DATA_DIR: dataDir } })
  const win = await app.firstWindow()
  win.on('pageerror', (e) => pageErrors.push(e))
  return { app, win }
}

/** The next system file dialog "chooses" this path (the real one cannot be driven by Playwright). */
const choose = (app: ElectronApplication, path: string) =>
  app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = (async () => ({ canceled: false, filePath: path })) as never
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as never
  }, path)

const history = (win: Page) => win.getByRole('navigation', { name: it['chat.history'] })
const openSettings = (win: Page) => win.getByRole('button', { name: it['settings.open'], exact: true }).click()
const dataSection = (win: Page) => win.getByRole('region', { name: it['data.title'] })
const QUESTION = 'Che cos’è la fotosintesi?'

async function ask(win: Page, question: string) {
  await win.getByRole('textbox', { name: it['composer.label'] }).fill(question)
  await win.getByRole('button', { name: it['composer.send'] }).click()
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
}

test('export, then import into an empty profile: the same data, no API key', async () => {
  const [dirA, dirB] = [test.info().outputPath('a'), test.info().outputPath('b')]
  const file = test.info().outputPath('dati.learnaing')

  // Profile A: a provider with a key, a chat, a model chosen for one phase.
  let { app, win } = await launch(dirA)
  await addMockProvider(win, mock.url, 'sk-e2e-0123456789abcdef')
  await ask(win, QUESTION)
  await expect(win.getByRole('article')).toHaveCount(2)
  await openSettings(win)
  await win.getByRole('region', { name: it['route.title'] }).getByLabel(it['route.extract']).selectOption({ label: 'mock-model' })
  await choose(app, file)
  await dataSection(win).getByRole('button', { name: it['data.export'] }).click()
  await expect(dataSection(win).getByRole('status')).toHaveText(translate('it', 'data.exported', { name: 'dati.learnaing' }))
  await app.close()

  const exported = new DatabaseSync(file, { readOnly: true })
  expect(exported.prepare('SELECT (SELECT count(*) FROM provider_keys) + (SELECT count(*) FROM search_key) AS n').get()).toEqual({ n: 0 })
  exported.close()

  // Profile B, empty: import, then the chat is listed and opens with its messages.
  ;({ app, win } = await launch(dirB))
  await expect(history(win).getByText(it['chat.none'])).toBeVisible()
  await openSettings(win)
  await choose(app, file)
  await dataSection(win).getByRole('button', { name: it['data.import'] }).click()
  await expect(dataSection(win).getByRole('status')).toHaveText(translate('it', 'data.imported', { chats: '1', courses: '0' }))
  // An imported model comes in disabled (Automatic must not start using it on its own); the phase choice waits for it.
  const routeExtract = win.getByRole('region', { name: it['route.title'] }).getByLabel(it['route.extract'])
  await expect(routeExtract).toHaveValue('')
  const enable = win.getByRole('article', { name: 'Mock' }).getByRole('checkbox', { name: `${it['models.enabled']}: mock-model` })
  await expect(enable).not.toBeChecked()
  await enable.click()
  await expect(enable).toBeChecked()
  await expect(routeExtract).toHaveValue('1')
  await win.getByRole('button', { name: it['settings.back'] }).click()
  await history(win).getByRole('button', { name: QUESTION }).click()
  await expect(win.getByRole('article')).toHaveCount(2)
  // A second import of the same file adds nothing.
  await openSettings(win)
  await dataSection(win).getByRole('button', { name: it['data.import'] }).click()
  await expect(dataSection(win).getByRole('status')).toHaveText(translate('it', 'data.imported', { chats: '0', courses: '0' }))
  await app.close()

  const [a, b] = [dirA, dirB].map((dir) => new DatabaseSync(join(dir, 'learnaing.db'), { readOnly: true }))
  // Every table but the keys (the unit tests check that this list covers the schema: MERGED + NOT_MERGED in backup.ts).
  const tables = ['chats', 'messages', 'documents', 'chunks', 'citations', 'sources', 'exercise_answers', 'lesson_progress', 'ultra_runs', 'courses', 'units', 'notes', 'providers', 'models', 'search_engine', 'settings']
  for (const table of tables) {
    // A model's last check is not imported: B checked it again when it was enabled, at another time.
    const all = (db: DatabaseSync) =>
      db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all().map((r) => (table === 'models' ? { ...r, checked_at: null } : r))
    expect(all(b), table).toEqual(all(a))
  }
  expect(a.prepare('SELECT count(*) AS n FROM provider_keys').get()).toEqual({ n: 1 })
  expect(b.prepare('SELECT count(*) AS n FROM provider_keys').get()).toEqual({ n: 0 })
  a.close()
  b.close()
})

test('a model chosen for the chat phase answers every chat without its own model', async () => {
  const { app, win } = await launch(test.info().outputPath('dati'))
  await addMockProvider(win, mock.url)
  await openSettings(win)
  const big = win.getByRole('article', { name: 'Mock' }).getByRole('checkbox', { name: `${it['models.enabled']}: mock-big` })
  await big.click()
  await expect(big).toBeChecked()
  await expect(modelRow(win, 'mock-big').getByText(it['models.ok'], { exact: true })).toBeVisible()
  await win.getByRole('region', { name: it['route.title'] }).getByLabel(it['route.chat']).selectOption({ label: 'mock-big' })
  await win.getByRole('button', { name: it['settings.back'] }).click()
  const asked = mock.requests.length
  await ask(win, 'Ciao, come stai?')
  expect(mock.requests.slice(asked).filter((r) => !r.rewrite && r.model).map((r) => r.model)).toEqual(['mock-big'])
  await app.close()
})
