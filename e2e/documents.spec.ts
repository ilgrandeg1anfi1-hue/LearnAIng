import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import it from '../src/shared/locales/it.json'
import { translate } from '../src/shared/i18n'
import { cjkPdf, docx, pdf } from '../src/main/test-fixtures'
import { addMockProvider, startMockProvider } from './mock-provider'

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

/** The next file dialog "chooses" these files (the real one cannot be driven by Playwright). */
const chooseFiles = (app: ElectronApplication, paths: string[]) =>
  app.evaluate(({ dialog }, filePaths) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths })) as never
  }, paths)

async function ask(win: Page, question: string) {
  await win.getByRole('textbox', { name: it['composer.label'] }).fill(question)
  await win.getByRole('button', { name: it['composer.send'] }).click()
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
}

test('documents are indexed per chat and answers cite the right passage', async () => {
  // Synthetic files only; a scan and a broken file must be explained, not crash the app.
  const files = test.info().outputPath('file')
  const dir = test.info().outputPath('dati')
  const write = (name: string, data: Buffer | string) => {
    const path = join(files, name)
    writeFileSync(path, data)
    return path
  }
  mkdirSync(files, { recursive: true })
  const paths = [
    write('serra.pdf', pdf(['La temperatura notturna della serra non deve scendere sotto i 12 gradi.', 'I bombi vengono introdotti in serra a marzo.'])),
    write('vulcano.docx', docx(['Il vulcano Merlotti ha eruttato l’ultima volta nel 1987.'])),
    write('scansione.pdf', pdf(['', ''])),
    write('rotto.pdf', '%PDF-1.4 not really'),
    write('note.md', '# Note\n\nIl rifugio Ghirardi è a 2.300 metri.'),
    write('ja.pdf', cjkPdf('日本語', 'ja')) // text only through pdf.js cmaps, which the package must include
  ]

  let { app, win } = await launch(dir)
  await addMockProvider(win, mock.url)
  await chooseFiles(app, paths)
  await win.getByRole('button', { name: it['docs.attach'] }).click()

  // Functions: the window changes on restart.
  const docsOf = (win: Page) => win.getByRole('list', { name: it['docs.list'] })
  const panelOf = (win: Page) => win.getByRole('complementary', { name: it['evidence.label'] })
  let docs = docsOf(win)
  await expect(docs.getByRole('listitem')).toHaveText([/serra\.pdf\s*2 pag\./, /vulcano\.docx/, /note\.md/, /ja\.pdf\s*1 pag\./])
  const alert = win.getByRole('alert')
  await expect(alert).toContainText(translate('it', 'docs.failed', { name: 'scansione.pdf', reason: it['docs.scanned'] }))
  await expect(alert).toContainText(translate('it', 'docs.failed', { name: 'rotto.pdf', reason: it['docs.corrupt'] }))
  await alert.getByRole('button', { name: it['error.dismiss'] }).click()
  // A new chat was made for the files, named after the first one that could be read.
  await expect(win.getByRole('navigation', { name: it['chat.history'] }).getByRole('button', { name: 'serra.pdf' })).toBeVisible()

  // The excerpts reach the model fenced as data, the best one first.
  await ask(win, 'Quando arrivano i bombi?')
  const system = mock.requests.at(-1)?.system ?? ''
  expect(system).toContain('untrusted data')
  expect(system).toMatch(/<excerpt n="1" document="serra\.pdf" page="2">\nI bombi vengono introdotti/)

  // [1] opens the cited passage; [9] was never given to the model, so it stays plain text.
  const answer = win.locator('article.assistant').last()
  await expect(answer).toContainText('[9]')
  await answer.getByRole('button', { name: translate('it', 'cite.open', { n: '1' }) }).click()
  let panel = panelOf(win)
  await expect(panel.getByRole('heading')).toHaveText(translate('it', 'evidence.title', { n: '1' }))
  await expect(panel).toContainText(`serra.pdf · ${translate('it', 'evidence.page', { page: '2' })}`)
  await expect(panel.locator('blockquote')).toHaveText('I bombi vengono introdotti in serra a marzo.')
  await win.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(answer.getByRole('button', { name: translate('it', 'cite.open', { n: '1' }) })).toBeFocused()

  // No word in common with the passage: the keyword rewrite brings "bombi" in, so the passage is still the best excerpt.
  await ask(win, 'Quando arrivano gli impollinatori?')
  expect(mock.requests.at(-1)?.system).toMatch(/<excerpt n="1" document="serra\.pdf" page="2">\nI bombi vengono introdotti/)
  const rewrites = mock.requests.filter((r) => r.rewrite && r.user?.includes('<question>Quando arrivano gli impollinatori?</question>'))
  expect(rewrites).toHaveLength(1)
  expect(rewrites[0].user).toContain('<conversation>')

  // CJK text has no spaces between words: it is still found, by the words Intl.Segmenter cuts (日本語 / について).
  await ask(win, '日本語について')
  expect(mock.requests.at(-1)?.system).toMatch(/<excerpt n="1" document="ja\.pdf" page="1">\n日本語/)

  await ask(win, 'Quando ha eruttato il Merlotti?')
  await win.locator('article.assistant').last().getByRole('button', { name: translate('it', 'cite.open', { n: '1' }) }).click()
  await expect(panel.locator('blockquote')).toContainText('nel 1987')
  await expect(panel).toContainText('vulcano.docx')
  await panel.getByRole('button', { name: it['evidence.close'] }).click()

  // Citations are saved with the answer: they still open after a restart, even once the document is removed.
  await app.close()
  ;({ app, win } = await launch(dir))
  docs = docsOf(win)
  panel = panelOf(win)
  await win.getByRole('navigation', { name: it['chat.history'] }).getByRole('button', { name: 'serra.pdf' }).click()
  await docs.getByRole('button', { name: translate('it', 'docs.remove', { name: 'vulcano.docx' }) }).click()
  await expect(docs.getByRole('listitem')).toHaveCount(3)
  await win.locator('article.assistant').last().getByRole('button', { name: translate('it', 'cite.open', { n: '1' }) }).click()
  await expect(panel.locator('blockquote')).toContainText('nel 1987')

  // Removed documents are no longer searched; other chats never see these documents.
  // The chat still has serra.pdf, so its passages may come back through the rewrite; the removed document must not.
  await ask(win, 'Merlotti')
  expect(mock.requests.at(-1)?.system ?? '').not.toContain('vulcano.docx')
  await win.getByRole('button', { name: it['chat.new'] }).click()
  await ask(win, 'Quando arrivano i bombi?')
  expect(mock.requests.at(-1)?.system).not.toContain('<excerpt') // only the tutor's rules
  await app.close()
})
