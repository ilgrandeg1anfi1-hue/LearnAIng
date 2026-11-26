// Interactive lessons (ADR 019). Two kinds of model output, both validated here before anything is saved:
// 1. the lesson plan: JSON with the steps the model chose (explanation, example, chart, quiz, or an interactive step);
// 2. for each interactive step, a mini-app: an HTML fragment with its script, written from the step's brief.
// The app draws text, charts and quizzes itself (ui.tsx); a mini-app runs only inside the sandboxed frame served by the
// learnaing-app:// protocol (index.ts) in the document built by `appDocument`: no network, no storage, no parent DOM,
// postMessage with a fixed schema (src/shared/miniapp.ts) through the bridge below.
import type { Phase } from '../shared/router'
import { toChart, toExercise } from '../shared/blocks'
import { appKinds, isAppStep, levels, type AppKind, type Lesson, type Level, type QuizAnswer, type Step } from '../shared/lesson'
import { STATE_MAX, type AppProgress } from '../shared/miniapp'
import { stripThinking } from '../shared/reply'
import type { ChatMessage } from './providers'
import { askJson, languageRule, pool, type Progress } from './research'
import { CHART_FORMAT } from './task'

export type LearnDeps = {
  /** `json`: JSON mode for the plan; plain text for a mini-app's HTML. */
  ask: (phase: Phase, messages: ChatMessage[], json: boolean) => Promise<string>
  progress: (p: Progress) => void
  signal: AbortSignal
  /** The course of a topic's chat (study.ts), if any. */
  context?: string
}

const STEPS_MIN = 2
const STEPS_MAX = 12
const APPS_MAX = 3
const TITLE_MAX = 200
const GOAL_MAX = 500
const TEXT_MAX = 6_000
const BRIEF_MAX = 2_000
const CHOICE_MAX = 600
/** A mini-app's HTML: about 400 lines of code is plenty for one simulation; past this it is not kept. */
export const HTML_MAX = 120_000
/** Earlier turns of the chat sent with the plan request, for context. */
const HISTORY_TURNS = 6
/** Mistakes of the last lesson named in the next one's request. */
const MISTAKES_MAX = 6

const LEVEL: Record<Level, string> = {
  1: 'beginner: everyday words, one idea per step, small round numbers, an analogy for every abstract idea',
  2: 'intermediate: the standard school or first-year university treatment, with formulas and their meaning',
  3: 'advanced: rigorous and general, harder problems, limits of the model, links to related topics'
}

const PLAN = [
  'You design one interactive lesson for a study app. Reply with only a JSON object:',
  '{"title":"…","goal":"what the student will be able to do after it, one sentence","steps":[…]}',
  'Steps, 3 to 10, each one of:',
  '{"kind":"explain","title":"…","text":"…"}: theory, built up step by step from what the student already knows;',
  '{"kind":"example","title":"…","text":"…"}: a worked example with realistic values;',
  '{"kind":"chart","title":"…","text":"what to notice","chart":{…}}: a chart in the chart JSON described below;',
  '{"kind":"quiz","title":"…","question":"…","choices":[{"text":"…","correct":false,"feedback":"why it is wrong: the misconception behind this choice"},…],"hint":"…","solution":"the worked solution"}: 2 to 6 choices, exactly one correct, feedback on every wrong one;',
  '{"kind":"simulation" or "diagram" or "practice","title":"…","text":"the theory to read with it","brief":"…"}: an interactive mini-app the app builds from the brief.',
  '  simulation: a system the student changes with sliders or buttons and watches respond; the brief states the parameters with ranges and units, the formulas, and what the student should notice;',
  '  diagram: an interactive diagram of a structure or a process; the brief states the parts, how they connect, and what selecting each part explains;',
  '  practice: an exercise generator that checks answers; the brief states the kind of exercises, how difficulty grows, and the typical mistakes to explain.',
  'Choose the kinds that make this topic clearer. Use an interactive step only where changing something or practising builds understanding that text cannot: dynamic systems, the effect of parameters, processes, skills that need practice. Otherwise use explanations, examples, charts and quizzes. At most 3 interactive steps; none is fine.',
  'Alternate theory and practice: an explanation before each interactive step, and a quiz after each key idea.',
  'Text fields are Markdown; formulas in LaTeX ($...$ inline, $$...$$ on their own line), with every backslash written twice as JSON requires (\\\\frac). No HTML.',
  CHART_FORMAT
].join('\n')

/** The request for a lesson plan: the chat so far for context, the level, and what the student got wrong last time. */
export function planMessages(question: string, history: ChatMessage[], level: Level, mistakes: string[], context = ''): ChatMessage[] {
  const missed = mistakes.length
    ? `\n\nIn the previous lesson the student got these wrong. Start by revisiting them with a new explanation and a new quiz:\n${mistakes.map((m) => `- ${m}`).join('\n')}`
    : ''
  return [
    { role: 'system', content: [PLAN, `Level of this lesson: ${level}, ${LEVEL[level]}.`, context, languageRule(question)].filter(Boolean).join('\n\n') },
    ...history.slice(-HISTORY_TURNS),
    { role: 'user', content: `${question}${missed}` }
  ]
}

const APP = [
  'You write one self-contained interactive mini-app for a study app: an HTML fragment with <style>, the markup and one <script>. Reply with only the fragment, in one ```html block.',
  'It runs in a sandboxed frame with no network and no storage: no external files, fonts, images or CDNs; no fetch, XMLHttpRequest or WebSocket; no localStorage, sessionStorage, IndexedDB or cookies; no eval or new Function; no window.open, alert, confirm or prompt; no forms that submit.',
  'Available: Chart.js 4 as the global `Chart` (charts that update live with chart.update()), SVG and canvas.',
  'The page already sets the font, styles for buttons, inputs and range sliders, and colors as CSS variables that follow light and dark mode: --bg --fg --muted --accent --border --ok --bad --s1 --s2 --s3 --s4 (series). Use them, never fixed colors. Fill the width (at least 300px wide); never use vh units or a height over 700px.',
  'The bridge to the app, the only way to talk to it:',
  '- LearnAIng.ready((state, info) => { … }): call it once at start and build the app inside it; state is what you saved last time (null the first time), info is {level: 1|2|3, lang: "it"|"en"}; restore the student\'s work from state;',
  '- LearnAIng.save(state): save a small JSON object (slider values, score, current difficulty) whenever the student changes something;',
  '- LearnAIng.result(correct): call it every time an answer of the student is checked, with true or false.',
  'Accessibility: every control has a visible label (with units); everything works with the keyboard; feedback is written in an element with aria-live="polite".',
  'simulation: sliders or buttons for the parameters with their values shown; the picture and the key quantities (as numbers too) update live.',
  'diagram: SVG; selecting a part (click, or Tab and Enter) shows its explanation next to the diagram.',
  'practice: generate exercises in code with random values; check the answer the student types or picks; on a wrong answer explain the specific mistake and show the right method; make the next exercise harder after two right answers in a row and easier after a wrong one, starting from info.level; call LearnAIng.result after every check and LearnAIng.save with the score and difficulty.',
  'Keep it under 400 lines.'
].join('\n')

export function appMessages(lesson: { title: string }, step: { kind: AppKind; title: string; text: string; brief: string }, level: Level, question: string): ChatMessage[] {
  return [
    { role: 'system', content: [APP, languageRule(question)].join('\n\n') },
    {
      role: 'user',
      content: `Lesson: ${lesson.title}\nLevel: ${level}, ${LEVEL[level]}\nKind of mini-app: ${step.kind}\nTitle: ${step.title}\n\nWhat it must do:\n${step.brief}\n\nThe theory the student reads with it:\n${step.text}`
    }
  ]
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
// JSON.parse turns a LaTeX "\frac" the model forgot to double into a form feed + "rac" (and \b, \t, \r likewise):
// put the backslash back. shortcut: "\n" before a letter (\nabla, \neq) cannot be told from a real newline, so it stays.
const repair = (s: string) => s.replace(/\f/g, '\\f').replaceAll('\b', '\\b').replace(/\t(?=[a-z])/g, '\\t').replace(/\r(?=[a-z])/g, '\\r')
const text = (v: unknown, max: number) => (typeof v === 'string' ? repair(v).trim().slice(0, max) : '')

/** One step of the model's plan → a valid step (an app step still without its HTML), or undefined to drop it. */
function toStep(v: unknown): Step | undefined {
  if (!isRecord(v)) return undefined
  const title = text(v.title, TITLE_MAX)
  const body = text(v.text, TEXT_MAX)
  if (v.kind === 'explain' || v.kind === 'example') return body ? { kind: v.kind, title, text: body } : undefined
  if (v.kind === 'chart') {
    // Validated like a ```chart block of an answer; a broken chart keeps its text as an explanation.
    const chart = isRecord(v.chart) && toChart(JSON.stringify(v.chart)) ? v.chart : undefined
    return chart ? { kind: 'chart', title, text: body, chart } : body ? { kind: 'explain', title, text: body } : undefined
  }
  if (v.kind === 'quiz') {
    const choices = (Array.isArray(v.choices) ? v.choices : []).filter(isRecord)
    // Same rules as an ```exercise block: a question, 2 to 8 options, exactly one right.
    const lines = choices.map((c) => `- [${c.correct === true ? 'x' : ' '}] ${text(c.text, CHOICE_MAX).replace(/\n/g, ' ')}`)
    const question = text(v.question, TEXT_MAX)
    const solution = text(v.solution, TEXT_MAX)
    if (!question || !toExercise(`${question}\n${lines.join('\n')}\n> ${solution || '-'}`)) return undefined
    return {
      kind: 'quiz',
      title,
      question,
      choices: choices.map((c) => ({ text: text(c.text, CHOICE_MAX), correct: c.correct === true, feedback: c.correct === true ? '' : text(c.feedback, CHOICE_MAX) })),
      hint: text(v.hint, TEXT_MAX),
      solution
    }
  }
  if ((appKinds as readonly unknown[]).includes(v.kind)) {
    const brief = text(v.brief, BRIEF_MAX)
    return brief ? { kind: v.kind as AppKind, title: title || brief.slice(0, 60), text: body, brief, html: '' } : undefined
  }
  return undefined
}

/** The model's lesson plan → title, goal and valid steps (interactive ones beyond the first 3 dropped), or undefined. */
export function toPlan(v: unknown): Pick<Lesson, 'title' | 'goal' | 'steps'> | undefined {
  if (!isRecord(v) || !Array.isArray(v.steps)) return undefined
  const title = text(v.title, TITLE_MAX)
  let apps = 0
  const steps = v.steps
    .slice(0, STEPS_MAX)
    .map(toStep)
    // A new quiz must say why each wrong option is wrong (ADR 019); lessons saved before this rule still load (toLesson).
    .filter((s) => s?.kind !== 'quiz' || s.choices.every((c) => c.correct || c.feedback))
    .filter((s): s is Step => s !== undefined && (!isAppStep(s) || ++apps <= APPS_MAX))
  if (!title || steps.length < STEPS_MIN) return undefined
  return { title, goal: text(v.goal, GOAL_MAX), steps }
}

/** A mini-app reply → its HTML fragment (the ```html block if there is one), or undefined if empty or too big. */
export function toAppHtml(reply: string): string | undefined {
  const answer = stripThinking(reply)
  const fenced = /```(?:html)?[^\n]*\n([\s\S]*?)\n?```/i.exec(answer)
  if (!fenced && answer.includes('```')) return undefined // cut off inside its block: the script would be half there
  const html = (fenced ? fenced[1] : answer).trim()
  return html.includes('<') && html.length <= HTML_MAX ? html : undefined
}

/**
 * Plans the lesson, then writes its mini-apps in parallel. A mini-app that cannot be written (model error, invalid
 * reply twice) leaves its step as an explanation and counts in `missing`: one broken app does not cost the lesson.
 * Undefined when the plan itself is not valid after one retry. A stop (signal) ends everything at once.
 */
export async function lesson(question: string, history: ChatMessage[], level: Level, mistakes: string[], deps: LearnDeps): Promise<Lesson | undefined> {
  deps.progress({ stage: 'lesson', round: 0, done: 0, total: 1 })
  const plan = await askJson({ ask: (phase, messages) => deps.ask(phase, messages, true) }, 'synthesize', planMessages(question, history, level, mistakes, deps.context), toPlan)
  if (!plan) return undefined
  const apps = plan.steps.filter(isAppStep)
  let done = 0
  if (apps.length) deps.progress({ stage: 'apps', round: 0, done: 0, total: apps.length })
  const html = await pool(apps, APPS_MAX, async (step) => {
    try {
      for (const retry of [false, true]) {
        const messages = appMessages(plan, step, level, question)
        const asked = retry ? [...messages, { role: 'user' as const, content: 'Your reply had no usable HTML fragment. Reply again with only the ```html block.' }] : messages
        const found = toAppHtml(await deps.ask('synthesize', asked, false))
        if (found) return found
      }
      return undefined
    } catch (e) {
      if (deps.signal.aborted) throw e
      return undefined
    } finally {
      deps.progress({ stage: 'apps', round: 0, done: Math.min(++done, apps.length - 1), total: apps.length })
    }
  })
  let missing = 0
  let at = 0
  const steps = plan.steps.map((s): Step => {
    if (!isAppStep(s)) return s
    const h = html[at++]
    if (h) return { ...s, html: h }
    missing++
    return { kind: 'explain', title: s.title, text: s.text || s.brief }
  })
  return { ...plan, level, steps, missing }
}

/**
 * The lesson as Markdown: the saved text of the answer, sent back with the history (so follow-ups know what was taught)
 * and copied by "save to notes". Quiz answers and mini-app code are not in it.
 */
export function toMarkdown(l: Lesson, labels: { goal: string; interactive: string; quiz: string }): string {
  const parts = [`# ${l.title}`, l.goal && `*${labels.goal}:* ${l.goal}`]
  for (const s of l.steps) {
    parts.push(`## ${s.title || labels.quiz}`)
    if (s.kind === 'quiz') parts.push(s.question, s.choices.map((c) => `- ${c.text}`).join('\n'))
    else if (isAppStep(s)) parts.push(s.text, `> ${labels.interactive}: ${s.brief}`)
    else parts.push(s.text)
  }
  return parts.filter(Boolean).join('\n\n')
}

/** What the student got wrong in a lesson, in a few lines for the next lesson's request (ADR 019, adaptive difficulty). */
export function mistakes(l: Lesson, answers: QuizAnswer[], progress: AppProgress[]): string[] {
  const out: string[] = []
  const cut = (s: string) => (s.length > 200 ? `${s.slice(0, 199)}…` : s)
  l.steps.forEach((s, i) => {
    if (s.kind === 'quiz') {
      const a = answers.find((x) => x.block === i)
      const right = s.choices.find((c) => c.correct)?.text ?? ''
      if (a?.choice === -1) out.push(`"${cut(s.question)}": asked for the solution (right answer: ${cut(right)})`)
      else if (a && !s.choices[a.choice]?.correct) out.push(`"${cut(s.question)}": answered ${cut(s.choices[a.choice]?.text ?? '?')} instead of ${cut(right)}`)
    } else if (isAppStep(s)) {
      const p = progress.find((x) => x.step === i)
      if (p && p.wrong > p.right) out.push(`"${cut(s.title)}" (interactive): ${p.wrong} wrong out of ${p.right + p.wrong}`)
    }
  })
  return out.slice(0, MISTAKES_MAX)
}

/** A lesson read back from the database: only the shape the app wrote; anything else reads as no lesson. */
export function toLesson(v: unknown): Lesson | null {
  if (!isRecord(v) || !levels.includes(v.level as Level) || typeof v.title !== 'string' || typeof v.goal !== 'string' || !Number.isInteger(v.missing) || !Array.isArray(v.steps)) return null
  const steps = v.steps.map((s) => {
    const step = toStep(s)
    if (!step || !isAppStep(step)) return step
    const html = (s as Record<string, unknown>).html
    return typeof html === 'string' && html && html.length <= HTML_MAX ? { ...step, html } : undefined
  })
  if (steps.some((s) => s === undefined)) return null
  return { title: v.title, goal: v.goal, level: v.level as Level, steps: steps as Step[], missing: v.missing as number }
}

// --- The mini-app document (served by the learnaing-app:// protocol, index.ts). ---

/** The CSP of every mini-app (also sent as a header): inline code and our two scripts only; nothing can be fetched or framed. */
export const APP_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' learnaing-app://lib/",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
  "connect-src 'none'",
  "media-src 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "child-src 'none'",
  "worker-src 'none'",
  "manifest-src 'none'",
  "form-action 'none'",
  "base-uri 'none'"
].join('; ')

const BASE_CSS = `:root{color-scheme:light dark;--bg:light-dark(#fff,#1c1c1e);--fg:light-dark(#1d1d1f,#f5f5f7);--muted:light-dark(#636368,#a1a1a6);--accent:light-dark(#1d5fd1,#6ea4ff);--border:light-dark(#c7c7cc,#48484a);--ok:light-dark(#116329,#4ac26b);--bad:light-dark(#9c000e,#ff8f87);--s1:light-dark(#2a78d6,#3987e5);--s2:light-dark(#eb6834,#d95926);--s3:light-dark(#1baf7a,#199e70);--s4:light-dark(#eda100,#c98500)}
html,body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 'Segoe UI',system-ui,sans-serif}
body{padding:12px}
button{font:inherit;color:var(--fg);background:transparent;border:1px solid var(--border);border-radius:8px;padding:6px 12px;cursor:pointer}
button:hover{border-color:var(--accent)}
input,select,textarea{font:inherit;color:var(--fg);background:var(--bg);border:1px solid var(--border);border-radius:6px;padding:4px 8px}
input[type=range]{accent-color:var(--accent);padding:0;border:0}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
svg text{fill:var(--fg)}
canvas,svg{max-width:100%}`

/** The page around a mini-app's HTML: CSP first (the app's own markup comes after and cannot loosen it), then our scripts. */
export function appDocument(html: string, lang: 'it' | 'en'): string {
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${APP_CSP}"><meta name="color-scheme" content="light dark"><style>${BASE_CSS}</style><script src="learnaing-app://lib/chart.js"></script><script src="learnaing-app://lib/bridge.js"></script></head><body>\n${html}\n</body></html>`
}

/**
 * Runs first in every mini-app: `LearnAIng.ready/save/result`, the size of the page for the frame, Chart.js colors that
 * follow the theme. It only ever posts the shapes of src/shared/miniapp.ts to the parent; the parent checks them anyway.
 */
export const BRIDGE = `(() => {
  'use strict'
  const post = (m) => parent.postMessage(Object.assign({ v: 1 }, m), '*')
  let info = null
  let pending = null
  let timer = 0
  const start = (cb) => {
    let state = null
    try { state = info.state === null ? null : JSON.parse(info.state) } catch (e) { state = null }
    try { cb(state, { level: info.level, lang: info.lang }) } catch (e) { console.error(e) }
  }
  addEventListener('message', (e) => {
    const d = e.data
    if (e.source !== parent || info || !d || d.v !== 1 || d.type !== 'init') return
    info = { state: typeof d.state === 'string' ? d.state : null, level: d.level, lang: d.lang }
    if (pending) start(pending)
  })
  if (window.Chart) {
    const dark = matchMedia('(prefers-color-scheme: dark)').matches
    Chart.defaults.color = dark ? '#f5f5f7' : '#1d1d1f'
    Chart.defaults.borderColor = dark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.12)'
    Chart.defaults.font.family = "'Segoe UI', system-ui, sans-serif"
  }
  Object.defineProperty(window, 'LearnAIng', {
    value: Object.freeze({
      ready(cb) { if (typeof cb !== 'function') return; if (info) start(cb); else pending = cb },
      save(state) {
        let text
        try { text = JSON.stringify(state) } catch (e) { return }
        if (typeof text !== 'string' || text.length > ${STATE_MAX}) return
        clearTimeout(timer)
        timer = setTimeout(() => post({ type: 'state', state: text }), 250)
      },
      result(correct) { post({ type: 'result', correct: correct === true }) }
    })
  })
  const size = () => post({ type: 'resize', height: Math.ceil(document.documentElement.getBoundingClientRect().height) })
  new ResizeObserver(size).observe(document.documentElement)
  addEventListener('DOMContentLoaded', () => post({ type: 'ready' }))
})()
`

/** A learnaing-app:// URL → what to serve: one of our two scripts, or step `step` of the lesson saved with message `id`. */
export function appRoute(url: string): { lib: 'chart.js' | 'bridge.js' } | { message: number; step: number } | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (u.protocol !== 'learnaing-app:' || u.search || u.hash || u.username || u.password || u.port) return null
  if (u.host === 'lib' && (u.pathname === '/chart.js' || u.pathname === '/bridge.js')) return { lib: u.pathname.slice(1) as 'chart.js' | 'bridge.js' }
  const m = /^\/([1-9]\d{0,15})\/(\d{1,2})$/.exec(u.pathname)
  return u.host === 'lesson' && m ? { message: Number(m[1]), step: Number(m[2]) } : null
}

