import { _electron as electron, expect, test, type Page } from '@playwright/test'
import it from '../src/shared/locales/it.json'
import { translate } from '../src/shared/i18n'
import { addMockProvider, startMockProvider } from './mock-provider'

// Interactive lessons (ADR 019): generated from a JSON plan, quiz with feedback on the error, mini-apps in sandboxed
// frames that cannot get out, progress saved and restored, the next lesson adapted to the results.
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

const idle = (win: Page) => expect(win.locator('[aria-busy="true"]')).toHaveCount(0)
const frameOf = (win: Page, title: string) => win.frameLocator(`iframe[title="${translate('it', 'lesson.frame', { title })}"]`)
const levelOf = (system: string) => Number(/Level of this lesson: (\d)/.exec(system)![1])

test('an interactive lesson: plan, quiz feedback, sandboxed mini-apps, saved progress, adaptive next lesson', async () => {
  const dir = test.info().outputPath('data')
  let { app, win } = await launch(dir)
  await addMockProvider(win, mock.url)
  expect(win.url()).toBe('learnaing://app/index.html') // the UI comes from our scheme, not file:// (SEC-03)

  await win.getByRole('textbox', { name: it['composer.label'] }).fill('Fammi una lezione interattiva sulle frazioni')
  await win.getByRole('button', { name: it['composer.send'] }).click()
  let lesson = win.locator('.lesson')
  await expect(lesson.getByRole('heading', { name: 'Le frazioni' })).toBeVisible()
  await idle(win)

  // One plan, then one request per mini-app (as text, not JSON mode); the plan got the level.
  const asked = mock.requests.filter((r) => r.lesson)
  expect(asked).toHaveLength(3)
  const start = levelOf(asked[0].system!)
  await expect(lesson.locator('.lesson-meta')).toContainText(it[`lesson.level.${start}` as 'lesson.level.1'])
  await expect(lesson.locator('.lesson-step math').first()).toBeAttached() // the theory's LaTeX is rendered
  await expect(lesson.locator('.lesson-kind')).toHaveText([it['lesson.kind.explain'], it['lesson.kind.quiz'], it['lesson.kind.practice'], it['lesson.kind.simulation']])
  await expect(lesson.getByText(it['lesson.noScore'])).toBeVisible()

  // The quiz: a wrong pick is corrected, with why it is wrong.
  let quiz = lesson.locator('.lesson-step.quiz')
  await quiz.getByRole('radio', { name: '2/6' }).check()
  await quiz.getByRole('button', { name: it['exercise.check'] }).click()
  await expect(quiz.getByText(it['exercise.wrong'])).toBeVisible()
  await expect(quiz.getByText('Hai sommato numeratori e denominatori')).toBeVisible()

  // The mini-apps: sandboxed frames from learnaing-app://, nothing more allowed.
  const frames = lesson.locator('iframe')
  await expect(frames).toHaveCount(2)
  for (const f of await frames.all()) {
    await expect(f).toHaveAttribute('sandbox', 'allow-scripts')
    await expect(f).toHaveAttribute('src', /^learnaing-app:\/\/lesson\/\d+\/\d+$/)
  }

  // The hostile one: parent page, storage, cookies, popup, the app's API, fetch, image, WebSocket and navigation all fail.
  const probe = frameOf(win, 'Sonda').locator('#out')
  await expect(probe).toContainText('done:yes')
  await expect(probe).toContainText('fetch:blocked')
  await expect(probe).toContainText('image:blocked')
  const text = await probe.textContent()
  expect(text).not.toContain('OPEN')
  for (const k of ['parent', 'top', 'storage', 'cookie', 'indexeddb', 'popup', 'api']) expect(text).toContain(`${k}:blocked`)
  // It cannot turn its own frame into another mini-app of the lessons (audit B-11): the probe is still there.
  await frameOf(win, 'Sonda').getByRole('button', { name: 'Cambia' }).click()
  await win.waitForTimeout(1000)
  await expect(frameOf(win, 'Sonda').locator('#out')).toContainText('done:yes')
  // Its frame toward a web page: CSP and the request filter stop it, the page stays.
  await frameOf(win, 'Sonda').getByRole('button', { name: 'Esci' }).click()
  await win.waitForTimeout(3000) // a request or ICE connection that got through would have reached the mock by now
  expect(mock.requests.filter((r) => r.exfil)).toEqual([])
  expect(win.url()).toBe('learnaing://app/index.html') // nor did its top.location change the app
  expect(app.windows()).toHaveLength(1)

  // The practice: the slider's state is saved, every check counts; the app got the level and the language.
  const practice = frameOf(win, 'Pratica')
  await expect(practice.locator('#info')).toHaveText(`Livello ${start}, lingua it`)
  // Chart.js is there, served by the app itself (the mini-app can reach nothing else).
  expect(await practice.locator('body').evaluate(() => typeof (window as unknown as { Chart?: unknown }).Chart)).toBe('function')
  await practice.getByRole('slider').fill('7')
  await expect(practice.locator('#o')).toHaveText('7')
  for (let i = 1; i <= 4; i++) {
    await practice.getByRole('button', { name: 'Risposta giusta' }).click()
    await expect(lesson.getByText(translate('it', 'lesson.score', { right: String(i), total: String(i + 1) }))).toBeVisible()
    await win.waitForTimeout(350) // checks closer than 300 ms are taken as a runaway app
  }
  // 4 right out of 5: the next lesson goes up a level.
  const next = Math.min(start + 1, 3)
  await expect(lesson.getByText(translate('it', 'lesson.nextLevel', { level: it[`lesson.level.${next}` as 'lesson.level.1'] }))).toBeVisible()
  await win.waitForTimeout(1000) // the slider's state is saved after a short pause

  // After a restart: the lesson, the quiz answer, the score and the slider come back.
  await app.close()
  ;({ app, win } = await launch(dir))
  lesson = win.locator('.lesson')
  quiz = lesson.locator('.lesson-step.quiz')
  await win.getByRole('navigation', { name: it['chat.history'] }).getByRole('button', { name: /lezione interattiva/ }).click()
  await expect(lesson.getByRole('heading', { name: 'Le frazioni' })).toBeVisible()
  await expect(quiz.getByText(it['exercise.wrong'])).toBeVisible()
  await expect(lesson.getByText(translate('it', 'lesson.score', { right: '4', total: '5' }))).toBeVisible()
  await expect(frameOf(win, 'Pratica').locator('#o')).toHaveText('7')

  // The next lesson: one level up, starting from the mistake.
  await lesson.getByRole('button', { name: it['lesson.next'] }).click()
  await expect(win.locator('.lesson')).toHaveCount(2)
  await idle(win)
  const plan = mock.requests.filter((r) => r.lesson).at(-3)!
  expect(levelOf(plan.system!)).toBe(next)
  expect(plan.user).toContain(it['lesson.nextPrompt'])
  expect(plan.user).toContain('"Quanto fa 1/2 + 1/4?": answered 2/6 instead of 3/4')
  await app.close()
})

test('Automatica: a lesson the model cannot plan still gets an answer, flagged (audit 2026-11-30)', async () => {
  const { app, win } = await launch(test.info().outputPath('data'))
  await addMockProvider(win, mock.url)
  await win.getByRole('textbox', { name: it['composer.label'] }).fill('Fammi una lezione interattiva sulle frazioni PIANOROTTO')
  await win.getByRole('button', { name: it['composer.send'] }).click()
  const answer = win.locator('article.message.assistant')
  await expect(answer.getByText(it['task.lessonFailed'])).toBeVisible()
  await expect(answer.locator('.prose strong')).toHaveText('echo') // the chat answer
  await expect(win.getByRole('alert')).toHaveCount(0)
  await idle(win)
  await app.close()
})
