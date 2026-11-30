import { describe, expect, it } from 'vitest'
import { nextLevel, outcomes, type Lesson } from '../shared/lesson'
import { APP_CSP, appDocument, appRoute, BRIDGE, HTML_MAX, lesson, mistakes, planMessages, toAppHtml, toLesson, toMarkdown, toPlan } from './learn'
import type { Progress } from './research'

const quiz = {
  kind: 'quiz',
  title: 'Verifica',
  question: 'Quanto vale $\\frac{1}{2} + \\frac{1}{4}$?',
  choices: [
    { text: '2/6', correct: false, feedback: 'Hai sommato numeratori e denominatori.' },
    { text: '3/4', correct: true, feedback: 'ignored on the right one' }
  ],
  hint: 'Stesso denominatore.',
  solution: '2/4 + 1/4 = 3/4'
}
const plan = {
  title: 'Le frazioni',
  goal: 'Sommare frazioni.',
  steps: [
    { kind: 'explain', title: 'Idea', text: 'Una frazione è una parte.' },
    { kind: 'simulation', title: 'Torta', text: 'Muovi il cursore.', brief: 'Una torta divisa in n fette, n da 2 a 12.' },
    quiz,
    { kind: 'practice', title: 'Allenati', text: 'Somme.', brief: 'Somme di frazioni con correzione.' },
    { kind: 'chart', title: 'Grafico', text: 'La curva.', chart: { type: 'function', functions: [{ expr: '1/x' }], domain: [1, 10] } }
  ]
}

describe('toPlan: the model’s lesson plan, validated', () => {
  it('keeps valid steps and fills nothing in', () => {
    const p = toPlan(plan)!
    expect(p.title).toBe('Le frazioni')
    expect(p.steps.map((s) => s.kind)).toEqual(['explain', 'simulation', 'quiz', 'practice', 'chart'])
    const q = p.steps[2]
    expect(q.kind === 'quiz' && q.choices.map((c) => c.feedback)).toEqual(['Hai sommato numeratori e denominatori.', ''])
    expect(p.steps[1]).toMatchObject({ kind: 'simulation', html: '' })
  })

  it('drops broken steps: unknown kinds, quizzes with zero or two right answers, apps without a brief', () => {
    const p = toPlan({
      ...plan,
      steps: [
        ...plan.steps,
        { kind: 'html', text: '<script>alert(1)</script>' },
        { ...quiz, choices: [{ text: 'a', correct: true }, { text: 'b', correct: true }] },
        { ...quiz, choices: [{ text: 'a' }, { text: 'b' }] },
        { ...quiz, choices: ['a', null, { text: 'b', correct: true }] },
        // QA #70: ADR 019 promises the reason behind every wrong option.
        { ...quiz, choices: [{ text: 'a', correct: false }, { text: 'b', correct: true }] },
        { ...quiz, choices: [{ text: 'a', correct: false, feedback: '  ' }, { text: 'b', correct: true }] },
        { kind: 'diagram', title: 'D', text: 'x' },
        null
      ]
    })!
    expect(p.steps).toHaveLength(5)
  })

  it('a broken chart keeps its text as an explanation; at most 3 interactive steps', () => {
    const steps = [
      { kind: 'chart', title: 'G', text: 'testo', chart: { type: 'function', functions: [{ expr: 'constructor' }] } },
      ...Array.from({ length: 5 }, (_, i) => ({ kind: 'diagram', title: `D${i}`, text: 't', brief: 'b' }))
    ]
    const p = toPlan({ title: 'T', steps })!
    expect(p.steps[0]).toEqual({ kind: 'explain', title: 'G', text: 'testo' })
    expect(p.steps.filter((s) => s.kind === 'diagram')).toHaveLength(3)
  })

  it('needs a title and two steps', () => {
    expect(toPlan({ steps: plan.steps })).toBeUndefined()
    expect(toPlan({ title: 'T', steps: [plan.steps[0]] })).toBeUndefined()
    expect(toPlan({ title: 'T', steps: 'x' })).toBeUndefined()
    expect(toPlan(null)).toBeUndefined()
  })

  it('puts back LaTeX backslashes that JSON turned into control characters', () => {
    // "\frac" and "\theta" written with one backslash parse as a form feed and a tab.
    const p = toPlan(JSON.parse('{"title":"T","steps":[{"kind":"explain","title":"a","text":"$\\frac{1}{2}$ e $\\theta$"},{"kind":"explain","title":"b","text":"x"}]}'))!
    expect(p.steps[0].kind === 'explain' && p.steps[0].text).toBe('$\\frac{1}{2}$ e $\\theta$')
  })
})

describe('toAppHtml: the mini-app reply', () => {
  it('takes the html block, or the whole reply, without the model’s reasoning', () => {
    expect(toAppHtml('Ecco:\n```html\n<div id="a"></div>\n<script>go()</script>\n```\nFine.')).toBe('<div id="a"></div>\n<script>go()</script>')
    expect(toAppHtml('<think>prima penso</think><svg></svg>')).toBe('<svg></svg>')
  })

  it('refuses empty, text-only or oversized replies', () => {
    expect(toAppHtml('')).toBeUndefined()
    expect(toAppHtml('Non posso farlo.')).toBeUndefined()
    expect(toAppHtml('```html\n<div></div>\n<script>let a = ')).toBeUndefined() // cut off at the token limit
    expect(toAppHtml(`<div>${'a'.repeat(HTML_MAX)}</div>`)).toBeUndefined()
  })
})

/** A fake model: the plan as JSON, then each mini-app by its title (FAIL → error, BAD → no HTML). */
function fakeAsk(p: unknown, calls: string[] = []) {
  return async (_phase: string, messages: { role: string; content: string }[], json: boolean) => {
    const system = messages[0].content
    if (system.startsWith('You design one interactive lesson')) {
      expect(json).toBe(true)
      calls.push('plan')
      return JSON.stringify(p)
    }
    expect(json).toBe(false) // HTML, not JSON mode
    const title = /Title: (.*)/.exec(messages[1].content)![1]
    calls.push(title)
    if (title === 'FAIL') throw new Error('model down')
    if (title === 'BAD') return 'nessun html'
    return '```html\n<p>app ' + title + '</p>\n```'
  }
}

const deps = (ask: ReturnType<typeof fakeAsk>, progress: Progress[] = [], signal = new AbortController().signal) => ({ ask, progress: (p: Progress) => progress.push(p), signal })

describe('lesson: plan, then mini-apps in parallel', () => {
  it('builds every mini-app and reports progress', async () => {
    const progress: Progress[] = []
    const l = (await lesson('Insegnami le frazioni', [], 2, [], deps(fakeAsk(plan), progress)))!
    expect(l.level).toBe(2)
    expect(l.missing).toBe(0)
    expect(l.steps[1]).toMatchObject({ kind: 'simulation', html: '<p>app Torta</p>' })
    expect(l.steps[3]).toMatchObject({ kind: 'practice', html: '<p>app Allenati</p>' })
    expect(progress.map((p) => p.stage)).toEqual(['lesson', 'apps', 'apps', 'apps'])
  })

  it('a mini-app that fails becomes its explanation; an invalid reply is asked again once', async () => {
    const calls: string[] = []
    const p = { ...plan, steps: [plan.steps[0], { ...plan.steps[1], title: 'FAIL' }, { ...plan.steps[3], title: 'BAD' }] }
    const l = (await lesson('x', [], 1, [], deps(fakeAsk(p, calls))))!
    expect(l.missing).toBe(2)
    expect(l.steps.map((s) => s.kind)).toEqual(['explain', 'explain', 'explain'])
    expect(l.steps[1]).toEqual({ kind: 'explain', title: 'FAIL', text: 'Muovi il cursore.' })
    expect(calls.filter((c) => c === 'BAD')).toHaveLength(2)
    expect(calls.filter((c) => c === 'FAIL')).toHaveLength(1) // a model error is not retried here (the asker already tried other models)
  })

  it('an invalid plan, twice, is no lesson', async () => {
    const calls: string[] = []
    expect(await lesson('x', [], 2, [], deps(fakeAsk({ nope: 1 }, calls)))).toBeUndefined()
    expect(calls).toEqual(['plan', 'plan'])
  })

  it('a stop ends it: no mini-app is kept and the error goes up', async () => {
    const controller = new AbortController()
    const ask = async (_phase: string, messages: { role: string; content: string }[]) => {
      if (messages[0].content.startsWith('You design')) return JSON.stringify(plan)
      controller.abort()
      throw new Error('aborted')
    }
    await expect(lesson('x', [], 2, [], deps(ask, [], controller.signal))).rejects.toThrow('aborted')
  })

  it('the request carries the level and the last mistakes', () => {
    const [system, user] = [planMessages('Spiegami', [], 3, ['"Q": answered 2/6'])[0].content, planMessages('Spiegami', [], 3, ['"Q": answered 2/6']).at(-1)!.content]
    expect(system).toContain('Level of this lesson: 3, advanced')
    expect(user).toContain('the student got these wrong')
    expect(user).toContain('"Q": answered 2/6')
    expect(planMessages('Spiegami', [], 1, []).at(-1)!.content).toBe('Spiegami')
  })
})

describe('adaptive difficulty', () => {
  const saved = async () => (await lesson('x', [], 2, [], deps(fakeAsk(plan))))!

  it('nextLevel: up from 80% right, down under 50%, same in between or with too few checks', () => {
    expect(nextLevel(2, [true, true, true, true, false])).toBe(3)
    expect(nextLevel(3, [true, true])).toBe(3)
    expect(nextLevel(2, [true, false, false])).toBe(1)
    expect(nextLevel(1, [false, false])).toBe(1)
    expect(nextLevel(2, [true, false])).toBe(2)
    expect(nextLevel(2, [false])).toBe(2)
    expect(nextLevel(2, [])).toBe(2)
  })

  it('outcomes: quiz answers (a shown solution is wrong) and the mini-apps’ own checks', async () => {
    const l = await saved()
    expect(outcomes(l, [{ block: 2, choice: 1 }], [{ step: 3, state: null, right: 2, wrong: 1 }])).toEqual([true, true, true, false])
    expect(outcomes(l, [{ block: 2, choice: -1 }], [])).toEqual([false])
    expect(outcomes(l, [{ block: 0, choice: 0 }], [])).toEqual([]) // not a quiz step
    // Counts from a damaged or hand-made import: no RangeError (audit 2026-11-30), no huge arrays.
    expect(outcomes(l, [], [{ step: 3, state: null, right: -1, wrong: 1.5 }])).toEqual([])
    expect(outcomes(l, [], [{ step: 3, state: null, right: 1e12, wrong: 0 }])).toHaveLength(1000)
  })

  it('mistakes: what went wrong, for the next lesson', async () => {
    const l = await saved()
    expect(mistakes(l, [{ block: 2, choice: 0 }], [{ step: 3, state: null, right: 1, wrong: 3 }])).toEqual([
      expect.stringContaining('answered 2/6 instead of 3/4'),
      '"Allenati" (interactive): 3 wrong out of 4'
    ])
    expect(mistakes(l, [{ block: 2, choice: -1 }], [])).toEqual([expect.stringContaining('asked for the solution')])
    expect(mistakes(l, [{ block: 2, choice: 1 }], [{ step: 1, state: null, right: 3, wrong: 1 }])).toEqual([])
  })
})

describe('saved lessons', () => {
  it('toLesson reads back what was saved and nothing else', async () => {
    const l = (await lesson('x', [], 2, [], deps(fakeAsk(plan))))!
    expect(toLesson(JSON.parse(JSON.stringify(l)))).toEqual(l)
    const bad: unknown[] = [null, { ...l, level: 4 }, { ...l, steps: [...l.steps, { kind: 'html' }] }, { ...l, steps: l.steps.map((s) => (s.kind === 'simulation' ? { ...s, html: 1 } : s)) }]
    for (const b of bad) expect(toLesson(b)).toBeNull()
    // Saved before the feedback rule of new plans (QA #70): still opens, with its progress.
    const old = { ...l, steps: l.steps.map((s) => (s.kind === 'quiz' ? { ...s, choices: s.choices.map((c) => ({ ...c, feedback: '' })) } : s)) }
    expect(toLesson(JSON.parse(JSON.stringify(old)))).toEqual(old)
  })

  it('toMarkdown: the text kept for the history, without the code', async () => {
    const l: Lesson = (await lesson('x', [], 2, [], deps(fakeAsk(plan))))!
    const md = toMarkdown(l, { goal: 'Obiettivo', interactive: 'Attività interattiva', quiz: 'Verifica' })
    expect(md).toContain('# Le frazioni')
    expect(md).toContain('> Attività interattiva: Una torta divisa in n fette')
    expect(md).toContain('- 3/4')
    expect(md).not.toContain('<p>app')
  })
})

describe('the mini-app document and its routes', () => {
  it('the CSP comes before the app’s markup and allows no network, frames, workers or eval', () => {
    const doc = appDocument('<meta http-equiv="Content-Security-Policy" content="default-src *"><script>x()</script>', 'it')
    expect(doc.indexOf(APP_CSP)).toBeLessThan(doc.indexOf('default-src *'))
    for (const d of ["connect-src 'none'", "frame-src 'none'", "worker-src 'none'", "form-action 'none'", "default-src 'none'"]) expect(APP_CSP).toContain(d)
    expect(APP_CSP).not.toContain('unsafe-eval')
    expect(APP_CSP).not.toMatch(/https?:|\*/)
  })

  it('the bridge only posts the allowed shapes', () => {
    expect([...BRIDGE.matchAll(/type: '(\w+)'/g)].map((m) => m[1]).sort()).toEqual(['ready', 'resize', 'result', 'state'])
  })

  it('appRoute: our two scripts and lesson steps, nothing else', () => {
    expect(appRoute('learnaing-app://lib/chart.js')).toEqual({ lib: 'chart.js' })
    expect(appRoute('learnaing-app://lib/bridge.js')).toEqual({ lib: 'bridge.js' })
    expect(appRoute('learnaing-app://lesson/42/3')).toEqual({ message: 42, step: 3 })
    for (const url of [
      'learnaing-app://lib/../lesson/1/1',
      'learnaing-app://lib/other.js',
      'learnaing-app://lesson/0/1',
      'learnaing-app://lesson/1/1/extra',
      'learnaing-app://lesson/1/1?x=1',
      'learnaing-app://lesson/-1/1',
      'learnaing-app://evil/1/1',
      'https://lib/chart.js',
      'not a url'
    ]) {
      expect(appRoute(url), url).toBeNull()
    }
  })
})

describe('QA 2026-11-23 regressions', () => {
  const explain = { kind: 'explain', title: 'a', text: 'x' }
  const withQuiz = (choices: unknown[]) =>
    toPlan({ title: 't', goal: 'g', steps: [explain, explain, { kind: 'quiz', title: 'q', question: 'Cosa stampa?\n>>> print(2)', choices, solution: 's' }] })?.steps.length

  it("a quiz whose question has a '>' line still needs exactly one right option", () => {
    expect(withQuiz([{ text: '1', correct: false, feedback: 'a' }, { text: '3', correct: false, feedback: 'b' }])).toBe(2)
    expect(withQuiz([{ text: '1', correct: true }, { text: '3', correct: true }])).toBe(2)
    expect(withQuiz([{ text: '1', correct: false, feedback: 'a' }, { text: '2', correct: true }])).toBe(3)
  })

  it('a plan with LaTeX backslashes the model did not double is kept', async () => {
    const reply = String.raw`{"title":"Trig","goal":"g","steps":[{"kind":"explain","title":"a","text":"Sia $\alpha$ e $\sqrt{2}$."},{"kind":"explain","title":"b","text":"$\sum_{i} i$"}]}`
    const l = await lesson('Trigonometria', [], 2, [], deps(async () => reply))
    expect(l?.steps.map((s) => (s.kind === 'explain' ? s.text : ''))).toEqual([String.raw`Sia $\alpha$ e $\sqrt{2}$.`, String.raw`$\sum_{i} i$`])
  })
})
