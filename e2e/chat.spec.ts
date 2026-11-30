import { _electron as electron, expect, test, type Page } from '@playwright/test'
import it from '../src/shared/locales/it.json'
import en from '../src/shared/locales/en.json'
import { addMockProvider, startMockProvider } from './mock-provider'

// Any uncaught renderer error fails the test (React unmounts the whole UI on one).
const pageErrors: Error[] = []
test.afterEach(() => expect(pageErrors.splice(0)).toEqual([]))

let mock: Awaited<ReturnType<typeof startMockProvider>>
test.beforeAll(async () => (mock = await startMockProvider()))
test.afterAll(() => mock.close())

// Data dir inside the test's output folder (Playwright clears it on every run).
// --lang fixes the default UI language whatever the OS locale.
async function launch(dataDir: string) {
  const app = await electron.launch({ args: ['.', '--lang=it-IT'], env: { ...process.env, LEARNAING_DATA_DIR: dataDir } })
  const win = await app.firstWindow()
  win.on('pageerror', (e) => pageErrors.push(e))
  return { app, win }
}

const history = (win: Page) => win.getByRole('navigation', { name: it['chat.history'] })

test('a chat survives a restart and can be continued, renamed and deleted', async () => {
  // Spaces, accents and CJK: user profile and portable folders often have them.
  const dir = test.info().outputPath('dati àèì 日本')
  let { app, win } = await launch(dir)

  await expect(history(win).getByText(it['chat.none'])).toBeVisible()
  await addMockProvider(win, mock.url)
  const box = win.getByRole('textbox', { name: it['composer.label'] })
  await box.fill('Che cos’è la fotosintesi?\nSeconda riga')
  await box.press('Enter')

  const thread = win.getByRole('region', { name: it['chat.messages'] })
  await expect(thread.getByRole('article')).toHaveCount(2)
  await expect(thread.locator('.prose strong')).toHaveText('echo')
  await expect(box).toHaveValue('')
  // Generated content can be reported (Store policy 11.16): a new issue with version and model, never the chat's text.
  const report = new URL((await thread.getByRole('link', { name: it['report.content'] }).getAttribute('href'))!)
  expect(report.origin + report.pathname).toBe('https://github.com/ilgrandeg1anfi1-hue/LearnAIng/issues/new')
  expect(report.searchParams.get('body')).toContain('mock-model')
  expect(report.search).not.toContain('fotosintesi')
  // Title = first line of the first message.
  await expect(history(win).getByRole('button', { name: 'Che cos’è la fotosintesi?' })).toBeVisible()
  await app.close()

  ;({ app, win } = await launch(dir))
  const chat = history(win).getByRole('button', { name: 'Che cos’è la fotosintesi?' })
  await expect(chat).toBeVisible()
  await chat.click()
  await expect(win.getByRole('article')).toHaveCount(2)
  await expect(win.getByText('Seconda riga').first()).toBeVisible()

  // Continue the same chat.
  await win.getByRole('textbox', { name: it['composer.label'] }).fill('E la respirazione?')
  await win.getByRole('button', { name: it['composer.send'] }).click()
  await expect(win.getByRole('article')).toHaveCount(4)
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0) // saved, not just streaming
  // Continuing does not create a second chat.
  await expect(history(win).getByRole('listitem')).toHaveCount(1)

  // Rename.
  await history(win).getByRole('button', { name: it['chat.rename'] }).click()
  const title = history(win).getByRole('textbox', { name: it['chat.titleLabel'] })
  await title.fill('Biologia')
  await title.press('Enter')
  await expect(history(win).getByRole('button', { name: 'Biologia' })).toBeVisible()

  // Language and theme persist as settings.
  await win.getByLabel(it['settings.language']).selectOption('en')
  await expect(win.getByRole('button', { name: en['chat.new'] })).toBeVisible()
  await win.getByLabel(en['settings.theme']).selectOption('dark')
  // Checked in main: Playwright emulates a light prefers-color-scheme in the page.
  const themeSource = () => app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)
  await expect.poll(themeSource).toBe('dark')
  await app.close()

  ;({ app, win } = await launch(dir))
  await expect(win.getByRole('button', { name: en['chat.new'] })).toBeVisible()
  await expect(win.locator('html')).toHaveAttribute('lang', 'en')
  expect(await themeSource()).toBe('dark')
  await expect(win.getByRole('navigation', { name: en['chat.history'] }).getByText('Biologia')).toBeVisible()

  // Delete asks for confirmation inline: Cancel (focused) and Esc keep the chat.
  const nav = win.getByRole('navigation', { name: en['chat.history'] })
  await nav.getByRole('button', { name: en['chat.delete'] }).click()
  const confirm = nav.getByRole('group', { name: `${en['chat.deleteAsk']} Biologia` })
  await expect(confirm.getByRole('button', { name: en['common.cancel'] })).toBeFocused()
  await confirm.getByRole('button', { name: en['common.cancel'] }).click()
  await expect(nav.getByText('Biologia')).toBeVisible()
  await nav.getByRole('button', { name: en['chat.delete'] }).click()
  await win.keyboard.press('Escape')
  await expect(confirm).toBeHidden()
  await nav.getByRole('button', { name: en['chat.delete'] }).click()
  await confirm.getByRole('button', { name: en['chat.deleteYes'] }).click()
  await expect(win.getByText(en['chat.none'])).toBeVisible()
  // Text fields still take focus and typing afterwards (a native confirm() broke this).
  await win.getByRole('textbox', { name: en['composer.label'] }).click()
  await win.keyboard.type('ok')
  await expect(win.getByRole('textbox', { name: en['composer.label'] })).toHaveValue('ok')
  await app.close()

  ;({ app, win } = await launch(dir))
  await expect(win.getByText(en['chat.none'])).toBeVisible()
  await app.close()
})

test('model output is rendered as sanitized markdown', async () => {
  const { app, win } = await launch(test.info().outputPath('data'))
  await addMockProvider(win, mock.url)
  const box = win.getByRole('textbox', { name: it['composer.label'] })
  await box.fill('**forte** [link](https://example.com) <img src=x onerror="window.__xss=1"> <script>window.__xss=1</script>')
  await box.press('Enter')

  const prose = win.locator('.prose').last()
  await expect(prose.locator('strong').last()).toHaveText('forte')
  await expect(prose.locator('a')).toHaveAttribute('target', '_blank')
  await expect(prose.locator('a')).toHaveAttribute('rel', 'noopener noreferrer')
  expect(await prose.locator('script, [onerror]').count()).toBe(0)
  expect(await win.evaluate(() => (window as unknown as Record<string, unknown>).__xss)).toBeUndefined()
  await app.close()
})

test("the model cannot forge the app's own data attributes", async () => {
  const { app, win } = await launch(test.info().outputPath('data'))
  await addMockProvider(win, mock.url)
  // The mock echoes the message: the reply carries a fake citation button aimed at another message's evidence.
  // Styles too: a page that covers the app's controls (UI redress) if the CSP ever allowed inline styles (audit B-7).
  await win
    .getByRole('textbox', { name: it['composer.label'] })
    .fill('<p data-message="1" data-cite="1" data-source="Falso" title="t" style="position:fixed">finto</p><style>body{display:none}</style>')
  await win.getByRole('button', { name: it['composer.send'] }).click()
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
  const forged = win.locator('.prose').last().getByText('finto')
  await expect(forged).toHaveAttribute('title', 't') // sanitized, not dropped: only the app's attributes go
  for (const name of ['data-message', 'data-cite', 'data-source', 'style']) await expect(forged).not.toHaveAttribute(name, /.*/)
  await expect(win.locator('.prose [data-message], .prose [data-cite], .prose [data-source], .prose style, .prose [style]')).toHaveCount(0)
  await app.close()
})

test('no application menu; chat replies follow the tutor rules and study actions keep the context', async () => {
  const { app, win } = await launch(test.info().outputPath('data'))
  // The shipped UI: no File/Edit/View/Window bar (only the dev server keeps it).
  expect(await app.evaluate(({ Menu }) => Menu.getApplicationMenu())).toBeNull()
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMenuBarVisible())).toBe(false)

  await addMockProvider(win, mock.url)
  await win.getByRole('textbox', { name: it['composer.label'] }).fill('Che cos’è la mitosi?')
  await win.getByRole('button', { name: it['composer.send'] }).click()
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
  expect(mock.requests.at(-1)?.system).toContain('tutor of a study app')

  const study = win.getByRole('group', { name: it['study.label'] })
  await win.getByRole('textbox', { name: it['composer.label'] }).fill('bozza')
  await study.getByRole('button', { name: it['study.review'] }).click()
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
  await expect(win.locator('.message.user .bubble').last()).toHaveText(it['study.reviewPrompt'])
  await expect(win.getByRole('textbox', { name: it['composer.label'] })).toHaveValue('bozza') // the draft is left alone
  await expect(win.locator('.message.assistant')).toHaveCount(2)
  await expect(study).toBeVisible() // offered again under the new answer
  await app.close()
})

test('while the model is still reasoning, the reply shows it is working, not an empty bubble', async () => {
  const { app, win } = await launch(test.info().outputPath('data'))
  await addMockProvider(win, mock.url)
  await win.getByRole('radio', { name: it['mode.chat'], exact: true }).check()
  const box = win.getByRole('textbox', { name: it['composer.label'] })
  await box.fill('PONDER')
  await box.press('Enter')
  // Checked once the reasoning has arrived (not polled: the dots show anyway in the first moments, before any delta).
  await win.waitForTimeout(800)
  expect(await win.locator('.message.assistant[aria-busy="true"] .typing').isVisible()).toBe(true)
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
  const prose = win.locator('.message.assistant .prose').last()
  await expect(prose).toContainText('fatto')
  await expect(prose).not.toContainText('sto ancora pensando')
  await app.close()
})

test('formulas render as MathML, reasoning stays hidden, a cut-off answer is flagged and can be continued', async () => {
  const { app, win } = await launch(test.info().outputPath('data'))
  await addMockProvider(win, mock.url)
  const box = win.getByRole('textbox', { name: it['composer.label'] })
  // Chat by hand: in Automatica "prezzo" would ask for the web, and its warning is not what this test is about.
  await win.getByRole('radio', { name: it['mode.chat'], exact: true }).check()
  // The mock echoes the message: the reply carries the formulas and, first, a <think> block.
  await box.fill(String.raw`THINK energia $E = h\nu$, \(x^2\) e $\ce{H2O}$, prezzo $5 e $10` + '\n\n' + String.raw`$$\frac{1}{2}mv^2$$`)
  await box.press('Enter')
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
  const prose = win.locator('.message.assistant .prose').last()
  await expect(prose.locator('math')).toHaveCount(4)
  await expect(prose.locator('math[display="block"]')).toHaveCount(1)
  await expect(prose).toContainText('prezzo $5 e $10')
  for (const raw of [String.raw`\nu`, String.raw`\frac`, String.raw`\ce`, String.raw`\(`, 'ragionamento nascosto']) expect(await prose.innerText()).not.toContain(raw)
  await expect(win.locator('.reply-notes').last()).toHaveText(it['reply.model'].replace('{model}', 'mock-model'))

  await box.fill('TRUNCATE')
  await box.press('Enter')
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
  await expect(win.locator('.reply-notes .warning').last()).toHaveText(it['reply.truncated'])
  await win.getByRole('group', { name: it['study.label'] }).getByRole('button', { name: it['study.continue'] }).click()
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
  await expect(win.locator('.message.user .bubble').last()).toHaveText(it['study.continuePrompt'])
  await expect(win.getByRole('button', { name: it['study.continue'] })).toHaveCount(0) // the new answer is complete
  await app.close()
})
