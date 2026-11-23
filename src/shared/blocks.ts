// Rich blocks inside an answer's Markdown (ADR 016): ```chart (one JSON object) and ```exercise (a small line format).
// The answer stays Markdown (saved, streamed, sent back with the history); these fenced blocks are parsed and validated
// here and drawn by the app's own components (ui.tsx), never as HTML written by the model. A block that does not
// validate stays what it was: a code block, readable as text. Formulas in charts are evaluated by the small parser
// below, never by eval or Function. No DOM here, so Vitest runs it.

export type Fn = (vars: Record<string, number>) => number
export type Param = { name: string; min: number; max: number; value: number; step: number }
export type Chart =
  | {
      type: 'function'
      title: string
      x: string
      y: string
      domain: [number, number]
      range?: [number, number]
      functions: { label: string; expr: string; f: Fn }[]
      /** Sliders: each one moves a constant of the expressions. */
      params: Param[]
    }
  | { type: 'line' | 'scatter'; title: string; x: string; y: string; series: { label: string; points: [number, number][] }[] }
  | { type: 'bar'; title: string; x: string; y: string; labels: string[]; series: { label: string; values: number[] }[] }
/** `feedback`: why the student who picks this option is wrong (shown after a wrong answer); empty if none. */
export type Choice = { text: string; correct: boolean; feedback: string }
export type Exercise = { question: string; choices: Choice[]; hint: string; solution: string }
export type Segment =
  | { kind: 'markdown'; text: string }
  | { kind: 'chart'; chart: Chart }
  /** `index`: the exercise's number in the answer (0-based), the key its saved answer is stored under. */
  | { kind: 'exercise'; exercise: Exercise; index: number }
  /** A block still streaming: shown as a placeholder (an exercise's "[x]" would give the answer away). */
  | { kind: 'pending'; block: 'chart' | 'exercise' }

// Four series: the validated part of the palette (styles.css); more would also be unreadable on a study chart.
export const SERIES_MAX = 4
const POINTS_MAX = 1_000
const LABELS_MAX = 40
const PARAMS_MAX = 3
// Kept in step with main's bound for saved answers (CHOICES_MAX in src/main/index.ts).
export const CHOICES_MAX = 8
const TEXT_MAX = 120
const EXPR_MAX = 200
const EXERCISE_MAX = 8_000

/** An answer → its Markdown parts and rich blocks, in order. `streaming`: the text is still arriving. */
export function segments(text: string, streaming = false): Segment[] {
  const lines = text.split(/\r?\n/) // CRLF too: a closing fence ending in \r would not match
  const out: Segment[] = []
  let markdown: string[] = []
  let exercises = 0
  const flush = () => {
    if (markdown.join('\n').trim()) out.push({ kind: 'markdown', text: markdown.join('\n') })
    markdown = []
  }
  for (let i = 0; i < lines.length; i++) {
    const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(lines[i])
    if (!open || (open[1][0] === '`' && open[2].includes('`'))) {
      markdown.push(lines[i])
      continue
    }
    const fence = open[1]
    const closing = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}[ \\t]*$`)
    let close = lines.findIndex((l, j) => j > i && closing.test(l))
    const kind = open[2].trim().toLowerCase()
    if (kind !== 'chart' && kind !== 'exercise') {
      // Any other fence is copied whole, so a ```chart written inside it stays code.
      if (close < 0) close = lines.length - 1
      markdown = markdown.concat(lines.slice(i, close + 1)) // not push(...): a huge block overflows the argument list
      i = close
      continue
    }
    if (close < 0) {
      if (streaming) {
        flush()
        out.push({ kind: 'pending', block: kind })
        return out
      }
      markdown = markdown.concat(lines.slice(i)) // cut off for good (a truncated answer): shown as code
      break
    }
    const body = lines.slice(i + 1, close).join('\n')
    const chart = kind === 'chart' ? toChart(body) : undefined
    const exercise = kind === 'exercise' ? toExercise(body) : undefined
    if (chart || exercise) {
      flush()
      out.push(chart ? { kind: 'chart', chart } : { kind: 'exercise', exercise: exercise!, index: exercises++ })
    } else markdown = markdown.concat(lines.slice(i, close + 1)) // malformed: the code block as written
    i = close
  }
  flush()
  return out
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown, max = TEXT_MAX) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const pair = (v: unknown): [number, number] | undefined =>
  Array.isArray(v) && v.length === 2 && isNumber(v[0]) && isNumber(v[1]) && v[0] < v[1] ? [v[0], v[1]] : undefined

/** Model JSON is parsed tolerantly: a trailing comma, the most common slip, is forgiven. */
function parse(body: string): unknown {
  try {
    return JSON.parse(body)
  } catch {
    try {
      return JSON.parse(body.replace(/,(\s*[}\]])/g, '$1'))
    } catch {
      return undefined
    }
  }
}

/** A ```chart block → a chart the app can draw, or undefined if anything is missing, malformed or out of bounds. */
export function toChart(body: string): Chart | undefined {
  const v = parse(body)
  if (!isRecord(v)) return undefined
  const base = { title: text(v.title), x: text(v.x), y: text(v.y) }
  if (v.type === 'function') {
    const params: Param[] = []
    for (const p of Array.isArray(v.params) ? v.params.slice(0, PARAMS_MAX) : []) {
      const range = isRecord(p) ? pair([p.min, p.max]) : undefined
      const name = isRecord(p) ? text(p.name, 10) : ''
      if (!range || !/^[a-zA-Z]\w*$/.test(name) || RESERVED.has(name.toLowerCase())) return undefined
      const value = isRecord(p) && isNumber(p.value) ? Math.min(range[1], Math.max(range[0], p.value)) : range[0]
      params.push({ name, min: range[0], max: range[1], value, step: isRecord(p) && isNumber(p.step) && p.step > 0 ? p.step : (range[1] - range[0]) / 100 })
    }
    const functions = []
    for (const f of Array.isArray(v.functions) ? v.functions.slice(0, SERIES_MAX) : []) {
      // Too long is refused, not cut: a cut expression would draw another function.
      const expr = isRecord(f) && typeof f.expr === 'string' && f.expr.trim().length <= EXPR_MAX ? f.expr.trim() : ''
      const fn = compile(expr, ['x', ...params.map((p) => p.name)])
      if (!fn) return undefined
      functions.push({ label: (isRecord(f) && text(f.label)) || expr, expr, f: fn })
    }
    if (!functions.length) return undefined
    const domain = v.domain === undefined ? ([-10, 10] as [number, number]) : pair(v.domain)
    if (!domain) return undefined
    return { type: 'function', ...base, domain, range: pair(v.range), functions, params }
  }
  if (v.type === 'line' || v.type === 'scatter') {
    const series = []
    for (const s of Array.isArray(v.series) ? v.series.slice(0, SERIES_MAX) : []) {
      const points = isRecord(s) && Array.isArray(s.points) ? s.points.slice(0, POINTS_MAX) : []
      if (!points.length || !points.every((p) => Array.isArray(p) && p.length === 2 && isNumber(p[0]) && isNumber(p[1]))) return undefined
      series.push({ label: text((s as Record<string, unknown>).label), points: points as [number, number][] })
    }
    return series.length ? { type: v.type, ...base, series } : undefined
  }
  if (v.type === 'bar') {
    const labels = Array.isArray(v.labels) ? v.labels.slice(0, LABELS_MAX).map((l) => (isNumber(l) ? String(l) : text(l))) : []
    if (!labels.length || labels.some((l) => !l)) return undefined
    const series = []
    for (const s of Array.isArray(v.series) ? v.series.slice(0, SERIES_MAX) : []) {
      const values = isRecord(s) && Array.isArray(s.values) ? s.values : []
      if (values.length !== labels.length || !values.every(isNumber)) return undefined
      series.push({ label: text((s as Record<string, unknown>).label), values: values as number[] })
    }
    return series.length ? { type: 'bar', ...base, labels, series } : undefined
  }
  return undefined
}

/**
 * An ```exercise block: the question, then for multiple choice "- [ ] option" / "- [x] right option" (exactly one
 * right), each optionally followed by "! why this option is wrong" lines, "? hint" lines, and "> solution" lines. Undefined if there is no question, the options are inconsistent,
 * or an open question has no solution to show.
 */
const CHOICE = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/

export function toExercise(body: string): Exercise | undefined {
  if (body.length > EXERCISE_MAX) return undefined
  const question: string[] = []
  const hint: string[] = []
  const solution: string[] = []
  const choices: Choice[] = []
  let part: 'question' | 'choices' | 'solution' = 'question'
  const lines = body.split('\n')
  // With options, a "> quote" line before the first one is part of the question, not the solution.
  const multiple = lines.some((l) => CHOICE.test(l))
  for (const line of lines) {
    const choice = CHOICE.exec(line)
    const answer = /^\s*>\s?(.*)$/.exec(line)
    const clue = /^\s*\?\s+(.*)$/.exec(line)
    const why = /^\s*!\s+(.*)$/.exec(line)
    if (choice && part !== 'solution') {
      choices.push({ text: choice[2].trim(), correct: choice[1] !== ' ', feedback: '' })
      part = 'choices'
    } else if (why && part === 'choices') {
      const last = choices[choices.length - 1]
      last.feedback = `${last.feedback} ${why[1].trim()}`.trim()
    } else if (answer && !(multiple && part === 'question')) {
      solution.push(answer[1])
      part = 'solution'
    } else if (clue && part !== 'solution') hint.push(clue[1])
    else if (part === 'question') question.push(line)
    else if (part === 'solution') solution.push(line)
    else if (line.trim() && choices.length) choices[choices.length - 1].text += ` ${line.trim()}` // an option wrapped on two lines
  }
  const q = question.join('\n').trim()
  const s = solution.join('\n').trim()
  const right = choices.filter((c) => c.correct).length
  if (!q || choices.some((c) => !c.text)) return undefined
  if (choices.length ? choices.length < 2 || choices.length > CHOICES_MAX || right !== 1 : !s) return undefined
  return { question: q, choices, hint: hint.join('\n').trim(), solution: s }
}

// --- Expressions of function charts: + - * / ^, implicit products ("2x", "3(x+1)"), functions and constants. ---

const FUNCTIONS: Record<string, (x: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  exp: Math.exp,
  ln: Math.log,
  log: Math.log10,
  sqrt: Math.sqrt,
  abs: Math.abs,
  floor: Math.floor,
  ceil: Math.ceil,
  sign: Math.sign
}
const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E }
const RESERVED = new Set([...Object.keys(FUNCTIONS), ...Object.keys(CONSTANTS), 'x'])
type Token = { kind: 'num'; value: number } | { kind: 'name'; value: string } | { kind: 'op'; value: string }

function tokens(expr: string): Token[] | undefined {
  const src = expr.replace(/\*\*/g, '^').replace(/[·×]/g, '*').replace(/[−–]/g, '-').replace(/π/g, 'pi')
  const out: Token[] = []
  // A number may not run into a digit or a dot: "1.2.3" is malformed, not 1.2 * .3.
  const re = /\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)(?![\d.])|([a-zA-Z_]\w*)|([-+*/^(),]))/y
  let at = 0
  while (at < src.length) {
    if (!src.slice(at).trim()) break
    re.lastIndex = at
    const m = re.exec(src)
    if (!m) return undefined
    at = re.lastIndex
    out.push(m[1] !== undefined ? { kind: 'num', value: Number(m[1]) } : m[2] !== undefined ? { kind: 'name', value: m[2] } : { kind: 'op', value: m[3] })
  }
  return out
}

/** `expr` → a function of the named variables, or undefined if it does not parse or uses an unknown name. */
export function compile(expr: string, names: string[]): Fn | undefined {
  const list = expr.length <= EXPR_MAX ? tokens(expr) : undefined
  if (!list?.length) return undefined
  let at = 0
  const peek = () => list[at]
  const isOp = (value: string) => peek()?.kind === 'op' && peek()!.value === value
  const fail = () => {
    throw new SyntaxError(expr)
  }
  const sum = (): Fn => {
    let left = product()
    while (isOp('+') || isOp('-')) {
      const plus = list[at++].value === '+'
      const a = left
      const b = product()
      left = plus ? (v) => a(v) + b(v) : (v) => a(v) - b(v)
    }
    return left
  }
  // Implicit product when a factor follows directly: "2x", "2 sin(x)", "(x+1)(x-1)", "x(x+1)".
  const product = (): Fn => {
    let left = unary()
    for (;;) {
      const next = peek()
      const implicit = next !== undefined && (next.kind !== 'op' || next.value === '(')
      if (!isOp('*') && !isOp('/') && !implicit) return left
      const divide = isOp('/')
      if (!implicit) at++
      const a = left
      const b = unary()
      left = divide ? (v) => a(v) / b(v) : (v) => a(v) * b(v)
    }
  }
  const unary = (): Fn => {
    if (isOp('-')) {
      at++
      const a = unary()
      return (v) => -a(v)
    }
    if (isOp('+')) {
      at++
      return unary()
    }
    return power()
  }
  // Right-associative, above unary minus: -x^2 = -(x^2), 2^-1 = 0.5.
  const power = (): Fn => {
    const base = atom()
    if (!isOp('^')) return base
    at++
    const exponent = unary()
    return (v) => base(v) ** exponent(v)
  }
  const atom = (): Fn => {
    const t = list[at++]
    if (!t) fail()
    if (t.kind === 'num') return () => t.value
    if (t.kind === 'op' && t.value === '(') {
      const inner = sum()
      if (!isOp(')')) fail()
      at++
      return inner
    }
    if (t.kind !== 'name') fail()
    const name = t.value as string
    // Own keys only: "constructor" or "__proto__" must not reach Object.prototype.
    const fn = Object.hasOwn(FUNCTIONS, name.toLowerCase()) ? FUNCTIONS[name.toLowerCase()] : undefined
    if (fn && isOp('(')) {
      at++
      const arg = sum()
      if (!isOp(')')) fail()
      at++
      return (v) => fn(arg(v))
    }
    if (names.includes(name)) return (v) => v[name]
    if (Object.hasOwn(CONSTANTS, name.toLowerCase())) {
      const constant = CONSTANTS[name.toLowerCase()]
      return () => constant
    }
    return fail()
  }
  try {
    const f = sum()
    return at === list.length ? f : undefined
  } catch {
    return undefined
  }
}

// --- Geometry shared by the chart component: samples, ranges, ticks. ---

/** A function sampled across `domain`: runs of finite points, broken where it is undefined or jumps (an asymptote). */
export function sample(f: Fn, domain: [number, number], vars: Record<string, number>, n = 400): [number, number][][] {
  const runs: [number, number][][] = [[]]
  for (let i = 0; i <= n; i++) {
    const x = domain[0] + ((domain[1] - domain[0]) * i) / n
    const y = f({ ...vars, x })
    if (Number.isFinite(y)) runs[runs.length - 1].push([x, y])
    else if (runs[runs.length - 1].length) runs.push([])
  }
  return runs.filter((r) => r.length)
}

/** The y range to show: the given one, else the bulk of the values (an asymptote's spikes would flatten the rest). */
export function yRange(values: number[], given?: [number, number]): [number, number] {
  if (given) return given
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b)
  if (!sorted.length) return [-1, 1]
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1)))]
  // The full extent unless a few values are far out (tan, 1/x): then the 2%..98% band.
  const [lo, hi] = sorted.length > 50 && at(0.98) - at(0.02) < (sorted.at(-1)! - sorted[0]) / 10 ? [at(0.02), at(0.98)] : [sorted[0], sorted.at(-1)!]
  // A flat line: ±1, or more at large magnitudes, where lo ± 1 rounds back to lo (a zero span draws NaN).
  if (hi - lo < 1e-9) return [lo - Math.max(1, Math.abs(lo) * 1e-9), hi + Math.max(1, Math.abs(hi) * 1e-9)]
  const pad = (hi - lo) * 0.08
  return [lo - pad, hi + pad]
}

/** Splits runs where consecutive points jump by more than the shown range several times over (tan at pi/2). */
export function breakJumps(runs: [number, number][][], range: [number, number]): [number, number][][] {
  const limit = (range[1] - range[0]) * 4
  return runs.flatMap((run) => {
    const out: [number, number][][] = [[]]
    for (const [i, p] of run.entries()) {
      if (i > 0 && Math.abs(p[1] - run[i - 1][1]) > limit) out.push([])
      out[out.length - 1].push(p)
    }
    return out.filter((r) => r.length)
  })
}

/** About `count` round ticks covering [min, max] (1, 2 or 5 times a power of ten, the closest to `count`), and their step. */
export function ticks(min: number, max: number, count = 5): { values: number[]; step: number } {
  const span = max - min || Math.abs(max) || 1
  const raw = span / count
  const power = 10 ** Math.floor(Math.log10(raw))
  const error = raw / power
  const step = (error >= Math.sqrt(50) ? 10 : error >= Math.sqrt(10) ? 5 : error >= Math.SQRT2 ? 2 : 1) * power
  const values: number[] = []
  // By index, with a cap: at large magnitudes v + step === v (and k + 1 === k), so a running sum would never end.
  const first = Math.ceil(min / step - 1e-9)
  const n = Math.min(Math.floor(max / step + 1e-9) - first, count * 4 + 4)
  for (let i = 0; i <= n; i++) {
    const v = (first + i) * step
    values.push(Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(12)))
  }
  return { values, step }
}

/** Tick labels: as many decimals as the step needs; compact (10K, 2M) on an axis that reaches 10,000. */
export function tickFormat(values: number[], step: number, locale: string): (v: number) => string {
  const decimals = Math.min(6, Math.max(0, -Math.floor(Math.log10(step) + 1e-9)))
  const compact = values.some((v) => Math.abs(v) >= 10_000)
  const format = new Intl.NumberFormat(locale, compact ? { notation: 'compact', maximumFractionDigits: 1 } : { maximumFractionDigits: decimals })
  return (v) => format.format(v)
}
