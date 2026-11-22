import { expect, type Page } from '@playwright/test'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import it from '../src/shared/locales/it.json'

/** Never enabled by the tests: a name as long as real gateway ones, for layout checks. */
const LONG_MODEL = 'meta-llama/llama-3.3-70b-instruct-turbo:free'

/**
 * OpenAI-compatible fake on 127.0.0.1. Lists four models (the last one only for its long name) and streams back "**echo**" + the last message.
 * Message triggers: FAIL → 401 that echoes the key back; PARTIAL → 401 that echoes only its prefix and suffix (OpenAI style); SLOW → one delta, then waits forever;
 * SILENT → headers, then nothing; FALLBACK → 503 from mock-big only; THINK → a <think> block first; TRUNCATE → stops at the
 * token limit (finish_reason "length"). mock-broken always fails.
 * Given document excerpts (system message), the answer ends with " [1] [9]": a real citation and one out of range.
 * Keyword rewrites for document search (system message with "search keywords") answer with the question, the earlier user turns
 * and a synonym ("impollinatori" → "bombi"); they are recorded with `rewrite: true` and the fenced `user` text, so chat assertions skip them.
 * Research requests are recorded with `research: true`. Conoscenza Ultra's gap analysis asks for "api", then "bombi", then nothing. The claim check (ADR 017) quotes source 1 truly and once falsely, and reports a conflict 1 vs 2. JSON steps: a follow-up plan → one query "api"; deep angles → two
 * angles ("api", "bombi"); the review → one gap query and one conflict; extract → the first line of each page as its fact
 * (pages saying OFFTOPIC are not relevant). Answers (fast) and reports (deep) stream Markdown: after 1 s a heading, after
 * 1 s more the text citing [1] and an unknown [7]; the deep report also states a number no source has (99) and ends with
 * its analysis after the mark.
 */
export async function startMockProvider() {
  const requests: { authorization?: string; model?: string; system?: string; rewrite?: boolean; research?: boolean; course?: boolean; user?: string }[] = []
  const server = createServer((req, res) => {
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
        res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify(json) } }] })}\n\ndata: [DONE]\n\n`)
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
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    requests,
    close: () => {
      server.closeAllConnections()
      return new Promise((resolve) => server.close(resolve))
    }
  }
}

/** The settings row of one model. */
export const modelRow = (win: Page, name: string) =>
  win.getByRole('row').filter({ has: win.getByRole('rowheader', { name, exact: true }) })

/** Adds the fake through the settings UI (Italian), enables `mock-model`, waits for its check and returns to the chat. */
export async function addMockProvider(win: Page, url: string, key?: string) {
  await win.getByRole('button', { name: it['settings.open'], exact: true }).click()
  const form = win.getByRole('form', { name: it['provider.add'] })
  await form.getByLabel(it['provider.preset']).selectOption({ label: it['provider.custom'] })
  await form.getByLabel(it['provider.name']).fill('Mock')
  await form.getByLabel(it['provider.endpoint']).fill(url)
  if (key) await form.getByLabel(it['provider.keyOptional']).fill(key)
  await form.getByRole('button', { name: it['provider.add'] }).click()
  const enable = win.getByRole('article', { name: 'Mock' }).getByRole('checkbox', { name: `${it['models.enabled']}: mock-model` })
  await enable.click() // not check(): the box turns checked only after main confirms
  await expect(enable).toBeChecked()
  await expect(modelRow(win, 'mock-model').getByText(it['models.ok'], { exact: true })).toBeVisible() // enabling runs the check
  await win.getByRole('button', { name: it['settings.back'] }).click()
}
