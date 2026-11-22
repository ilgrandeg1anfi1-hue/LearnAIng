import { _electron as electron, expect, test, type Page } from '@playwright/test'
import it from '../src/shared/locales/it.json'
import { translate } from '../src/shared/i18n'
import { addMockProvider, startMockProvider } from './mock-provider'

// Core experience (ADR 016): mode Automatica, charts and exercises in answers, study actions that keep the context.
// The mock echoes the question back, so a question carrying ```chart / ```exercise blocks gets an answer with them.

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

async function send(win: Page, text: string) {
  const box = win.getByRole('textbox', { name: it['composer.label'] })
  await box.fill(text)
  await box.press('Enter')
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
}

/** The system prompt of the last chat request. */
const lastSystem = () => mock.requests.filter((r) => r.system !== undefined).at(-1)?.system ?? ''
const answer = (win: Page) => win.locator('.message.assistant').last()
const study = (win: Page) => win.getByRole('group', { name: it['study.label'] })

test('Automatica picks the shape of the answer by itself, and says when the web was needed but not set up', async () => {
  const { app, win } = await launch(test.info().outputPath('dati'))
  await addMockProvider(win, mock.url)
  await expect(win.getByRole('radio', { name: it['mode.auto'] })).toBeChecked()

  await send(win, 'Che cos’è la fotosintesi?')
  expect(lastSystem()).toContain('Explanation:')
  expect(lastSystem()).toContain('Science:')
  expect(lastSystem()).not.toContain('```chart') // not asked for, not central: no chart offered to the model
  await expect(answer(win).locator('.reply-notes')).toContainText(translate('it', 'task.summary', { what: 'spiegazione, scienze' }))

  // News: a web search was needed, but no engine is configured. Still answered, with a warning.
  await send(win, 'Quali sono le ultime notizie sulla fotosintesi artificiale?')
  await expect(answer(win).locator('.reply-notes .warning')).toHaveText(it['task.noEngine'])
  expect(lastSystem()).toContain('No web search was possible')
  expect(mock.requests.some((r) => r.research)).toBe(false)

  // Chat picked by hand: never the web, and no "set up automatically" note (the answer still gets its structure).
  await win.getByRole('radio', { name: it['mode.chat'], exact: true }).check()
  await send(win, 'Ultime notizie sugli enzimi')
  await expect(answer(win).locator('.reply-notes p')).toHaveText([translate('it', 'reply.model', { model: 'mock-model' })])
  await app.close()
})

const CHART = '```chart\n{"type":"function","title":"Parabola","x":"x","y":"y","domain":[-3,3],"functions":[{"expr":"a*x^2 - 1","label":"f(x)"}],"params":[{"name":"a","min":0,"max":2,"value":1}]}\n```'
const BROKEN = '```chart\n{"type":"pie","values":[1,2]}\n```'
const CHOICE = String.raw`Quanto vale $\frac{1}{2} + \frac{1}{4}$?
- [ ] $\frac{2}{6}$
- [x] $\frac{3}{4}$
- [ ] $1$
? Porta allo stesso denominatore.
> $\frac{2}{4} + \frac{1}{4} = \frac{3}{4}$`
const OPEN = 'Deriva $x^2$.\n> $2x$'
const RICH = ['Ecco il grafico.', CHART, BROKEN, '```exercise\n' + CHOICE + '\n```', '```exercise\n' + OPEN + '\n```'].join('\n\n')

test('charts and exercises are drawn by the app, answered, and kept after a restart', async () => {
  const dir = test.info().outputPath('dati')
  let { app, win } = await launch(dir)
  await addMockProvider(win, mock.url)
  await send(win, RICH)

  // The chart: SVG drawn by the app, with its slider and its data as a table.
  const chart = answer(win).locator('figure.chart')
  await expect(chart).toHaveCount(1)
  await expect(chart.getByRole('img', { name: 'Parabola' })).toBeVisible()
  const curve = chart.locator('.series .line')
  await expect(curve).toHaveCount(1)
  const before = await curve.getAttribute('d')
  const slider = chart.getByRole('slider')
  await slider.focus()
  await slider.press('End') // a = 2: a steeper parabola
  await expect(curve).not.toHaveAttribute('d', before!) // the axes stay put: the curve itself changes
  await expect(chart.locator('output')).toHaveText('2')
  await chart.getByText(it['chart.data']).click()
  await expect(chart.getByRole('table').getByRole('row')).toHaveCount(12) // header + 11 samples
  // A block that does not validate stays readable as code; the model's HTML is never used.
  await expect(answer(win).locator('pre code').filter({ hasText: '"type":"pie"' })).toBeVisible()

  // A multiple-choice exercise with formulas: hint on request, a wrong answer is marked and the solution shown.
  const [first, second] = [answer(win).locator('.exercise').first(), answer(win).locator('.exercise').nth(1)]
  await expect(first.getByRole('radio')).toHaveCount(3)
  await expect(first.locator('.choices math')).toHaveCount(3)
  await expect(first.locator('.exercise-solution')).toHaveCount(0) // hidden until asked for
  await expect(answer(win)).not.toContainText('Porta allo stesso denominatore.')
  await first.getByRole('button', { name: it['exercise.hint'] }).click()
  await expect(first).toContainText('Porta allo stesso denominatore.')
  await expect(first.getByRole('button', { name: it['exercise.check'] })).toBeDisabled()
  await first.getByRole('radio').first().check()
  await first.getByRole('button', { name: it['exercise.check'] }).click()
  await expect(first.getByRole('status')).toHaveText(it['exercise.wrong'])
  await expect(first.locator('.choices label.right')).toContainText('3') // the right option, marked
  await expect(first.locator('.exercise-solution math')).toBeVisible()
  // An open question: the solution on request.
  await second.getByRole('button', { name: it['exercise.showSolution'] }).click()
  await expect(second.locator('.exercise-solution')).toBeVisible()
  await chart.screenshot({ path: test.info().outputPath('chart.png') })

  // Reopened: the exercises are as they were left.
  await app.close()
  ;({ app, win } = await launch(dir))
  await win.getByRole('navigation', { name: it['chat.history'] }).getByRole('button', { name: 'Ecco il grafico.' }).click()
  const reopened = answer(win).locator('.exercise')
  await expect(reopened.first().getByRole('status')).toHaveText(it['exercise.wrong'])
  await expect(reopened.first().getByRole('radio').first()).toBeChecked()
  await expect(reopened.first().getByRole('radio').first()).toBeDisabled()
  await expect(reopened.nth(1).locator('.exercise-solution')).toBeVisible()
  await expect(answer(win).getByRole('button', { name: it['exercise.check'] })).toHaveCount(0)
  await app.close()
})

test('study actions continue on the last answer: a chart only where it helps, the subject carried over', async () => {
  const { app, win } = await launch(test.info().outputPath('dati'))
  await addMockProvider(win, mock.url)

  await send(win, 'Ciao, come stai?')
  await expect(study(win).getByRole('button', { name: it['study.next'] })).toBeVisible()
  await expect(study(win).getByRole('button', { name: it['study.chart'] })).toHaveCount(0) // nothing to draw

  await send(win, 'Calcola la derivata di f(x) = x^3 - 2x')
  expect(lastSystem()).toMatch(/Math:[\s\S]*Check:/)
  await study(win).getByRole('button', { name: it['study.chart'], exact: true }).click()
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
  await expect(win.locator('.message.user .bubble').last()).toHaveText(it['study.chartPrompt'])
  // The follow-up asks for a chart and stays on the math of the answer before.
  expect(lastSystem()).toContain('The user asked for a chart')
  expect(lastSystem()).toContain('Math:')

  await study(win).getByRole('button', { name: it['study.simplify'] }).click()
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
  expect(lastSystem()).toContain('more simply')
  await study(win).getByRole('button', { name: it['study.exercises'], exact: true }).click()
  await expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
  expect(lastSystem()).toContain('```exercise')
  await app.close()
})
