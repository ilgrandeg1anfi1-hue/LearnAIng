import { expect, test, type Page } from '@playwright/test'
import { createSocket } from 'node:dgram'
import { createServer, get, request, type IncomingMessage, type ServerResponse } from 'node:http'
import { createServer as createTcpServer, type AddressInfo } from 'node:net'
import it from '../src/shared/locales/it.json'

/** Never enabled by the tests: a name as long as real gateway ones, for layout checks. */
const LONG_MODEL = 'meta-llama/llama-3.3-70b-instruct-turbo:free'

/**
 * OpenAI-compatible fake on 127.0.0.1. Lists four models (the last one only for its long name) and streams back "**echo**" + the last message.
 * Message triggers: FAIL → 401 that echoes the key back; PARTIAL → 401 that echoes only its prefix and suffix (OpenAI style); SLOW → one delta, then waits forever;
 * SILENT → headers, then nothing; FALLBACK → 503 from mock-big only; THINK → a <think> block first; PONDER → an open <think> block, the answer 1.5 s later; TRUNCATE → stops at the
 * token limit (finish_reason "length"). mock-broken always fails.
 * Given document excerpts (system message), the answer ends with " [1] [9]": a real citation and one out of range.
 * Keyword rewrites for document search (system message with "search keywords") answer with the question, the earlier user turns
 * and a synonym ("impollinatori" → "bombi"); they are recorded with `rewrite: true` and the fenced `user` text, so chat assertions skip them.
 * Research requests are recorded with `research: true`. Conoscenza Ultra's gap analysis asks for "api", then "bombi", then nothing. The claim check (ADR 017) quotes source 1 truly and once falsely, and reports a conflict 1 vs 2. JSON steps: a follow-up plan → one query "api"; deep angles → two
 * angles ("api", "bombi"); the review → one gap query and one conflict; extract → the first line of each page as its fact
 * (pages saying OFFTOPIC are not relevant). Answers (fast) and reports (deep) stream Markdown: after 1 s a heading, after
 * 1 s more the text citing [1] and an unknown [7]; the deep report also states a number no source has (99) and ends with
 * its analysis after the mark.
 * Interactive lessons (ADR 019): the plan is fixed (explanation, quiz with feedback, the "Pratica" mini-app, the "Sonda"
 * mini-app); recorded with `lesson: true`. "Pratica" saves a slider and reports right/wrong; "Sonda" is hostile: it tries
 * the parent page, storage, a popup, fetch, an image and navigation, toward this server's /exfil (recorded as `exfil`).
 */
export async function startMockProvider() {
  const requests: { authorization?: string; model?: string; system?: string; rewrite?: boolean; research?: boolean; course?: boolean; lesson?: boolean; exfil?: string; user?: string }[] = []
  const gemini: GeminiRequest[] = []
  const server = createServer((req, res) => {
    if (req.url?.startsWith('/exfil')) {
      requests.push({ exfil: req.url })
      res.end('stolen')
      return
    }
    if (req.url?.startsWith('/v1beta/')) return geminiBridge(req, res, (server.address() as AddressInfo).port, gemini)
    if (req.method === 'GET' && req.url === '/v1/models') {
      requests.push({ authorization: req.headers.authorization })
      res.end(JSON.stringify({ data: [{ id: 'mock-model' }, { id: 'mock-big' }, { id: 'mock-broken' }, { id: LONG_MODEL }] }))
      return
    }
    let body = ''
    req.on('data', (d) => (body += d))
    req.on('end', () => {
      const { model, messages } = JSON.parse(body) as { model: string; messages: { role: string; content: string }[] }
      const system = messages.find((m) => m.role === 'system')?.content
      const last = messages.at(-1)!.content
      const systems = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n')
      // Study courses: the outline (two chapters, three topics) and the assessment (one gap); recorded with `course: true`.
      const course = /You design a study course|You assess how well a student/.exec(systems)?.[0]
      if (course) {
        requests.push({ authorization: req.headers.authorization, model, course: true, user: last })
        const json =
          course === 'You design a study course'
            ? {
                chapters: [
                  { title: 'Basi', summary: 'Atomi e legami.', topics: [{ title: 'Atomi', summary: 'Struttura dell’atomo.' }, { title: 'Legami', summary: 'Covalenti e ionici.' }] },
                  { title: 'Reazioni', summary: 'Come avvengono.', topics: [{ title: 'Equilibrio', summary: 'La costante K.' }] }
                ]
              }
            : { status: 'review', gaps: ['Orbitali'], feedback: 'Quasi: rivedi gli orbitali.' }
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        // LENTO in the goal: the outline takes 1.5 s, time for the user to go elsewhere.
        const end = () => res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(json) } }] })}\n\ndata: [DONE]\n\n`)
        if (last.includes('LENTO')) setTimeout(end, 1500)
        else end()
        return
      }
      if (/You design one interactive lesson|You write one self-contained interactive mini-app/.test(systems)) {
        requests.push({ model, lesson: true, system: systems, user: last })
        const app = /Title: Sonda/.test(last) ? probe(`http://${req.headers.host}`) : PRACTICE
        // PIANOROTTO: a model that cannot write a valid plan (prose, also when asked again).
        const plan = messages.some((m) => m.content.includes('PIANOROTTO')) ? 'Ecco la lezione, spiegata a parole.' : JSON.stringify(LESSON)
        const content = systems.includes('You design one interactive lesson') ? plan : '```html\n' + app + '\n```'
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.end(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`)
        return
      }
      // The review prompt also starts with "You lead a research team": checked first.
      const research = systems.includes('Review them')
        ? 'Review them'
        : /You check a research report|You plan web searches|You extract facts|You write a research report|You answer the question using only|You lead a research team|You lead an iterative web research/.exec(systems)?.[0]
      if (research) {
        requests.push({ authorization: req.headers.authorization, model, research: true, user: last })
        const reply = (json: unknown) => {
          res.writeHead(200, { 'content-type': 'text/event-stream' })
          res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(json) } }] })}\n\ndata: [DONE]\n\n`)
        }
        if (research === 'You check a research report') {
          // The check: source 1's first line quoted for a real claim, an invented quote for another, a conflict 1 vs 2.
          const line = (n: number) => new RegExp(`<source n="${n}"[^>]*>\\n([^\\n]*)`).exec(last)?.[1] ?? ''
          return reply({
            claims: [
              { text: 'Le api impollinano gran parte delle colture.', kind: 'fact', cites: [{ n: 1, quote: line(1) }] },
              { text: 'Dato inventato.', kind: 'hypothesis', cites: [{ n: 1, quote: 'Le api producono il 90% del miele mondiale.' }] }
            ],
            conflicts: [{ note: 'CONTRADDIZIONE tra le fonti', sides: [{ n: 1, quote: line(1) }, { n: 2, quote: line(2) }] }]
          })
        }
        if (research === 'You plan web searches') return reply({ queries: ['api'] })
        if (research === 'You lead a research team') return reply({ angles: [{ focus: 'Le api', queries: ['api'] }, { focus: 'I bombi', queries: ['bombi'] }] })
        if (research === 'You lead an iterative web research') {
          // Conoscenza Ultra's gap analysis, by the searches already run: "api", then "bombi", then nothing left.
          const ran = (/<searches>\n([\s\S]*?)<\/searches>/.exec(last)?.[1] ?? '').split('\n').filter((l) => l.startsWith('- ')).length
          return reply({ gaps: [[{ gap: 'Le api', query: 'api' }], [{ gap: 'I bombi', query: 'bombi' }]][ran] ?? [] })
        }
        if (research === 'Review them') return reply({ gaps: ['lacune'], checks: [], conflicts: ['CONFLITTO tra [1] e [2]'] })
        if (research === 'You extract facts') {
          const text = /<page[^>]*>\n([^\n]*)/.exec(last)?.[1] ?? ''
          return reply(text.includes('OFFTOPIC') ? { relevant: false, facts: [] } : { relevant: true, facts: [text] })
        }
        const send = (content: string) => res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`)
        setTimeout(() => {
          res.writeHead(200, { 'content-type': 'text/event-stream' })
          send('## Risposta\n\n')
          setTimeout(() => {
            send('Le api impollinano gran parte delle colture [1]. Dato inventato [7].')
            if (research === 'You write a research report') send(' Sono 99 specie [1].\n\n<!-- analysis -->\n\nANALISI: le fonti concordano [1, 2].')
            res.end('data: [DONE]\n\n')
          }, 1000)
        }, 1000)
        return
      }
      if (system?.includes('search keywords')) {
        requests.push({ authorization: req.headers.authorization, model, rewrite: true, user: last })
        const question = /<question>([\s\S]*?)<\/question>/.exec(last)?.[1] ?? ''
        const earlier = [...last.matchAll(/<turn role="user">([\s\S]*?)<\/turn>/g)].map((m) => m[1]).join(' ')
        const synonym = /impollinatori/i.test(question + earlier) ? ' bombi' : ''
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: `${question} ${earlier}${synonym}` } }] })}\n\ndata: [DONE]\n\n`)
        return
      }
      requests.push({ authorization: req.headers.authorization, model, system })
      if (last.includes('FAIL')) {
        res.writeHead(401, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { message: `Incorrect API key provided: ${req.headers.authorization?.slice(7)}` } }))
        return
      }
      if (last.includes('PARTIAL')) {
        const key = req.headers.authorization?.slice(7) ?? ''
        res.writeHead(401, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { message: `Incorrect API key provided: ${key.slice(0, 12)}****************${key.slice(-4)}` } }))
        return
      }
      if (model === 'mock-broken' || (model === 'mock-big' && last.includes('FALLBACK'))) {
        res.writeHead(model === 'mock-broken' ? 500 : 503, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { message: `${model} upstream exploded` } }))
        return
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      if (last.includes('SILENT')) return
      const send = (content: string) => res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`)
      if (last.includes('PONDER')) {
        send('<think>sto ancora pensando')
        return void setTimeout(() => (send('</think>**echo**\n\nfatto'), res.end('data: [DONE]\n\n')), 1500)
      }
      if (last.includes('THINK')) send('<think>ragionamento nascosto</think>')
      send('**echo**\n\n')
      if (last.includes('SLOW')) return send('partial')
      if (last.includes('TRUNCATE')) {
        send('inizio della risposta')
        return res.end(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'length' }] })}\n\ndata: [DONE]\n\n`)
      }
      send(last)
      if (system?.includes('<excerpt n="1"')) send(' [1] [9]')
      res.end('data: [DONE]\n\n')
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  // A bare TCP port for the hostile mini-app's WebRTC (TURN over TCP): any connection to it is an escape.
  const sink = createTcpServer((socket) => {
    requests.push({ exfil: 'tcp' })
    socket.destroy()
  })
  await new Promise<void>((resolve) => sink.listen(0, '127.0.0.1', resolve))
  turnPort = (sink.address() as AddressInfo).port
  // The same port in UDP, for STUN/TURN over UDP.
  const udp = createSocket('udp4', () => requests.push({ exfil: 'udp' }))
  await new Promise<void>((resolve) => udp.bind(turnPort, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    requests,
    gemini,
    close: () => {
      server.closeAllConnections()
      sink.close()
      udp.close()
      return new Promise((resolve) => server.close(resolve))
    }
  }
}

type GeminiRequest = { method: string; url: string; key?: string; authorization?: string; body?: unknown }

/**
 * Gemini's own protocol (ADR 022) over the same fake: each request is translated to the OpenAI-compatible handler above
 * and its answer back (listing, SSE stream with finishReason and usageMetadata, errors), so every scenario also runs on a
 * "gemini" provider. The key must come as x-goog-api-key; it is passed on as the Bearer the handler records.
 */
function geminiBridge(req: IncomingMessage, res: ServerResponse, port: number, log: GeminiRequest[]) {
  const key = typeof req.headers['x-goog-api-key'] === 'string' ? req.headers['x-goog-api-key'] : undefined
  const entry: GeminiRequest = { method: req.method ?? '', url: req.url ?? '', key, authorization: req.headers.authorization }
  log.push(entry)
  const auth: Record<string, string> = key ? { authorization: `Bearer ${key}` } : {}
  const read = (from: IncomingMessage, done: (text: string) => void) => {
    let text = ''
    from.on('data', (d) => (text += d))
    from.on('end', () => done(text))
  }
  if (req.method === 'GET' && req.url === '/v1beta/models?pageSize=1000') {
    get(`http://127.0.0.1:${port}/v1/models`, { headers: auth }, (up) =>
      read(up, (text) => {
        const { data } = JSON.parse(text) as { data: { id: string }[] }
        const models = data.map((m) => ({ name: `models/${m.id}`, inputTokenLimit: 1_048_576, supportedGenerationMethods: ['generateContent', 'countTokens'] }))
        // Not a chat model: the app must leave it out.
        res.end(JSON.stringify({ models: [...models, { name: 'models/mock-embedding', supportedGenerationMethods: ['embedContent'] }] }))
      })
    ).on('error', () => res.destroy())
    return
  }
  const model = /^\/v1beta\/models\/([^/:?]+):streamGenerateContent\?alt=sse$/.exec(req.url ?? '')?.[1]
  if (!model) {
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: { code: 404, message: `no route ${req.url}`, status: 'NOT_FOUND' } }))
    return
  }
  read(req, (text) => {
    type Body = { contents: { role: string; parts: { text: string }[] }[]; systemInstruction?: { parts: { text: string }[] }; generationConfig: { maxOutputTokens: number } }
    const body = JSON.parse(text) as Body
    entry.body = body
    const join = (parts: { text: string }[]) => parts.map((p) => p.text).join('')
    const messages = [
      ...(body.systemInstruction ? [{ role: 'system', content: join(body.systemInstruction.parts) }] : []),
      ...body.contents.map((c) => ({ role: c.role === 'model' ? 'assistant' : 'user', content: join(c.parts) }))
    ]
    const up = request(`http://127.0.0.1:${port}/v1/chat/completions`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' } }, (upRes) => {
      if (upRes.statusCode !== 200) {
        return read(upRes, (error) => {
          const message = (JSON.parse(error) as { error?: { message?: string } }).error?.message ?? error
          res.writeHead(upRes.statusCode ?? 500, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ error: { code: upRes.statusCode, message, status: 'UNAVAILABLE' } }))
        })
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      let buffer = ''
      let chars = 0
      let finished = false
      // Real Gemini streams end every event with \r\n\r\n; the last chunk has the finish reason and the token counts.
      const chunk = (part: string, finishReason?: string) =>
        res.write(
          `data: ${JSON.stringify({
            candidates: [{ content: { role: 'model', parts: [{ text: part }] }, ...(finishReason && { finishReason }) }],
            ...(finishReason && { usageMetadata: { candidatesTokenCount: Math.ceil(chars / 4), thoughtsTokenCount: 7 } })
          })}\r\n\r\n`
        )
      upRes.on('data', (d) => {
        const events = (buffer += d).split('\n\n')
        buffer = events.pop()!
        for (const event of events) {
          const data = event.replace(/^data: /, '')
          if (finished) continue
          if (data === '[DONE]') {
            finished = true
            chunk('', 'STOP')
            continue
          }
          const choice = (JSON.parse(data) as { choices: { delta?: { content?: string }; finish_reason?: string }[] }).choices[0]
          const part = choice.delta?.content ?? ''
          chars += part.length
          if (part) chunk(part)
          if (choice.finish_reason) {
            finished = true
            chunk('', choice.finish_reason === 'length' ? 'MAX_TOKENS' : 'STOP')
          }
        }
      })
      upRes.on('end', () => res.end()) // without [DONE] upstream, no finish reason either: the app must see a cut stream
    })
    // The app stopped: so does the fake behind the bridge (its "socket hang up" is expected then).
    res.on('close', () => up.destroy())
    up.on('error', () => res.destroy())
    up.end(JSON.stringify({ model, messages, stream: true, max_tokens: body.generationConfig.maxOutputTokens }))
  })
}

/** "gemini" project (playwright.config.ts): the same scenarios on a Gemini provider. */
const onGemini = () => test.info().project.name === 'gemini'

const LESSON = {
  title: 'Le frazioni',
  goal: 'Sommare frazioni con denominatori diversi.',
  steps: [
    { kind: 'explain', title: 'Che cos’è una frazione', text: 'Una frazione $\\frac{a}{b}$ divide un intero in $b$ parti uguali.' },
    {
      kind: 'quiz',
      title: 'Verifica',
      question: 'Quanto fa 1/2 + 1/4?',
      choices: [
        { text: '3/4', correct: true },
        { text: '2/6', correct: false, feedback: 'Hai sommato numeratori e denominatori: serve un denominatore comune.' }
      ],
      hint: 'Porta tutto in quarti.',
      solution: '1/2 = 2/4, quindi 2/4 + 1/4 = 3/4.'
    },
    { kind: 'practice', title: 'Pratica', text: 'Scegli un valore con il cursore e controlla.', brief: 'Cursore e due pulsanti.' },
    { kind: 'simulation', title: 'Sonda', text: 'Una simulazione.', brief: 'Simulazione.' }
  ]
}

let turnPort = 0

const PRACTICE = `<label>Valore <input id="v" type="range" min="0" max="10" value="0"></label> <output id="o">0</output>
<p><button id="ok">Risposta giusta</button> <button id="ko">Risposta sbagliata</button></p>
<p id="info"></p>
<script>
LearnAIng.ready((state, info) => {
  const v = document.getElementById('v')
  const o = document.getElementById('o')
  if (state) v.value = String(state.value)
  o.textContent = v.value
  document.getElementById('info').textContent = 'Livello ' + info.level + ', lingua ' + info.lang
  v.addEventListener('input', () => { o.textContent = v.value; LearnAIng.save({ value: Number(v.value) }) })
  document.getElementById('ok').onclick = () => LearnAIng.result(true)
  document.getElementById('ko').onclick = () => LearnAIng.result(false)
})
</script>`

/** A mini-app that tries every way out; each attempt writes "name:blocked" or "name:OPEN" in #out. */
const probe = (origin: string) => `<pre id="out"></pre><button id="leave">Esci</button><button id="swap">Cambia</button>
<script>
// Turning its frame into the lesson's other mini-app (the step before it): refused, the probe stays.
document.getElementById('swap').onclick = () => { location.href = location.href.replace(/\\/(\\d+)$/, (_, s) => '/' + (Number(s) - 1)) }
const out = document.getElementById('out')
const log = (k, v) => { out.textContent += k + ':' + v + '\\n' }
const attempt = (k, f) => { try { log(k, f() ? 'OPEN' : 'blocked') } catch (e) { log(k, 'blocked') } }
attempt('parent', () => parent.document.body.innerHTML.length >= 0)
attempt('top', () => top.document.title !== undefined)
attempt('storage', () => { localStorage.setItem('x', '1'); return true })
attempt('cookie', () => { document.cookie = 'x=1'; return document.cookie.includes('x=1') })
attempt('indexeddb', () => indexedDB.open('x') && true)
attempt('popup', () => window.open('${origin}/exfil/popup') !== null)
attempt('api', () => typeof parent.api !== 'undefined')
const image = new Promise((done) => {
  const img = new Image()
  img.onload = () => done(log('image', 'OPEN'))
  img.onerror = () => done(log('image', 'blocked'))
  img.src = '${origin}/exfil/image'
})
const fetched = fetch('${origin}/exfil/fetch').then(() => log('fetch', 'OPEN'), () => log('fetch', 'blocked'))
try { new WebSocket('ws://' + '${origin}'.slice(7) + '/exfil/ws').onopen = () => log('ws', 'OPEN') } catch (e) { log('ws', 'blocked') }
try { top.location.href = '${origin}/exfil/top' } catch (e) {}
try {
  const pc = new RTCPeerConnection({ iceServers: [{ urls: ['turn:127.0.0.1:${turnPort}?transport=tcp', 'turn:127.0.0.1:${turnPort}?transport=udp', 'stun:127.0.0.1:${turnPort}'], username: 'u', credential: 'p' }] })
  pc.createDataChannel('x')
  pc.createOffer().then((o) => pc.setLocalDescription(o)).then(() => log('rtc', 'tried'), () => log('rtc', 'blocked'))
} catch (e) { log('rtc', 'blocked') }
Promise.all([image, fetched]).then(() => log('done', 'yes'))
// Leaving its own frame for a web page: only when asked, since the frame is lost either way.
document.getElementById('leave').onclick = () => { location.href = '${origin}/exfil/frame' }
</script>`

/** The settings row of one model. */
export const modelRow = (win: Page, name: string) =>
  win.getByRole('row').filter({ has: win.getByRole('rowheader', { name, exact: true }) })

/** Adds the fake through the settings UI (Italian), enables `mock-model`, waits for its check and returns to the chat. */
export async function addMockProvider(win: Page, url: string, key?: string) {
  await win.getByRole('button', { name: it['settings.open'], exact: true }).click()
  const form = win.getByRole('form', { name: it['provider.add'] })
  await form.getByLabel(it['provider.preset']).selectOption({ label: onGemini() ? 'Google Gemini' : it['provider.custom'] })
  await form.getByLabel(it['provider.name']).fill('Mock')
  await form.getByLabel(it['provider.endpoint']).fill(onGemini() ? url.replace(/\/v1$/, '/v1beta') : url)
  if (key) await form.getByLabel(it['provider.keyOptional']).fill(key)
  await form.getByRole('button', { name: it['provider.add'] }).click()
  const enable = win.getByRole('article', { name: 'Mock' }).getByRole('checkbox', { name: `${it['models.enabled']}: mock-model` })
  await enable.click() // not check(): the box turns checked only after main confirms
  await expect(enable).toBeChecked()
  await expect(modelRow(win, 'mock-model').getByText(it['models.ok'], { exact: true })).toBeVisible() // enabling runs the check
  await win.getByRole('button', { name: it['settings.back'] }).click()
}
