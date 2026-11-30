// Task engine (ADR 016): what a request needs, decided in code from its words and the conversation, before any model
// call. No extra request, so a simple question still gets an immediate answer, and the choice is testable and the same
// every time. The task picks the tools (web search and its depth, step-by-step reasoning, self-check, charts,
// exercises) and how the answer is built (taskPrompt). It is saved with the answer, shown under it, and the next
// follow-up in the chat builds on it ("and its graph?" after a math answer is still math).
// shortcut: keyword lists in Italian and English only; another language falls back to the plain tutor (no structure,
// no web unless chosen by hand). Add its words here if the app gets a third language.
import type { Mode } from './research'

export const intents = ['research', 'explain', 'math', 'science', 'exercise', 'compare', 'guide', 'learn'] as const
export type Intent = (typeof intents)[number]
export const depths = ['quick', 'standard', 'deep'] as const
export type Depth = (typeof depths)[number]
/** no: not offered to the model; maybe: only if it really helps; yes: the user asked for it. */
export const uses = ['no', 'maybe', 'yes'] as const
export type Use = (typeof uses)[number]
export type Web = 'none' | Mode
/** What the user picked in the composer: 'auto' lets the task decide whether to search the web. */
export type SendMode = 'auto' | 'chat' | Mode
export const sendModes: readonly SendMode[] = ['auto', 'chat', 'normal', 'deep']
const webs: readonly Web[] = ['none', 'normal', 'deep']
const fallbacks = ['noEngine', 'searchFailed', 'lessonFailed'] as const

export type Task = {
  intents: Intent[]
  depth: Depth
  web: Web
  /** Reasoning written out step by step. */
  steps: boolean
  /** The result is checked: by the model for math and science, in code (numbers vs sources) for web answers. */
  verify: boolean
  chart: Use
  exercises: Use
  /** Explain more simply than before. */
  simple: boolean
  /** Chosen by the app (mode Automatico), not by the user. */
  auto: boolean
  /** An interactive lesson (learn.ts, ADR 019) instead of a chat answer: asked for, or learning a math or science topic. */
  lesson?: boolean
  /** The web was wanted but not used: no engine configured, or the search found nothing usable. */
  fallback?: (typeof fallbacks)[number]
}

export type TaskContext = {
  mode: SendMode
  /** The task of the chat's last answer, for follow-ups. */
  previous?: Task | null
  /** The chat already has messages. */
  followUp: boolean
  /** The chat has documents: they are its sources, the web is used only when asked for outright. */
  documents: boolean
  /** A web search engine is configured. */
  engine: boolean
  /** For "recent year" questions; the current year by default. */
  year?: number
}

// Words and phrases that start at a word boundary (\b does not know accented letters). Prefixes match on purpose:
// "spieg" covers spiega, spiegami, spiegazione.
const words = (list: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list})`, 'iu')
const END = '(?![\\p{L}])'

const WEB = words(
  `cerca(?:mi)?${END}(?! di )|fai una ricerca|ricerca (?:sul|online|web|in rete)|sul web|online|internet|in rete|con (?:le )?fonti|cita(?:ndo)? (?:le )?fonti|quali fonti|fonti (?:attendibili|affidabili|web)|notizi|novità|attualment|aggiornat|recent|quest'anno|prezz|quanto costa|quotazion|chi ha vinto|elezion|meteo|data di uscita|ultim[aeio] (?:notizi|novit|svilupp|version|modell|aggiornament|dati|scopert|ricerch)|search|look up|with sources|cite (?:your |the )?sources|which sources|reliable sources|news|latest|currently|current events|this year|price|how much does|who won|election|weather|release date|on the web`
)
const DEEP_WEB = words(
  `ricerca (?:approfondita|completa|dettagliata)|report|rapporto su|stato dell'arte|letteratura scientifica|revisione della letteratura|rassegna|dossier|molte fonti|più fonti|deep research|in-depth research|thorough research|research report|state of the art|literature review|many sources|multiple sources`
)
const EXPLICIT_WEB = words(`cerca(?:mi)?${END}(?! di )|fai una ricerca|sul web|online|internet|in rete|fonti web|search|on the web|look up`)
const DETECT: Record<Exclude<Intent, 'research'>, RegExp> = {
  explain: words(
    `spieg|cos'è|cosa è|che cos|cosa sono|che cosa|cosa significa|cosa vuol dire|significato|perché|come mai|come funzion|definizion|descriv|illustr|chiarisc|explain|what is|what are|what does|why|how does|meaning of|define|definition|describe`
  ),
  math: words(
    `calcol|risolv|equazion|disequazion|derivat|integral|limit[ei]${END}|matric|vettor|probabilit|dimostr|teorem|funzion[ei]${END}|polinom|logaritm|esponenzial|trigonometr|seno${END}|coseno|tangente|geometri|triangol|circonferenz|cerchio|perimetr|frazion|percentual|radice quadrata|algebr|aritmetic|fattorizz|minimo comune|massimo comun|asintot|parabol|iperbol|varianza|deviazione standard|calculat|compute${END}|solve|equation|inequalit|derivative|differentiat|matrix|matrices|vector|prove${END}|proof|theorem|polynomial|logarithm|exponential|sine${END}|cosine|geometry|triangle|circle|perimeter|fraction|percentage|square root|algebra|arithmetic|factoriz|asymptot|parabola|variance|standard deviation`
  ),
  science: words(
    `fisic|chimic|biolog|astronom|geolog|ecolog|genetic|evoluzion|energia|forz[ae]${END}|mass[ae]${END}|velocit|accelerazion|gravit|quantità di moto|onda|onde${END}|luce${END}|elettron|elettricità|elettromagnet|elettrostatic|elettrochimic|elettrolis|(?:corrente|campo|carica) elettric|magnet|atom|molecol|reazion|legam[ei]${END}|acid|cellul|dna|rna|protein|enzim|fotosintesi|mitosi|meiosi|virus|batteri|temperatura|pressione|calore|termodinamic|quantistic|relativit|nucleare|radioattiv|pianet|galassi|clima|legge di|principio di|ossid|ion[ei]${END}|orbital|neuron|ormon|physics|chemistr|astronom|evolution|energy|force${END}|forces|velocity|acceleration|wave|light${END}|molecul|reaction|cell${END}|cells|enzyme|photosynthesis|mitosis|bacteri|temperature|pressure|heat${END}|thermodynamic|quantum|relativity|nuclear|radioactiv|planet|galax|climate|law of|oxid|ions?${END}|hormone`
  ),
  exercise: words(
    `eserciz|quiz|mettimi alla prova|verificami|interrogami|domande di (?:verifica|autoverifica)|fammi (?:delle domande|un test)|test di verifica|allenarmi|esercitarmi|exercise|practice (?:problems|questions)|self-test|test questions|test me|drill|worksheet|problems to solve`
  ),
  compare: words(
    `differenz|confront|paragon|vs\\.?${END}|versus|qual è (?:meglio|il migliore|la migliore)|cosa è meglio|è meglio|quale scegliere|quale conviene|pro e contro|vantaggi e svantaggi|somiglianz|difference|differences|differ${END}|compare|comparison|which is better|better than|pros and cons|advantages and disadvantages|similarit`
  ),
  guide: words(
    `come (?:si fa|si fanno|faccio|posso|fare|creo|installo|imposto|configuro|si installa|si configura|si crea|si usa)|guida${END}|passo (?:a|per) passo|passo-passo|tutorial|istruzion|procedura|how to|how do i|how can i|step by step|step-by-step|guide${END}|instructions|set up|setup|install|configur`
  ),
  learn: words(
    `voglio imparare|imparare|insegnami|studiar|lezione|corso di|da zero|dalle basi|per l'esame|esame di|capire bene|aiutami a capire|teach me|learn|lesson|course on|from scratch|the basics|for my exam|help me understand`
  )
}
const MATH_SIGN = /\$[^$]+\$|\\[([]|\\(?:frac|int|sum|sqrt|lim)|\d\s*[+*/^×÷]\s*\d|[a-z]\s*\^\s*\d|(?<![\p{L}])[fgh]\s*\(\s*x\s*\)|(?<![\p{L}])[xy]\s*=|[√∫∑π]/u
const SCIENCE_SIGN = /\\ce\{/
const CHART = words(`grafic[oi]${END}|traccia (?:il|un|la)|plot|chart|graph${END}|graphs|istogramma|histogram|diagramma cartesiano|draw (?:the|a) (?:graph|curve|function)`)
const TREND = words(`andamento|in funzione d|evoluzione nel tempo|nel corso degli anni|crescita|trend|over time|as a function of|studio di funzione|curva|curve|visualizz|visuali`)
const FUNCTION = /(?<![\p{L}])[fgh]\s*\(\s*x\s*\)|(?<![\p{L}])y\s*=|funzion[ei](?![\p{L}])|function of|[a-z]\s*\^\s*\d/u
const SIMPLE = words(`semplic|parole semplici|come se avessi|a un bambino|per un bambino|elementare|non ho capito|non capisco|in modo facile|simpl|eli5|like i'?m (?:five|5)|for a child|in plain|i don'?t understand|didn'?t understand`)
const BRIEF = words(`in breve|brevemente|in una (?:frase|riga)|in poche parole|sintetic|solo il risultato|solo la risposta|risposta breve|sì o no|briefly|in short|in one sentence|in a few words|tl;?dr|just the answer|short answer|yes or no`)
const THOROUGH = words(`approfond|dettagl|in modo completo|esaustiv|tutto su|in depth|in-depth|go deeper|more detail|detailed|thorough|comprehensive|everything about|exhaustive|deep dive`)
/** Follow-ups that work on the last answer (the study actions among them): they never start a new web search. */
const ACTION = words(`lezione|lesson|interattiv|interactive|approfondisci|semplific|rispieg|esempi|eserciz|grafic|continua|prosegui|riassun|ripass|go deeper|simplif|example|exercise|chart|graph|continue|keep going|summar|review|explain again`)
const INTERACTIVE = words(
  `interattiv|simula(?:zion[ei]|tor[ei]|re|mi)?${END}|laboratorio virtuale|fammi (?:provare|sperimentare)|prossima lezione|interactive|simulat(?:e|ion|ions|or)${END}|hands-on|playground|let me (?:try|experiment)|next lesson`
)
const ARITHMETIC = /^[\d\s+\-*/^().,=?×÷%:]+$/

/** Subjects a short follow-up keeps from the answer before it. */
const SUBJECTS: readonly Intent[] = ['math', 'science', 'compare', 'guide', 'learn']
const FOLLOW_UP_MAX = 200
const QUICK_WORDS = 8

const recentYear = (q: string, year: number) => [...q.matchAll(/(?<!\d)(20\d\d)(?!\d)/g)].some((m) => Number(m[1]) >= year - 1)

/** The task of one request. Pure: same question and context, same task. */
export function plan(question: string, c: TaskContext): Task {
  const q = question.toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim()
  const arithmetic = ARITHMETIC.test(q) && /\d/.test(q)
  const own = new Set<Intent>()
  if (WEB.test(q) || DEEP_WEB.test(q) || /https?:\/\//.test(q) || recentYear(q, c.year ?? new Date().getFullYear())) own.add('research')
  for (const [intent, re] of Object.entries(DETECT) as [Intent, RegExp][]) if (re.test(q)) own.add(intent)
  if (MATH_SIGN.test(question) || arithmetic) own.add('math')
  if (SCIENCE_SIGN.test(question)) own.add('science')

  // A short follow-up with no subject of its own ("and its graph?", "simplify") continues the last answer's subject.
  const action = ACTION.test(q)
  const followUp = c.followUp && question.length <= FOLLOW_UP_MAX && ![...own].some((i) => SUBJECTS.includes(i) || i === 'research')
  if (followUp) for (const i of c.previous?.intents ?? []) if (SUBJECTS.includes(i)) own.add(i)
  const found = intents.filter((i) => own.has(i))

  const depth: Depth =
    BRIEF.test(q) || arithmetic || (!found.length && q.split(' ').length <= QUICK_WORDS && !question.trim().includes('\n'))
      ? 'quick'
      : THOROUGH.test(q) || DEEP_WEB.test(q) || found.includes('learn')
        ? 'deep'
        : 'standard'

  let web: Web = 'none'
  let fallback: Task['fallback']
  if (c.mode === 'normal' || c.mode === 'deep') web = c.mode
  else if (c.mode === 'auto') {
    if (DEEP_WEB.test(q)) web = 'deep'
    else if (own.has('research')) web = 'normal'
    else if (followUp && !action) web = c.previous?.web ?? 'none' // "and in France?" after a web answer searches again
    // Private documents are the chat's sources: the web only when asked for outright.
    if (c.documents && !EXPLICIT_WEB.test(q)) web = 'none'
    if (web !== 'none' && !c.engine) {
      web = 'none'
      fallback = 'noEngine'
    }
  }

  const reasoned = depth !== 'quick' && found.some((i) => i === 'math' || i === 'science' || i === 'guide')
  // A lesson is model-only, like a chat answer: never with the web, nor in a chat whose documents are its sources.
  const lesson =
    (c.mode === 'auto' || c.mode === 'chat') &&
    web === 'none' &&
    !c.documents &&
    !arithmetic &&
    (INTERACTIVE.test(q) || (found.includes('learn') && (found.includes('math') || found.includes('science'))))
  return {
    intents: found,
    depth,
    web,
    steps: reasoned,
    verify: web !== 'none' || (depth !== 'quick' && (found.includes('math') || (found.includes('science') && /\d/.test(q)))),
    chart: CHART.test(q) ? 'yes' : depth !== 'quick' && (TREND.test(q) || (found.includes('math') && FUNCTION.test(question.toLowerCase()))) ? 'maybe' : 'no',
    exercises: DETECT.exercise.test(q) ? 'yes' : found.includes('learn') ? 'maybe' : 'no',
    simple: SIMPLE.test(q),
    auto: c.mode === 'auto',
    ...(fallback && { fallback }),
    ...(lesson && { lesson })
  }
}

/** A task read back from the database: anything malformed is dropped (answers saved before 0.6 have none). */
export function toTask(v: unknown): Task | null {
  if (typeof v !== 'object' || v === null) return null
  const t = v as Record<string, unknown>
  const ok =
    Array.isArray(t.intents) &&
    t.intents.every((i) => intents.includes(i as Intent)) &&
    depths.includes(t.depth as Depth) &&
    webs.includes(t.web as Web) &&
    uses.includes(t.chart as Use) &&
    uses.includes(t.exercises as Use) &&
    [t.steps, t.verify, t.simple, t.auto].every((b) => typeof b === 'boolean') &&
    (t.fallback === undefined || fallbacks.includes(t.fallback as Task['fallback'] & string)) &&
    (t.lesson === undefined || typeof t.lesson === 'boolean')
  if (!ok) return null
  const task: Task = {
    intents: t.intents as Intent[],
    depth: t.depth as Depth,
    web: t.web as Web,
    steps: t.steps as boolean,
    verify: t.verify as boolean,
    chart: t.chart as Use,
    exercises: t.exercises as Use,
    simple: t.simple as boolean,
    auto: t.auto as boolean
  }
  if (t.fallback) task.fallback = t.fallback as Task['fallback']
  if (t.lesson) task.lesson = true
  return task
}

const DEPTH: Record<Depth, string> = {
  quick: 'This is a quick request: answer directly in one to three sentences, with no headings and nothing extra.',
  standard: '',
  deep: 'Give a thorough answer: cover the topic in depth in short sections with headings, from the basics to the advanced points, with examples.'
}
const INTENT: Partial<Record<Intent, string>> = {
  explain: 'Explanation: start from the core idea in plain words, then how it works step by step, a concrete example, and a two-line recap.',
  math: 'Math: state what is given and what is asked, solve step by step with every passage in LaTeX (never skip a step a student needs), and give the result in bold.',
  science:
    'Science: name the law or principle and its formula, with the meaning and unit of every symbol; explain the mechanism; give an example with realistic values; point out a common misconception.',
  compare: 'Comparison: open with the key difference in one sentence, then a Markdown table of the items side by side on the criteria that matter, then when to choose which.',
  guide: 'Guide: what is needed first, then numbered steps, each with how to check that it worked, then common problems and their fixes.',
  learn:
    'Lesson: say in one line what the student will learn and what they should already know, then build it up from the basics in short sections, each ending with a quick question to check understanding, and close with a summary.',
  exercise: 'Exercises: graded from easy to hard, on the topic of the request or of the conversation.'
}
const VERIFY = 'Check: after the result, verify it in a short final step (substitute it back, check units and signs, or test a special case) and say whether the check passes.'
const SIMPLER = 'Explain it more simply than before: everyday words, one concrete analogy, short sentences, no technical term without a plain explanation.'
const FALLBACK = 'No web search was possible for this answer: answer from what you know, say in one line that it may be out of date, and never invent recent facts, figures or sources.'

const CHART_WHEN: Record<Exclude<Use, 'no'>, string> = {
  yes: 'The user asked for a chart: include one.',
  maybe: 'Add a chart only if a function or a data trend is central and a picture makes it clearer; otherwise none.'
}
export const CHART_FORMAT = [
  'Charts: a fenced block ```chart with one JSON object and nothing else, in one of these shapes:',
  '{"type":"function","title":"…","x":"x","y":"y","domain":[-5,5],"functions":[{"expr":"x^2 - 1","label":"f(x)"}]} — expr uses x, numbers, + - * / ^, parentheses, sin cos tan asin acos atan exp ln log sqrt abs, pi, e; add "params":[{"name":"a","min":0,"max":5,"value":1}] (at most 3) only when moving a parameter with a slider helps understanding;',
  '{"type":"line" or "scatter","title":"…","x":"…","y":"…","series":[{"label":"…","points":[[x,y],…]}]};',
  '{"type":"bar","title":"…","y":"…","labels":["…"],"series":[{"label":"…","values":[…]}]}.',
  'At most 4 series. Labels in plain text, no LaTeX. Data only from the sources or from exact computation, never invented.'
].join('\n')
const EXERCISES_WHEN: Record<Exclude<Use, 'no'>, string> = {
  yes: 'Give the exercises in the exercise format.',
  maybe: 'End with one or two questions to check understanding, in the exercise format.'
}
const EXERCISE_FORMAT = [
  'Exercise format: each exercise in its own fenced block ```exercise: first the question (Markdown, formulas allowed);',
  'for a multiple-choice question, then one option per line, "- [ ] wrong option" or "- [x] right option", exactly one right;',
  'optionally a hint on lines starting with "? "; then the solution, worked out, on lines starting with "> ".',
  'The app hides hints and solutions until the student asks for them, so never repeat the solution outside the block.'
].join('\n')

/** How the answer to `task` is built: appended to the system prompt of chat and research answers alike. */
export function taskPrompt(task: Task): string {
  const chat = task.web === 'none'
  const shape = task.depth === 'quick' ? [chat && DEPTH.quick] : [chat && DEPTH[task.depth], ...task.intents.map((i) => INTENT[i])]
  return [
    ...shape,
    // Web answers are checked in code (numbers against their sources); the model checks its own math.
    chat && task.verify && VERIFY,
    task.simple && SIMPLER,
    task.chart !== 'no' && `${CHART_WHEN[task.chart]}\n${CHART_FORMAT}`,
    task.exercises !== 'no' && `${EXERCISES_WHEN[task.exercises]}\n${EXERCISE_FORMAT}`,
    task.fallback && task.fallback !== 'lessonFailed' && FALLBACK
  ]
    .filter(Boolean)
    .join('\n')
}
