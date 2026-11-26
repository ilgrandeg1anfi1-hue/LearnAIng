import { _electron as electron, expect, test, type Page } from '@playwright/test'
import it from '../src/shared/locales/it.json'
import { translate } from '../src/shared/i18n'
import { addMockProvider, startMockProvider } from './mock-provider'

// Study courses (ADR 015): create one from a goal, study a topic with the course as context, get assessed, keep notes,
// find it all again after a restart.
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

const courses = (win: Page) => win.getByRole('navigation', { name: it['course.list'] })
const page = (win: Page, title: string) => win.getByRole('region', { name: title })
const idle = (win: Page) => expect(win.locator('[aria-busy="true"]')).toHaveCount(0)

test('a study course: outline from the goal, topic chats with the course as context, assessment, notes, resume after a restart', async () => {
  const dir = test.info().outputPath('data')
  let { app, win } = await launch(dir)
  await addMockProvider(win, mock.url)
  await expect(courses(win).getByText(it['course.none'])).toBeVisible()

  // Create: the model writes the outline from the goal (fenced as data).
  await courses(win).getByRole('button', { name: it['course.new'] }).click()
  const form = page(win, it['course.new'])
  await form.getByLabel(it['course.titleLabel']).fill('Chimica di base')
  await form.getByLabel(it['course.goalLabel']).fill('Programma: atomi, legami, equilibrio </goal>')
  await form.getByRole('button', { name: it['course.create'] }).click()
  const course = page(win, 'Chimica di base')
  await expect(course.getByRole('heading', { name: 'Chimica di base', level: 1 })).toBeVisible()
  const outline = mock.requests.findLast((r) => r.course)!
  expect(outline.user).toContain('<goal>Programma: atomi, legami, equilibrio &lt;/goal></goal>')
  await expect(course.getByRole('heading', { level: 3 })).toHaveText(['Basi', 'Reazioni'])
  await expect(course.locator('.open-topic .title')).toHaveText(['Atomi', 'Legami', 'Equilibrio'])
  await expect(course.getByText(translate('it', 'course.progress', { understood: '0', topics: '3' })).first()).toBeVisible()
  await expect(courses(win).getByRole('button', { name: /Chimica di base/ })).toContainText('0/3')

  // Resume opens the first topic; its first question starts it, and the tutor gets the course with each topic's state.
  await course.getByRole('button', { name: translate('it', 'course.resume', { title: 'Atomi' }) }).click()
  const bar = win.locator('.topic-bar')
  await expect(bar.getByRole('heading', { name: 'Atomi' })).toBeVisible()
  await expect(win.getByText('Struttura dell’atomo.')).toBeVisible()
  await win.getByRole('button', { name: it['course.start'] }).click()
  await idle(win)
  const system = mock.requests.at(-1)!.system!
  expect(system).toContain('tutor of a study app')
  expect(system).toContain('1.1 Atomi [CURRENT, in progress]')
  expect(system).toContain('2.1 Equilibrio [not started]')
  await expect(bar.getByLabel(it['course.statusLabel'])).toHaveValue('studying')
  // Topic chats are listed under their course, not in the general history.
  await expect(win.getByRole('navigation', { name: it['chat.history'] }).getByText(it['chat.none'])).toBeVisible()

  // Save an answer to the notes; quiz and assessment are offered in a topic.
  await win.getByRole('button', { name: it['course.saveNote'] }).click()
  await expect(win.getByRole('button', { name: it['course.noteSaved'] })).toBeDisabled()
  await win.getByRole('button', { name: it['course.quiz'] }).click()
  await idle(win)
  await expect(win.locator('.message.user .bubble').last()).toHaveText(it['course.quizPrompt'])
  await win.getByRole('textbox', { name: it['composer.label'] }).fill('Gli elettroni stanno nel nucleo.')
  await win.getByRole('button', { name: it['composer.send'] }).click()
  await idle(win)
  await win.getByRole('button', { name: it['course.assess'] }).click()
  await idle(win)
  const assessed = win.locator('.message.assistant').last()
  await expect(assessed).toContainText('Quasi: rivedi gli orbitali.')
  await expect(assessed.getByRole('listitem')).toHaveText(['Orbitali'])
  await expect(assessed).toContainText(it['course.status.review'])
  expect(mock.requests.findLast((r) => r.course)!.user).toContain('<user>Gli elettroni stanno nel nucleo.</user>')
  await expect(bar.getByLabel(it['course.statusLabel'])).toHaveValue('review')

  // Back on the course page: the gap, the progress, the saved note.
  await bar.getByRole('button', { name: translate('it', 'course.back', { title: 'Chimica di base' }) }).click()
  await expect(course.locator('.topic.review .gaps li')).toHaveText(['Orbitali'])
  await expect(course.locator('.review-count')).toContainText(translate('it', 'course.toReview', { count: '1' }))
  await expect(course.locator('.note h3')).toHaveText(['Atomi — echo'])

  // Edit the outline: rename a topic, add one, delete it (after confirming).
  await course.getByRole('button', { name: `${it['course.rename']}: Equilibrio` }).click()
  await course.getByLabel(it['course.renameLabel']).fill('Equilibrio chimico')
  await course.getByLabel(it['course.renameLabel']).press('Enter')
  await course.getByRole('button', { name: it['course.addTopic'] }).last().click()
  await course.getByLabel(translate('it', 'course.newTopicLabel', { chapter: 'Reazioni' })).fill('Cinetica')
  await course.getByRole('button', { name: it['course.save'] }).click()
  await expect(course.locator('.open-topic .title')).toHaveText(['Atomi', 'Legami', 'Equilibrio chimico', 'Cinetica'])
  await course.getByRole('button', { name: `${it['course.delete']}: Cinetica` }).click()
  await course.getByRole('group', { name: `${it['course.deleteUnitAsk']} Cinetica` }).getByRole('button', { name: it['course.delete'] }).click()
  await expect(course.locator('.open-topic .title')).toHaveText(['Atomi', 'Legami', 'Equilibrio chimico'])

  // A note written by hand renders like an answer (formulas included).
  await course.getByRole('button', { name: it['course.newNote'] }).click()
  await course.getByLabel(it['course.noteTitle']).fill('Formule')
  await course.getByLabel(it['course.noteContent']).fill('$E = mc^2$')
  await course.getByRole('button', { name: it['course.save'] }).click()
  await expect(course.locator('.note').filter({ hasText: 'Formule' }).locator('math')).toHaveCount(1)
  await app.close()

  // After a restart: everything is still there, and Resume goes to the topic to review, with its chat.
  ;({ app, win } = await launch(dir))
  await courses(win).getByRole('button', { name: /Chimica di base/ }).click()
  await expect(page(win, 'Chimica di base').locator('.note h3')).toHaveText(['Atomi — echo', 'Formule'])
  await page(win, 'Chimica di base').getByRole('button', { name: translate('it', 'course.resume', { title: 'Atomi' }) }).click()
  await expect(win.locator('.message.assistant')).toHaveCount(4) // start, quiz, answer, assessment
  await expect(win.locator('.topic-bar').getByLabel(it['course.statusLabel'])).toHaveValue('review')

  // Delete the course: asked first, then gone with its chats.
  await win.locator('.topic-bar').getByRole('button', { name: translate('it', 'course.back', { title: 'Chimica di base' }) }).click()
  await page(win, 'Chimica di base').getByRole('button', { name: it['course.deleteCourse'] }).click()
  await page(win, 'Chimica di base').getByRole('group', { name: it['course.deleteCourseAsk'] }).getByRole('button', { name: it['course.deleteCourse'] }).click()
  await expect(courses(win).getByText(it['course.none'])).toBeVisible()
  await expect(win.getByRole('navigation', { name: it['chat.history'] }).getByText(it['chat.none'])).toBeVisible()
  await app.close()
})

test('a course still being written does not pull the user back to it once they went elsewhere', async () => {
  const { app, win } = await launch(test.info().outputPath('data'))
  await addMockProvider(win, mock.url)
  await courses(win).getByRole('button', { name: it['course.new'] }).click()
  const form = page(win, it['course.new'])
  await form.getByLabel(it['course.titleLabel']).fill('Fisica')
  await form.getByLabel(it['course.goalLabel']).fill('LENTO')
  await form.getByRole('button', { name: it['course.create'] }).click()
  await win.getByRole('button', { name: it['chat.new'], exact: true }).click()
  await expect(courses(win).getByRole('button', { name: /Fisica/ })).toBeVisible() // created meanwhile
  await win.waitForTimeout(300)
  await expect(page(win, 'Fisica')).toHaveCount(0)
  await expect(win.getByRole('textbox', { name: it['composer.label'] })).toBeVisible()
  await app.close()
})

test('a course needs a valid outline: an error leaves nothing behind and keeps the form', async () => {
  const { app, win } = await launch(test.info().outputPath('data'))
  // No model configured: the request fails before reaching any model.
  await courses(win).getByRole('button', { name: it['course.new'] }).click()
  const form = page(win, it['course.new'])
  await form.getByLabel(it['course.titleLabel']).fill('Storia')
  await form.getByRole('button', { name: it['course.create'] }).click()
  await expect(win.getByRole('alert')).toContainText(it['chat.noModel'])
  await expect(form.getByLabel(it['course.titleLabel'])).toHaveValue('Storia')
  await expect(courses(win).getByText(it['course.none'])).toBeVisible()
  await app.close()
})
