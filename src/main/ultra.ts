// Conoscenza Ultra (ADR 018): research as a loop that goes on until the question is covered or a budget ends.
// Each iteration: gap analysis (what the report still lacks, with a search for each gap) → search → read → the facts of
// each page → the report rewritten from every source so far → its claims checked against the pages (verify.ts).
// Unverified claims and open gaps feed the next analysis. Every limit (iterations, sources, tokens, cost, time) is
// enforced here, before each call and while it streams: a call gets only the output its budget still allows (as the
// provider's max_tokens) and is cut off once it has written that much. The state is checkpointed after every iteration
// and the spending after every call, so a run resumed after a crash continues from its last iteration and its budgets.
// Same rules as research.ts: no tools, URLs only from search results or the question, pages fenced. No electron import.
import type { Phase } from '../shared/router'
import { OUT, PAGE_CHARS, denseChars, micros, pagesPerIteration, tokensIn, tokensOf, type Price, type StopReason, type UltraLimits, type UltraStage, type Used } from '../shared/ultra'
import { fence } from './docs'
import type { ChatMessage } from './providers'
import {
  askJson,
  conversation,
  extractMessages,
  FOLLOW_UP,
  limiter,
  passages,
  pool,
  Reader,
  reportMessages,
  ResearchError,
  splitReport,
  toFacts,
  toStandalone,
  unsupportedNumbers,
  UNTRUSTED,
  userUrls,
  verifyMessages,
  type Page,
  type Source
} from './research'
import type { SearchResult } from './search'
import { toEvidence, type Evidence } from './verify'

const QUERIES = 4 // gaps, and so searches, per iteration
const PER_HOST = 3
const EXTRACT_PARALLEL = 4
const QUERY_MAX = 200
const GAP_MAX = 300
const FALLBACK_CHARS = 1_500
/** Share of the time limit kept for the report and its check: past it no more pages are read. */
const TIME_RESERVE = 0.25

/** What a resumed run starts from: saved after every iteration. `iteration` = iterations completed. */
export type UltraState = {
  topic: string
  iteration: number
  queries: string[]
  gaps: string[]
  sources: Source[]
  /** pages[n - 1]: the text of source n as downloaded (cut to PAGE_CHARS), for the verification. */
  pages: string[]
  /** Pages read, sources or not: never read again. */
  visited: string[]
  report: string | null
  analysis: string | null
  evidence: Evidence | null
  /** The report was cut off by a budget. */
  truncated: boolean
  used: Used
}

export type UltraProgress = { stage: UltraStage; iteration: number; used: Used; sources: { url: string; title: string }[]; gaps: string[] }

/**
 * One model request. `onAttempt` before each model tried: charges the input, returns the max output tokens (throws when
 * the budget is gone). `onOutputTokens`: the output the provider billed (thinking included), when it reports it.
 */
export type Call = {
  phase: Phase
  messages: ChatMessage[]
  stream: boolean
  signal: AbortSignal
  onAttempt: () => number
  onDelta: (text: string) => void
  onOutputTokens: (tokens: number) => void
}

export type UltraDeps = {
  ask: (call: Call) => Promise<string>
  search: (query: string, count: number, signal: AbortSignal) => Promise<SearchResult[]>
  read: (url: string, signal: AbortSignal) => Promise<Page>
  /** After every call starts and ends: spent plus reserved, so a crash never forgets money already committed. */
  spent: (used: Used) => void
  /** After every iteration: the state a resumed run starts from. */
  checkpoint: (state: UltraState) => void
  progress: (p: UltraProgress) => void
  signal: AbortSignal
  /** Of the dearest model the run may use; null = unknown, the cost limit cannot be enforced (tokens still are). */
  price: Price | null
}

export type UltraResult = {
  answer: string
  analysis?: string
  sources: Source[]
  evidence: Evidence
  unchecked: string[]
  truncated: boolean
  stop: StopReason
  state: UltraState
  /** Spent by the whole run, resumes included. */
  used: Used
}

/**
 * A budget ran out (or, `plan`, the model gave no usable gap analysis): the run ends with what its last iteration
 * produced. `partial`: what the cut-off call had written.
 */
export class BudgetStop extends Error {
  constructor(
    readonly reason: StopReason,
    readonly partial = ''
  ) {
    super(reason)
  }
}

/** Cut at the call's own output cap (not a budget): its text so far is its reply. */
const CUT = Symbol('cut')

/**
 * Tokens and micro-USD: used, plus reserved for the calls in flight (each reserves the whole output it may write, so
 * calls running in parallel can never add up past a limit together).
 */
export class Meter {
  private reserved = { tokens: 0, micros: 0 }
  constructor(
    private limits: UltraLimits,
    readonly used: Used,
    private price: Price | null
  ) {}

  private left() {
    return {
      tokens: this.limits.tokens - this.used.tokens - this.reserved.tokens,
      micros: this.price ? Math.floor(this.limits.cost * 1e6) - this.used.micros - this.reserved.micros : Infinity
    }
  }

  /** The budget a call of `input` tokens writing `out` would break now; undefined if it fits. */
  short(input: number, out: number): 'tokens' | 'cost' | undefined {
    const left = this.left()
    if (input + out > left.tokens) return 'tokens'
    if (micros(this.price, input, 0) + micros(this.price, 0, out) > left.micros) return 'cost'
    return undefined
  }

  /** Opens a call: charges its input, reserves the output it may write (at most `cap`). `bound`: what set that maximum. */
  open(input: number, cap: number): { allowed: number; bound: 'cap' | 'tokens' | 'cost' } {
    const left = this.left()
    const p = this.price
    const inCost = micros(p, input, 0)
    let byCost = p?.out ? Math.floor((left.micros - inCost) / p.out) : Infinity
    // Floating point: k = floor(x / p) can still make ceil(k × p) one over x.
    while (byCost > 0 && inCost + micros(p, 0, byCost) > left.micros) byCost--
    const byTokens = left.tokens - input
    const allowed = Math.min(cap, byTokens, byCost)
    if (allowed < OUT.min || inCost > left.micros) throw new BudgetStop(byTokens < OUT.min ? 'tokens' : 'cost')
    this.used.tokens += input
    this.used.micros += inCost
    this.reserved.tokens += allowed
    this.reserved.micros += micros(p, 0, allowed)
    return { allowed, bound: allowed === cap ? 'cap' : allowed === byTokens ? 'tokens' : 'cost' }
  }

  /** A call has written `to` tokens of output (`from` before): moved from reserved to used. */
  write(from: number, to: number): void {
    const cost = micros(this.price, 0, to) - micros(this.price, 0, from)
    this.reserved.tokens -= to - from
    this.reserved.micros -= cost
    this.used.tokens += to - from
    this.used.micros += cost
  }

  /** A call that reserved `allowed` ended after `written`: the rest is free again. */
  close(written: number, allowed: number): void {
    this.reserved.tokens -= allowed - written
    this.reserved.micros -= micros(this.price, 0, allowed) - micros(this.price, 0, written)
  }

  /** Used plus reserved: what the calls in flight could still cost. */
  committed(): Used {
    return { ...this.used, tokens: this.used.tokens + this.reserved.tokens, micros: this.used.micros + this.reserved.micros }
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export type Gap = { gap: string; query: string }

/** `{"gaps": [{"gap", "query"}]}` → up to `max` gaps whose query was not run yet; undefined if the shape is wrong. */
export function toGaps(v: unknown, max: number, ran: string[]): { gaps: Gap[]; standalone?: string } | undefined {
  if (!isRecord(v) || !Array.isArray(v.gaps)) return undefined
  const seen = new Set(ran.map((q) => q.toLowerCase()))
  const gaps: Gap[] = []
  for (const g of v.gaps.filter(isRecord)) {
    const gap = { gap: text(g.gap, GAP_MAX), query: text(g.query, QUERY_MAX) }
    if (!gap.gap || !gap.query || seen.has(gap.query.toLowerCase())) continue
    seen.add(gap.query.toLowerCase())
    gaps.push(gap)
  }
  return { gaps: gaps.slice(0, max), standalone: toStandalone(v) }
}

const list = (items: string[]) => items.map((i) => `- ${fence(i)}`).join('\n')

/** The gap analysis that opens every iteration; at the start (empty report) it plans the first searches. */
export function gapsMessages(question: string, w: Pick<UltraState, 'report' | 'gaps' | 'queries'>, unverified: string[], history: ChatMessage[] = []): ChatMessage[] {
  const followUp = history.some((m) => m.role !== 'system')
  return [
    {
      role: 'system',
      content: [
        'You lead an iterative web research that must answer the question as completely and reliably as an expert would. Each round you see the current draft report (empty at the start), its claims that could not be verified against the sources, the gaps still open and the searches already run.',
        `Reply with JSON: {"gaps": [{"gap": "...", "query": "..."}]}: up to ${QUERIES} things the report still lacks or must confirm, most important first. "gap" says in one line what is missing; "query" is a search-engine query that would find it, standing on its own (keep the names, places, dates and numbers of the question), not one of the searches already run. At the start, cover the main sides of the question. An empty list when the report already answers the question fully and its key claims are verified.`,
        followUp && `${FOLLOW_UP} Add "question": the user's question rewritten to stand on its own, in its language.`,
        UNTRUSTED
      ]
        .filter(Boolean)
        .join('\n')
    },
    {
      role: 'user',
      content: `${followUp ? conversation(history) : ''}<question>${fence(question)}</question>\n<report>\n${fence(w.report ?? '')}\n</report>\n<unverified>\n${list(unverified)}\n</unverified>\n<open>\n${list(w.gaps)}\n</open>\n<searches>\n${list(w.queries)}\n</searches>`
    }
  ]
}

export const freshState = (question: string): UltraState => ({
  topic: question,
  iteration: 0,
  queries: [],
  gaps: [],
  sources: [],
  pages: [],
  visited: [],
  report: null,
  analysis: null,
  evidence: null,
  truncated: false,
  used: { tokens: 0, micros: 0, ms: 0, calls: 0 }
})

/**
 * Runs (or resumes, from `saved`) a Conoscenza Ultra research. Ends with the report of the last iteration that
 * completed and why it stopped. Throws ResearchError when not even one report could be written, aborts as they are.
 * `saved.used` must be the latest spending saved (`spent`), which may be ahead of the checkpoint.
 */
export async function ultra(question: string, limits: UltraLimits, deps: UltraDeps, history: ChatMessage[] = [], saved?: UltraState): Promise<UltraResult> {
  let state = saved ? structuredClone(saved) : freshState(question)
  const used = { ...state.used }
  const meter = new Meter(limits, used, deps.price)
  const started = Date.now()
  const base = used.ms
  const clock = () => (used.ms = base + Date.now() - started)
  const msLeft = () => limits.minutes * 60_000 - clock()
  const deadline = AbortSignal.timeout(Math.max(1, msLeft()))
  const signal = AbortSignal.any([deps.signal, deadline])
  const timeUp = () => !deps.signal.aborted && (deadline.aborted || msLeft() <= 0)
  const save = () => {
    clock()
    deps.spent(meter.committed())
  }
  /** A budget stop from any error: a BudgetStop, or the deadline that aborted a search, a page or a call. Never a cancel. */
  const stopOf = (e: unknown) => (deps.signal.aborted ? undefined : e instanceof BudgetStop ? e : timeUp() ? new BudgetStop('time') : undefined)
  const check = () => {
    deps.signal.throwIfAborted()
    if (timeUp()) throw new BudgetStop('time')
  }

  /** One metered model call; `cap`: its own output limit, `onCut` told when the reply was stopped there. */
  const ask = async (phase: Phase, messages: ChatMessage[], cap: number, stream = false, onCut?: () => void): Promise<string> => {
    check()
    const input = messages.reduce((n, m) => n + tokensIn(m.content), 0)
    const call = new AbortController()
    let allowed = 0
    let bound: 'cap' | 'tokens' | 'cost' = 'cap'
    let written = 0
    let reply = ''
    let dense = 0 // CJK characters of reply, counted per delta: rescanning the whole reply at every delta is quadratic
    const close = () => {
      meter.close(written, allowed)
      allowed = written = 0
    }
    try {
      return await deps.ask({
        phase,
        messages,
        stream,
        signal: AbortSignal.any([signal, call.signal]),
        onAttempt: () => {
          if (allowed) close() // the previous model failed: what it did not write is free again
          check()
          reply = ''
          dense = 0
          ;({ allowed, bound } = meter.open(input, cap))
          used.calls++
          save()
          return allowed
        },
        onDelta: (d) => {
          reply += d
          dense += denseChars(d)
          // Never charged past `allowed`: the provider got it as max_tokens and cannot bill more.
          const out = Math.min(allowed, dense + tokensOf(reply.length - dense))
          meter.write(written, out)
          written = out
          if (out >= allowed && !call.signal.aborted) call.abort(bound === 'cap' ? CUT : new BudgetStop(bound, reply))
        },
        // The billed count replaces the estimate (thinking tokens are billed but never streamed), still capped at `allowed`.
        onOutputTokens: (n) => {
          const out = Math.min(allowed, n)
          meter.write(written, out)
          written = out
        }
      })
    } catch (e) {
      if (call.signal.reason === CUT && !deps.signal.aborted) {
        onCut?.()
        return reply
      }
      if (call.signal.aborted && !deps.signal.aborted) throw call.signal.reason
      const stop = stopOf(e)
      if (stop) throw new BudgetStop(stop.reason, reply)
      throw e
    } finally {
      if (allowed) close()
      save()
    }
  }
  const json = (cap: number) => ({ ask: (phase: Phase, messages: ChatMessage[]) => ask(phase, messages, cap) })

  const reader = new Reader({ search: (q, n) => deps.search(q, n, signal), read: (url) => deps.read(url, signal), signal }, PER_HOST)
  reader.take(state.visited.map((url) => ({ url, title: '' })), Infinity)
  const extractSlot = limiter(EXTRACT_PARALLEL)
  const perIteration = pagesPerIteration(limits)
  const timeReserve = limits.minutes * 60_000 * TIME_RESERVE
  let found = 0

  const show = (w: UltraState, stage: UltraStage) =>
    deps.progress({ stage, iteration: w.iteration + 1, used: meter.committed(), sources: w.sources.map(({ url, title }) => ({ url, title })), gaps: w.gaps })
  /** What the report and its check will need after the pages read so far: kept before reading one more. */
  const reserve = (w: UltraState) => ({
    input: w.sources.reduce((n, s) => n + tokensIn(s.text), tokensIn(question)) + 1_500 + OUT.report + w.sources.length * tokensOf(3_000) + 1_000,
    out: OUT.report + OUT.verify
  })
  const commit = (w: UltraState) => {
    clock()
    state = { ...w, iteration: w.iteration + 1, used: meter.committed() }
    deps.checkpoint(state)
  }

  /** One iteration on a working copy; false when nothing more can be added (no gaps, or nothing new found). */
  async function iterate(w: UltraState): Promise<boolean> {
    const first = w.iteration === 0
    show(w, 'gaps')
    const unverified = w.evidence?.claims.filter((c) => !c.verified).map((c) => c.text) ?? []
    const plan = await askJson(json(OUT.gaps), 'plan', gapsMessages(question, w, unverified, first ? history : []), (v) => toGaps(v, QUERIES, w.queries))
    if (first && plan?.standalone) w.topic = plan.standalone
    // No valid analysis is not "no gaps": the run ends with its report, but says why it stopped.
    if (!plan && !first) throw new BudgetStop('plan')
    let gaps = plan?.gaps ?? []
    if (!gaps.length) {
      if (!first) return false
      gaps = [{ gap: w.topic.slice(0, GAP_MAX), query: w.topic.slice(0, QUERY_MAX) }] // a model that cannot plan: the question as it is
    }
    w.gaps = gaps.map((g) => g.gap)
    w.queries.push(...gaps.map((g) => g.query))

    show(w, 'search')
    let searchError: unknown
    const linked = first ? userUrls(question).map((url) => ({ url, title: '' })) : []
    const results = [...linked, ...(await reader.search(gaps.map((g) => g.query), (e) => (searchError ??= e)))]
    found += results.length
    show(w, 'read')
    const pages = await reader.read(results, Math.min(perIteration, limits.sources - w.sources.length), () => {})
    w.visited.push(...pages.map((p) => p.url))

    show(w, 'extract')
    let skipped: StopReason | undefined
    let extractError: unknown
    const extracted = await pool(pages, pages.length, (page) =>
      extractSlot(async () => {
        const r = reserve(w)
        // Past the reserve, a page is skipped: the report of what is already known matters more than one more page.
        const short = meter.short(r.input + tokensIn(page.text.slice(0, PAGE_CHARS)) + 500, r.out + OUT.extract) ?? (msLeft() < timeReserve ? 'time' : undefined)
        if (short) {
          skipped ??= short
          return undefined
        }
        try {
          const facts = await askJson(json(OUT.extract), 'extract', extractMessages(w.topic, page), toFacts)
          return { page, facts: facts ?? [page.text.slice(0, FALLBACK_CHARS)] }
        } catch (e) {
          // One page lost (budget reached in parallel, a model error) must not cost the iteration; Stop still stops.
          deps.signal.throwIfAborted()
          const stop = stopOf(e)
          if (stop) skipped ??= stop.reason
          else extractError ??= e
          return undefined
        }
      })
    )
    const before = w.sources.length
    for (const e of extracted) {
      if (!e?.facts.length) continue
      w.sources.push({ n: w.sources.length + 1, url: e.page.url, title: e.page.title, text: e.facts.join('\n') })
      w.pages.push(e.page.text.slice(0, PAGE_CHARS))
    }
    if (w.sources.length === before) {
      // Nothing new because of a budget, a model or a search failure is not "complete": in any iteration, not just the
      // first, the run stops with the reason (budget) or stays resumable (index.ts) with the error.
      if (skipped) throw new BudgetStop(skipped)
      if (extractError) throw extractError
      if (!results.length && searchError) throw searchError
      if (!w.sources.length) throw new ResearchError(found ? 'noSources' : 'noResults')
      return false // nothing new: another rewrite would say the same
    }

    show(w, 'report')
    const conflicts = w.evidence?.conflicts.filter((c) => c.verified).map((c) => c.note) ?? []
    let report
    let cut = false
    try {
      report = splitReport(await ask('synthesize', reportMessages(question, w.sources, conflicts, history), OUT.report, true, () => (cut = true)))
    } catch (e) {
      const stop = stopOf(e)
      // Cut off by a budget: a first report keeps what was written; a later one leaves the previous report in place.
      if (stop && !w.report && splitReport(stop.partial)) {
        Object.assign(w, { report: splitReport(stop.partial)!.answer, analysis: null, evidence: null, truncated: true })
        commit(w)
      }
      throw e
    }
    if (!report) {
      if (first) throw new ResearchError('badReport')
      return false
    }
    w.report = report.answer
    w.analysis = report.analysis ?? null
    w.truncated = cut

    show(w, 'verify')
    // Facts are the model's words: the verifier gets the lines of each page sharing most with them (as in deep mode).
    const shown = w.sources.map((s, i) => ({ ...s, text: passages(w.pages[i], s.text) }))
    try {
      w.evidence = (await askJson(json(OUT.verify), 'synthesize', verifyMessages(w.report, shown), (v) => toEvidence(v, w.pages, report.answer))) ?? { claims: [], conflicts: [] }
    } catch (e) {
      if (stopOf(e)) {
        // The new report stays, unchecked.
        w.evidence = null
        commit(w)
        throw e
      }
      // A failed check must not cost the report; Stop still stops.
      deps.signal.throwIfAborted()
      w.evidence = { claims: [], conflicts: [] }
    }
    return true
  }

  let stop: StopReason | undefined
  try {
    while (!stop) {
      if (state.iteration >= limits.iterations) stop = 'iterations'
      else if (state.sources.length >= limits.sources) stop = 'sources'
      else {
        check()
        const r = reserve(state)
        stop = meter.short(r.input + OUT.gaps + tokensOf(PAGE_CHARS), r.out + OUT.gaps + OUT.extract)
        if (!stop && state.iteration > 0 && msLeft() < timeReserve) stop = 'time'
        if (stop) break
        const w = structuredClone(state)
        const more = await iterate(w)
        commit(w)
        if (!more) stop = 'complete'
      }
    }
  } catch (e) {
    const s = stopOf(e)
    if (!s) {
      save() // stopped or failed during a search or a page read too: the time spent so far stays spent
      throw e
    }
    stop = s.reason
  }
  save()
  if (!state.report) throw new ResearchError('budget')
  return {
    answer: state.report,
    analysis: state.analysis ?? undefined,
    sources: state.sources,
    evidence: state.evidence ?? { claims: [], conflicts: [] },
    unchecked: unsupportedNumbers(state.report, state.sources),
    truncated: state.truncated,
    stop,
    state,
    used: meter.committed()
  }
}
