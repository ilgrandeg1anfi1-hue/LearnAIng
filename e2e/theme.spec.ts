import { _electron as electron, expect, test } from '@playwright/test'
import it from '../src/shared/locales/it.json'
import { lowContrast } from './contrast'
import { addMockProvider, startMockProvider } from './mock-provider'
import { translate } from '../src/shared/i18n'

let mock: Awaited<ReturnType<typeof startMockProvider>>
test.beforeAll(async () => (mock = await startMockProvider()))
test.afterAll(() => mock.close())

// Everything the renderer draws in an answer: the mock echoes it back.
const RICH = [
  '## Titolo',
  String.raw`Testo con \`codice\`, **grassetto**, [link](https://example.com), formula $E = h\nu$ e $\ce{H2O}$.`,
  '> Citazione',
  '| Grandezza | Simbolo |\n|---|---|\n| Energia | $E$ |',
  '```python\nprint(1)\n```',
  '- uno\n- due',
  '<details open><summary>Analisi</summary>\n\nContenuto\n\n</details>',
  '```chart\n{"type":"line","title":"Crescita","x":"anno","y":"valore","series":[{"label":"A","points":[[2000,1],[2010,3]]},{"label":"B","points":[[2000,2],[2010,1]]}]}\n```',
  '```exercise\nQuanto fa $1+1$?\n- [ ] 1\n- [x] 2\n? Conta.\n> $1+1=2$\n```',
  'TRUNCATE'
].join('\n\n')

for (const theme of ['light', 'dark'] as const) {
  test(`every text is readable in the ${theme} theme: chat, answers, notes, errors, settings`, async () => {
    const app = await electron.launch({ args: ['.', '--lang=it-IT'], env: { ...process.env, LEARNAING_DATA_DIR: test.info().outputPath('data') } })
    const win = await app.firstWindow()
    // Playwright emulates a light colour scheme by default; the app's own theme setting must decide.
    await win.emulateMedia({ colorScheme: null })
    await win.getByLabel(it['settings.theme']).selectOption(theme)
    await expect.poll(() => app.evaluate(({ nativeTheme }) => nativeTheme.shouldUseDarkColors)).toBe(theme === 'dark')
    expect(await lowContrast(win)).toEqual([])

    await addMockProvider(win, mock.url)
    await win.getByRole('button', { name: it['settings.open'], exact: true }).click()
    expect(await lowContrast(win)).toEqual([])
    await win.getByRole('button', { name: it['settings.back'] }).click()

    const box = win.getByRole('textbox', { name: it['composer.label'] })
    await box.fill(RICH.replace('TRUNCATE', 'domanda'))
    await box.press('Enter')
    await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
    // A chart with a legend and its data, an exercise answered wrong (marks, verdict, solution).
    await win.locator('.message.assistant .chart-data summary').click()
    await win.locator('.message.assistant .exercise').getByRole('radio').first().check()
    await win.locator('.message.assistant .exercise').getByRole('button', { name: it['exercise.check'] }).click()
    await box.fill('TRUNCATE')
    await box.press('Enter')
    // The link in the rich answer made it ask for the web (no engine here): that answer has a warning too.
    await expect(win.locator('.reply-notes .warning').filter({ hasText: it['reply.truncated'] })).toBeVisible()
    await box.fill('FAIL')
    await box.press('Enter')
    await expect(win.getByRole('alert')).toBeVisible()
    expect(await lowContrast(win)).toEqual([])
    await win.getByRole('alert').getByRole('button').click()

    // Study courses: the form, the course page with every topic state and a gap, a topic's chat with its bar.
    await win.getByRole('button', { name: it['course.new'] }).click()
    expect(await lowContrast(win)).toEqual([])
    await win.getByLabel(it['course.titleLabel']).fill('Chimica')
    await win.getByRole('button', { name: it['course.create'] }).click()
    await win.getByRole('button', { name: translate('it', 'course.resume', { title: 'Atomi' }) }).click()
    await win.getByRole('button', { name: it['course.start'] }).click()
    await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
    await win.getByRole('button', { name: it['course.assess'] }).click()
    await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
    expect(await lowContrast(win)).toEqual([])
    await win.locator('.topic-bar .back').click()
    await expect(win.locator('.topic.review .gaps')).toBeVisible()
    expect(await lowContrast(win)).toEqual([])
    await win.getByRole('button', { name: translate('it', 'course.resume', { title: 'Atomi' }) }).click()
    await win.locator('.topic-bar select').selectOption('understood')
    await win.locator('.topic-bar .back').click()
    await win.getByRole('button', { name: translate('it', 'course.resume', { title: 'Legami' }) }).click()
    await win.getByRole('button', { name: it['course.start'] }).click()
    await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
    await win.locator('.topic-bar .back').click()
    await expect(win.locator('.status.understood')).toBeVisible()
    await expect(win.locator('.status.studying')).toBeVisible()
    await expect(win.locator('.status.new')).toBeVisible()
    expect(await lowContrast(win)).toEqual([])
    await app.close()
  })
}
