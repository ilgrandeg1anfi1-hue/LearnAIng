// Microsoft Store screenshots, never in CI: SCREENSHOTS=1 npx playwright test store-screenshots --project=openai-compatible
// The app is real; the model is a local fake that answers with fixed demo content (correct facts, no invented sources).
// Output: docs/store/screenshots/*.png at 1600x900 CSS pixels (the Store wants 1366x768 or more).
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import it from '../src/shared/locales/it.json'

test.skip(!process.env.SCREENSHOTS, 'SCREENSHOTS not set')
test.setTimeout(5 * 60_000)
const OUT = join(__dirname, '../docs/store/screenshots')

const CHAT = `Il cielo è blu perché la luce del Sole viene **diffusa** dalle molecole dell'aria, e la luce blu lo è molto più di quella rossa.

## L'idea di base
La luce bianca del Sole contiene tutti i colori. Quando attraversa l'atmosfera incontra molecole di azoto e ossigeno, molto più piccole della lunghezza d'onda della luce: in questo caso vale la **diffusione di Rayleigh**, la cui intensità dipende fortemente dalla lunghezza d'onda $\\lambda$:

$$I \\propto \\frac{1}{\\lambda^4}$$

La luce blu ($\\lambda \\approx 450$ nm) viene diffusa circa $(700/450)^4 \\approx 5{,}8$ volte più della luce rossa ($\\lambda \\approx 700$ nm). Guardando in qualunque direzione del cielo, quindi, ci arriva soprattutto luce blu diffusa.

\`\`\`chart
{"type":"function","title":"Diffusione relativa rispetto alla luce rossa","x":"lunghezza d'onda (nm)","y":"intensità relativa","domain":[400,700],"functions":[{"expr":"(700/x)^4","label":"(700/λ)^4"}]}
\`\`\`

## Perché non è viola?
La luce viola è diffusa ancora di più, ma il Sole ne emette meno, una parte viene assorbita in alta atmosfera e i nostri occhi sono meno sensibili al viola che al blu.

## Al tramonto
La luce attraversa molta più atmosfera: il blu viene diffuso via lungo il percorso e ci arrivano soprattutto arancione e rosso.

\`\`\`exercise
Di quante volte circa viene diffusa la luce a 400 nm rispetto a quella a 600 nm?
- [ ] 1,5 volte
- [x] 5 volte
- [ ] 16 volte
? Usa il rapporto $(600/400)^4$.
> $(600/400)^4 = 1{,}5^4 \\approx 5{,}06$: circa 5 volte.
\`\`\``

const LESSON = {
  title: 'Sommare le frazioni',
  goal: 'Sommare frazioni con denominatori diversi e capire perché serve un denominatore comune.',
  steps: [
    {
      kind: 'explain',
      title: 'Parti dello stesso intero',
      text: 'Una frazione $\\frac{a}{b}$ prende $a$ parti di un intero diviso in $b$ parti uguali. Si possono sommare solo parti **della stessa grandezza**: per questo $\\frac{1}{2} + \\frac{1}{4}$ non fa $\\frac{2}{6}$. Prima si riscrive $\\frac{1}{2}$ come $\\frac{2}{4}$, poi si sommano i quarti: $\\frac{2}{4} + \\frac{1}{4} = \\frac{3}{4}$.'
    },
    {
      kind: 'quiz',
      title: 'Prova tu',
      question: 'Quanto fa $\\frac{1}{3} + \\frac{1}{6}$?',
      choices: [
        { text: '1/2', correct: true },
        { text: '2/9', correct: false, feedback: 'Hai sommato numeratori e denominatori: serve prima un denominatore comune (6).' },
        { text: '1/9', correct: false, feedback: 'Hai moltiplicato i denominatori senza sommare le parti.' }
      ],
      hint: 'Scrivi 1/3 in sesti.',
      solution: '$\\frac{1}{3} = \\frac{2}{6}$, quindi $\\frac{2}{6} + \\frac{1}{6} = \\frac{3}{6} = \\frac{1}{2}$.'
    },
    { kind: 'simulation', title: 'Vedi la somma', text: 'Muovi i cursori: le due frazioni vengono riportate allo stesso denominatore e sommate.', brief: 'Due frazioni con cursori, barre e somma.' }
  ]
}

const MINIAPP = `<style>
body{font:15px system-ui,sans-serif;margin:12px}label{display:block;margin:6px 0}.bar{display:flex;height:26px;border:1px solid #888;border-radius:4px;overflow:hidden;margin:6px 0}
.bar span{border-right:1px solid #fff}.a{background:#3b82f6}.b{background:#f59e0b}.r{background:#10b981}output{font-weight:600}
</style>
<label>Prima frazione: 1/<output id="oa">2</output> <input id="a" type="range" min="2" max="8" value="2"></label>
<label>Seconda frazione: 1/<output id="ob">4</output> <input id="b" type="range" min="2" max="8" value="4"></label>
<div class="bar" id="ba"></div><div class="bar" id="bb"></div><div class="bar" id="br"></div>
<p id="sum"></p>
<script>
const g = (x, y) => (y ? g(y, x % y) : x)
const draw = (el, parts, filled, cls) => { el.innerHTML = Array.from({ length: parts }, (_, i) => '<span style="flex:1" class="' + (i < filled ? cls : '') + '"></span>').join('') }
LearnAIng.ready((state) => {
  const a = document.getElementById('a'), b = document.getElementById('b')
  if (state) { a.value = state.a; b.value = state.b }
  const update = () => {
    const x = Number(a.value), y = Number(b.value), d = (x * y) / g(x, y), n = d / x + d / y, k = g(n, d)
    document.getElementById('oa').textContent = x; document.getElementById('ob').textContent = y
    draw(document.getElementById('ba'), d, d / x, 'a'); draw(document.getElementById('bb'), d, d / y, 'b'); draw(document.getElementById('br'), d, n, 'r')
    document.getElementById('sum').textContent = '1/' + x + ' + 1/' + y + ' = ' + (d / x) + '/' + d + ' + ' + (d / y) + '/' + d + ' = ' + n + '/' + d + (k > 1 ? ' = ' + n / k + '/' + d / k : '')
  }
  a.oninput = b.oninput = () => { update(); LearnAIng.save({ a: a.value, b: b.value }) }
  update()
})
</script>`

const COURSE = {
  chapters: [
    { title: 'Il moto', summary: 'Posizione, velocità e accelerazione.', topics: [{ title: 'Velocità media', summary: 'Spazio percorso diviso tempo impiegato.' }, { title: 'Moto rettilineo uniforme', summary: 'Velocità costante: s = s₀ + v·t.' }] },
    { title: 'Le forze', summary: 'Perché i corpi cambiano il loro moto.', topics: [{ title: 'Primo principio', summary: 'Inerzia: senza forze il moto non cambia.' }, { title: 'Secondo principio', summary: 'F = m·a.' }, { title: 'Terzo principio', summary: 'Azione e reazione.' }] }
  ]
}

let server: Server
let url = ''
test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/v1/models') return void res.end(JSON.stringify({ data: [{ id: 'modello-locale' }] }))
    let body = ''
    req.on('data', (d) => (body += d))
    req.on('end', () => {
      const { messages } = JSON.parse(body) as { messages: { role: string; content: string }[] }
      const systems = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n')
      const content = systems.includes('You design one interactive lesson')
        ? JSON.stringify(LESSON)
        : systems.includes('You write one self-contained interactive mini-app')
          ? '```html\n' + MINIAPP + '\n```'
          : systems.includes('You design a study course')
            ? JSON.stringify(COURSE)
            : messages.at(-1)!.content.length < 20 ? 'Ok' : CHAT // the model check asks for one word
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
})
test.afterAll(() => server.close())

const idle = (win: Page) => expect(win.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 30_000 })
async function shot(app: ElectronApplication, win: Page, name: string, theme: 'light' | 'dark' = 'light') {
  await app.evaluate(({ nativeTheme }, t) => (nativeTheme.themeSource = t), theme)
  await win.waitForTimeout(300)
  await win.screenshot({ path: join(OUT, `${name}.png`) })
}

test('Store screenshots', async () => {
  const app = await electron.launch({ args: ['.', '--lang=it-IT'], env: { ...process.env, LEARNAING_DATA_DIR: test.info().outputPath('dati') } })
  const win = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1600, 900))
  await win.emulateMedia({ colorScheme: null })

  // A local server, as "Find local servers" would add it: no key.
  await win.getByRole('button', { name: it['settings.open'], exact: true }).click()
  const form = win.getByRole('form', { name: it['provider.add'] })
  await form.getByLabel(it['provider.preset']).selectOption({ label: it['provider.custom'] })
  await form.getByLabel(it['provider.name']).fill('Server locale')
  await form.getByLabel(it['provider.endpoint']).fill(url)
  await form.getByRole('button', { name: it['provider.add'] }).click()
  const enable = win.getByRole('checkbox', { name: `${it['models.enabled']}: modello-locale` })
  await enable.click()
  await expect(enable).toBeChecked()
  await expect(win.getByText(it['models.ok'], { exact: true })).toBeVisible()
  await shot(app, win, '05-impostazioni')
  await win.getByRole('button', { name: it['settings.back'] }).click()

  // Chat: explanation, formula, chart and exercise.
  await win.getByRole('radio', { name: it['mode.chat'], exact: true }).check()
  await win.getByRole('textbox', { name: it['composer.label'] }).fill('Perché il cielo è blu?')
  await win.getByRole('button', { name: it['composer.send'] }).click()
  await expect(win.getByRole('figure')).toBeVisible({ timeout: 30_000 })
  await idle(win)
  await win.getByRole('figure').scrollIntoViewIfNeeded()
  await shot(app, win, '01-chat-grafico')
  await win.getByRole('region', { name: 'Esercizio 1' }).getByRole('radio', { name: '5 volte', exact: true }).check()
  await win.getByRole('button', { name: it['exercise.check'] }).click()
  await win.getByRole('region', { name: 'Esercizio 1' }).scrollIntoViewIfNeeded()
  await shot(app, win, '02-esercizio-scuro', 'dark')

  // An interactive lesson with a quiz and a mini-app.
  await win.getByRole('button', { name: it['chat.new'] }).first().click()
  await win.getByRole('radio', { name: it['mode.auto'], exact: true }).check()
  await win.getByRole('textbox', { name: it['composer.label'] }).fill('Fammi una lezione interattiva sulla somma di frazioni')
  await win.getByRole('button', { name: it['composer.send'] }).click()
  const lesson = win.locator('.lesson')
  await expect(lesson.getByRole('heading', { name: 'Sommare le frazioni' })).toBeVisible({ timeout: 30_000 })
  await idle(win)
  const quiz = lesson.locator('.lesson-step.quiz')
  await quiz.getByRole('radio', { name: '2/9' }).check()
  await quiz.getByRole('button', { name: it['exercise.check'] }).click()
  await quiz.scrollIntoViewIfNeeded()
  await shot(app, win, '03-lezione-quiz')
  await lesson.locator('iframe').first().scrollIntoViewIfNeeded()
  await win.waitForTimeout(800)
  await shot(app, win, '04-lezione-simulazione')

  // A study course.
  const courses = win.getByRole('navigation', { name: it['course.list'] })
  await courses.getByRole('button', { name: it['course.new'] }).click()
  await win.getByLabel(it['course.titleLabel']).fill('Fisica: moto e forze')
  await win.getByLabel(it['course.goalLabel']).fill('Capire il moto rettilineo e i tre principi della dinamica, con esercizi.')
  await win.getByRole('button', { name: it['course.create'] }).click()
  await expect(win.getByRole('heading', { name: 'Fisica: moto e forze', level: 1 })).toBeVisible({ timeout: 30_000 })
  await shot(app, win, '06-percorso')

  // Conoscenza Ultra: limits and estimate before anything runs.
  await win.getByRole('button', { name: it['chat.new'] }).first().click()
  await win.getByRole('radio', { name: it['mode.ultra'], exact: true }).check()
  await win.getByRole('textbox', { name: it['composer.label'] }).fill('Quali sono le prove dell’espansione dell’universo?')
  await win.getByRole('button', { name: it['composer.send'] }).click()
  await expect(win.getByRole('form', { name: it['ultra.confirm'] })).toBeVisible()
  await shot(app, win, '07-conoscenza-ultra')
  await app.close()
})

// Research shows real pages, so it needs a real local model and the built-in SearXNG on the real web:
//   npm run searxng; npm run build; $env:SCREENSHOTS='1'; $env:OLLAMA_LIVE='qwen2.5:7b'; npx playwright test store-screenshots -g research --project=openai-compatible
// The model's answer is live: read it before using the screenshot.
test('Store screenshots: research', async () => {
  const model = process.env.OLLAMA_LIVE
  test.skip(!model, 'OLLAMA_LIVE not set')
  test.setTimeout(60 * 60_000)
  const app = await electron.launch({
    args: ['.', '--lang=it-IT'],
    env: { ...process.env, LEARNAING_DATA_DIR: test.info().outputPath('dati'), LEARNAING_SEARXNG_DIR: join(__dirname, '../vendor/searxng') }
  })
  const win = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1600, 900))
  await win.emulateMedia({ colorScheme: null })

  await win.getByRole('button', { name: it['settings.open'], exact: true }).click()
  await win.getByRole('button', { name: it['provider.discover'] }).click()
  const enable = win.getByRole('checkbox', { name: `${it['models.enabled']}: ${model}` })
  await enable.click()
  await expect(enable).toBeChecked({ timeout: 120_000 })
  await win.getByRole('button', { name: it['settings.back'] }).click()

  const runs = [
    ['normal', 'Qual è la differenza tra virus e batteri?', '08-ricerca', 'light'],
    ['deep', 'Perché le api sono importanti per l’agricoltura?', '09-ricerca-profonda', 'dark']
  ] as const
  for (const [mode, question, name, theme] of runs) {
    await win.getByRole('button', { name: it['chat.new'] }).first().click()
    await win.getByRole('radio', { name: it[`mode.${mode}`], exact: true }).check()
    await win.getByRole('textbox', { name: it['composer.label'] }).fill(question)
    await win.getByRole('button', { name: it['composer.send'] }).click()
    const reply = win.locator('article.message.assistant:not([aria-busy="true"])').last()
    await expect(reply.or(win.getByRole('alert'))).toBeVisible({ timeout: 30 * 60_000 })
    await expect(win.getByRole('alert')).toHaveCount(0)
    console.log(name, (await reply.innerText()).slice(0, 3000))
    await reply.locator('details.sources summary').click()
    // The verification panel, when the model listed claims to check.
    const evidence = reply.locator('.evidence-summary button')
    if (await evidence.count()) await evidence.click()
    await reply.scrollIntoViewIfNeeded()
    await shot(app, win, name, theme)
  }
  await app.close()
})
