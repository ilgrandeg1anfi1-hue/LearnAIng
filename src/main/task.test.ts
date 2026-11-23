import { describe, expect, it } from 'vitest'
import { plan, taskPrompt, toTask, type Task, type TaskContext } from './task'
import itLocale from '../shared/locales/it.json'
import enLocale from '../shared/locales/en.json'

const it_ = ['it', itLocale] as const
const en_ = ['en', enLocale] as const

const auto: TaskContext = { mode: 'auto', followUp: false, documents: false, engine: true, year: 2026 }
const of = (q: string, c: Partial<TaskContext> = {}) => plan(q, { ...auto, ...c })

describe('plan: what a request needs', () => {
  it.each([
    ['Che cos’è la fotosintesi?', ['explain', 'science']],
    ['Spiegami come funziona il motore a scoppio', ['explain']],
    ['Calcola la derivata di x^2 sin(x)', ['math']],
    ['Risolvi 3x + 2 = 11', ['math']],
    ['Qual è la legge di Ohm?', ['science']],
    ['Dammi 5 esercizi sulle frazioni', ['math', 'exercise']],
    ['Differenza tra mitosi e meiosi', ['science', 'compare']],
    ['Come si installa Python su Windows?', ['guide']],
    ['Voglio imparare la programmazione da zero', ['learn']],
    ['Quali sono le ultime notizie sulla missione Artemis?', ['research']],
    ['What is the difference between TCP and UDP?', ['explain', 'compare']],
    ['How to set up a Git repository step by step', ['guide']],
    ['Solve the equation x^2 - 4 = 0', ['math']],
    ['Teach me the basics of chemistry', ['science', 'learn']]
  ])('%s → %j', (question, intents) => {
    expect(of(question).intents).toEqual(intents)
  })

  it('mixed requests get every part: explanation, math, exercises and a chart', () => {
    const t = of('Spiegami la derivata di f(x) = x^3, mostrami il grafico e dammi qualche esercizio')
    expect(t.intents).toEqual(['explain', 'math', 'exercise'])
    expect(t).toMatchObject({ web: 'none', steps: true, verify: true, chart: 'yes', exercises: 'yes' })
  })

  it('a comparison of current prices searches the web and may chart the data', () => {
    const t = of("Confronta l'andamento dei prezzi delle auto elettriche nel 2026")
    expect(t.intents).toEqual(['research', 'compare'])
    expect(t).toMatchObject({ web: 'normal', chart: 'maybe', verify: true })
  })

  it('simple requests are quick: no structure, no tools', () => {
    for (const q of ['2+2', 'Capitale della Francia?', 'Traduci "gatto" in inglese', 'In breve: cos’è il DNA?']) {
      expect(of(q)).toMatchObject({ depth: 'quick', web: 'none', chart: 'no', exercises: 'no', steps: false })
    }
    expect(taskPrompt(of('2+2'))).toContain('quick request')
  })

  it('thorough and didactic requests go deep; a lesson ends with check questions', () => {
    expect(of('Spiegami in dettaglio la relatività ristretta').depth).toBe('deep')
    expect(of('Insegnami le basi della probabilità')).toMatchObject({ depth: 'deep', exercises: 'maybe' })
  })

  it('charts only when asked, or when a function or a trend is central', () => {
    expect(of('Che cos’è la fotosintesi?').chart).toBe('no')
    expect(of('Spiegami la storia di Roma').chart).toBe('no')
    expect(of('Studio di funzione di f(x) = x^3 - 3x').chart).toBe('maybe')
    expect(of('Fammi il grafico di sin(x)').chart).toBe('yes')
    expect(of('Plot y = x^2').chart).toBe('yes')
    // "grafica" (graphics) is not a chart
    expect(of('Che scheda grafica comprare per giocare?').chart).toBe('no')
  })

  it('web depth: deep research for reports and sources, none for plain explanations', () => {
    expect(of('Fai una ricerca approfondita sullo stato dell’arte delle batterie allo stato solido').web).toBe('deep')
    expect(of('Cerca le fonti sul riscaldamento globale').web).toBe('normal')
    expect(of('Chi ha vinto le elezioni del 2026 in Brasile?').web).toBe('normal')
    expect(of('Leggi https://example.com/articolo e riassumilo').web).toBe('normal')
    expect(of('Spiegami la seconda guerra mondiale').web).toBe('none')
    // Not searches: "cerca di" (try to), energy "sources", an old year.
    expect(of('Cerca di spiegarmi gli integrali').web).toBe('none')
    expect(of('Quali sono le fonti di energia rinnovabile?').web).toBe('none')
    expect(of('Cosa successe nel 1969 sulla Luna?').web).toBe('none')
  })

  it('a manual mode wins over the guess; the plan still shapes the answer', () => {
    expect(of('Ultime notizie su Marte', { mode: 'chat' }).web).toBe('none')
    expect(of('Che cos’è un integrale?', { mode: 'deep' })).toMatchObject({ web: 'deep', auto: false, intents: ['explain', 'math'] })
    expect(of('Ultime notizie su Marte').auto).toBe(true)
  })

  it('no search engine: the answer comes from the model, and the task says why', () => {
    const t = of('Ultime notizie su Marte', { engine: false })
    expect(t).toMatchObject({ web: 'none', fallback: 'noEngine' })
    expect(taskPrompt(t)).toContain('No web search was possible')
    // Chosen by hand: the research path reports the missing engine itself.
    expect(of('Ultime notizie su Marte', { engine: false, mode: 'normal' })).toMatchObject({ web: 'normal' })
  })

  it('chats with documents stay on them unless the web is asked for outright', () => {
    expect(of('Quali sono le ultime novità nel documento?', { documents: true }).web).toBe('none')
    expect(of('Cerca sul web le ultime novità', { documents: true }).web).toBe('normal')
  })
})

describe('plan: context of the conversation', () => {
  const math = of('Calcola la derivata di x^3')
  const research = of('Quanti abitanti ha la Germania nel 2026?')

  it('a short follow-up keeps the subject of the last answer', () => {
    const t = of('e il suo grafico?', { followUp: true, previous: math })
    expect(t.intents).toContain('math')
    expect(t.chart).toBe('yes')
    expect(of('e la derivata seconda?', { followUp: true, previous: math })).toMatchObject({ steps: true, verify: true })
  })

  it('a follow-up of a web answer searches again; a study action on it does not', () => {
    expect(of('e in Francia?', { followUp: true, previous: research }).web).toBe('normal')
    expect(of('Rispiegalo in modo più semplice', { followUp: true, previous: research })).toMatchObject({ web: 'none', simple: true })
    expect(of('Creami 3 esercizi graduati sull’ultimo argomento', { followUp: true, previous: research })).toMatchObject({ web: 'none', exercises: 'yes' })
  })

  it('a new subject does not inherit the old one', () => {
    expect(of('Spiegami la fotosintesi', { followUp: true, previous: math }).intents).toEqual(['explain', 'science'])
    expect(of('Spiegami la fotosintesi', { followUp: false, previous: math }).intents).toEqual(['explain', 'science'])
  })
})

describe('plan: interactive lessons (ADR 019)', () => {
  it.each([
    'Simula il moto di un proiettile',
    'Fammi una simulazione del pendolo',
    'Voglio una lezione interattiva sulle frazioni',
    'Insegnami le derivate',
    'Teach me the basics of chemistry',
    'Interactive simulation of a spring'
  ])('%s → a lesson', (q) => {
    expect(of(q)).toMatchObject({ lesson: true, web: 'none' })
    expect(of(q, { mode: 'chat' }).lesson).toBe(true)
  })

  it.each(['Voglio imparare la programmazione da zero', 'Che cos’è la fotosintesi?', 'Calcola la derivata di x^3', 'Un gesto simultaneo', 'Sa dissimulare bene', '2 + 3 * 4'])('%s → an answer, not a lesson', (q) => {
    expect(of(q).lesson).toBeUndefined()
  })

  it('never with the web, a research mode or the chat documents', () => {
    expect(of('Lezione interattiva sui prezzi delle case nel 2026')).toMatchObject({ web: 'normal' })
    expect(of('Lezione interattiva sui prezzi delle case nel 2026').lesson).toBeUndefined()
    expect(of('Simula un pendolo', { mode: 'normal' }).lesson).toBeUndefined()
    expect(of('Simula un pendolo', { documents: true }).lesson).toBeUndefined()
  })

  it.each([it_, en_])('the lesson buttons start a lesson even after a web answer (%s)', (_, l) => {
    const previous = of('Ultime notizie sulle equazioni differenziali')
    for (const prompt of [l['study.lessonPrompt'], l['lesson.nextPrompt']]) expect(of(prompt, { followUp: true, previous })).toMatchObject({ lesson: true, web: 'none' })
  })

  it('is kept when read back; a malformed flag drops the task', () => {
    const t = of('Simula un pendolo')
    expect(toTask(JSON.parse(JSON.stringify(t)))).toEqual(t)
    expect(toTask({ ...t, lesson: 'yes' })).toBeNull()
  })
})

describe('toTask: tasks read back from the database', () => {
  it('keeps a valid task and drops anything malformed', () => {
    const t = of('Calcola 3 * (2 + x) per x = 4')
    expect(toTask(JSON.parse(JSON.stringify(t)))).toEqual(t)
    const withFallback: Task = { ...t, fallback: 'searchFailed' }
    expect(toTask(withFallback)).toEqual(withFallback)
    for (const bad of [null, 'x', [], { ...t, intents: ['nope'] }, { ...t, depth: 'max' }, { ...t, web: 'ultra' }, { ...t, chart: true }, { ...t, steps: 1 }, { ...t, fallback: 'other' }]) {
      expect(toTask(bad)).toBeNull()
    }
  })
})

describe('taskPrompt: how the answer is built', () => {
  it('offers the chart and exercise formats only when the task needs them', () => {
    expect(taskPrompt(of('Che cos’è la fotosintesi?'))).not.toMatch(/```chart|```exercise/)
    expect(taskPrompt(of('Fammi il grafico di sin(x)'))).toContain('```chart')
    expect(taskPrompt(of('Dammi 3 esercizi sulle equazioni'))).toContain('```exercise')
  })

  it('a web answer gets the structure but not the chat length or the self-check (the code checks its numbers)', () => {
    const prompt = taskPrompt(of('Confronta i prezzi delle GPU nel 2026'))
    expect(prompt).toContain('Comparison:')
    expect(prompt).not.toContain('Check:')
    expect(prompt).not.toContain('quick request')
  })

  it('math gets steps and a check; science gets laws and units', () => {
    expect(taskPrompt(of('Risolvi 2x + 3 = 7'))).toMatch(/step by step[\s\S]*Check:/)
    expect(taskPrompt(of('Spiegami la seconda legge di Newton'))).toContain('unit of every symbol')
  })
})

describe("study actions: the app's own follow-ups read as intended, in both languages", () => {
  // After a web answer on a math topic: an action works on that answer, it never starts a new search.
  const previous = of('Ultime notizie sulle equazioni differenziali, calcola un esempio')
  const after = (q: string) => of(q, { followUp: true, previous })
  it.each([it_, en_])('%s', (_, l) => {
    for (const k of ['next', 'continue', 'deeper', 'simplify', 'examples', 'exercises', 'chart', 'review'] as const) {
      const task = after(l[`study.${k}Prompt`])
      expect(task.web, k).toBe('none')
      expect(task.intents, k).toContain('math') // the subject carries over
      expect(task.depth, k).not.toBe('quick')
    }
    expect(after(l['study.simplifyPrompt']).simple).toBe(true)
    expect(after(l['study.deeperPrompt']).depth).toBe('deep')
    expect(after(l['study.exercisesPrompt']).exercises).toBe('yes')
    expect(after(l['study.reviewPrompt']).exercises).toBe('yes')
    expect(after(l['study.chartPrompt']).chart).toBe('yes')
    expect(after(l['study.examplesPrompt'])).toMatchObject({ simple: false, chart: 'no', exercises: 'no' })
  })
})
