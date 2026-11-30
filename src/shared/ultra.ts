// Conoscenza Ultra (ADR 018): limits, what a run has spent, and the estimate shown before it starts. Shared: the
// renderer shows the estimate and the budgets, main enforces them (src/main/ultra.ts) with the same numbers.
import { ranked, type Pins, type Routable } from './router'

/** `cost` in USD, `minutes` of running time (a resumed run continues the same clock). */
export type UltraLimits = { iterations: number; sources: number; tokens: number; cost: number; minutes: number }
/** Spent so far. `micros`: millionths of a USD, integer, so the cost limit is checked without rounding errors. */
export type Used = { tokens: number; micros: number; ms: number; calls: number }
/** USD per million tokens of the dearest model a run may use; null = some candidate has no known price. */
export type Price = { in: number; out: number }
export type StopReason = 'complete' | 'plan' | 'iterations' | 'sources' | 'tokens' | 'cost' | 'time'
export const stopReasons: readonly StopReason[] = ['complete', 'plan', 'iterations', 'sources', 'tokens', 'cost', 'time']
export type UltraStage = 'gaps' | 'search' | 'read' | 'extract' | 'report' | 'verify'
export type UltraStatus = 'running' | 'interrupted' | 'done' | 'cancelled' | 'failed'
/** What the panel shows of a run, live (`ultra:progress`) or from the database. `iteration`: the one at work, 1-based. */
export type UltraView = {
  id: number
  chat_id: number
  question: string
  status: UltraStatus
  limits: UltraLimits
  used: Used
  iteration: number
  stage: UltraStage | null
  sources: { url: string; title: string }[]
  gaps: string[]
  error: string | null
}

export const ULTRA_BOUNDS: Record<keyof UltraLimits, { min: number; max: number }> = {
  iterations: { min: 1, max: 10 },
  sources: { min: 1, max: 100 },
  tokens: { min: 10_000, max: 5_000_000 },
  cost: { min: 0, max: 100 },
  minutes: { min: 1, max: 240 }
}
export const ULTRA_DEFAULTS: UltraLimits = { iterations: 3, sources: 24, tokens: 300_000, cost: 0.5, minutes: 15 }

// shortcut: tokens counted as characters / 3 (no tokenizer; most text is 3.5–4 characters a token), CJK characters as
// one token each (they are about 1: divided by 3, CJK pages let a run spend up to 3× its limits). Use the usage the
// providers report if counts must be exact.
export const CHARS_PER_TOKEN = 3
export const tokensOf = (chars: number) => Math.ceil(chars / CHARS_PER_TOKEN)
// Hangul Jamo, kana, Hangul compatibility, CJK ideographs (extension A, unified, compatibility, extensions B–G), syllables, half-width kana.
const DENSE = /[ᄀ-ᇿ぀-ヿ㄰-㆏㐀-䶿一-鿿가-힯豈-﫿ｦ-ﾟ\u{20000}-\u{3134f}]/gu
/** Characters of `text` that are about one token each (CJK). */
export const denseChars = (text: string) => text.match(DENSE)?.length ?? 0
/** Estimated tokens of a text: CJK characters one each, everything else CHARS_PER_TOKEN characters a token. */
export const tokensIn = (text: string) => {
  const dense = denseChars(text)
  return dense + tokensOf(text.length - dense)
}
/** Output cap of each kind of call, and the least output worth starting a call for. */
export const OUT = { gaps: 1_000, extract: 1_000, report: 6_000, verify: 4_000, min: 256 } as const
/** Characters of a page sent to the extract step. */
export const PAGE_CHARS = 10_000
/** Pages read per iteration: the sources budget spread over the iterations. */
export const pagesPerIteration = (l: UltraLimits) => Math.min(8, Math.max(1, Math.ceil(l.sources / l.iterations)))

/** Micro-USD of a call, rounded up: the meter never under-counts. */
export const micros = (price: Price | null, tokensIn: number, tokensOut: number) => (price ? Math.ceil(tokensIn * price.in + tokensOut * price.out) : 0)

export function isUltraLimits(v: unknown): v is UltraLimits {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false
  const keys = Object.keys(ULTRA_BOUNDS) as (keyof UltraLimits)[]
  const o = v as Record<string, unknown>
  return (
    Object.keys(o).length === keys.length &&
    keys.every((k) => {
      const n = o[k]
      const { min, max } = ULTRA_BOUNDS[k]
      return typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max && (k === 'cost' || Number.isInteger(n))
    })
  )
}

/**
 * The price the meter charges: the dearest of the models the run may reach (the pinned one, else every candidate
 * of the router, which the asker in index.ts may fall back to). Local models are free.
 */
export function priceOf<T extends Routable & { id: number }>(models: T[], pinnedId: number | null, pins: Pins = {}): Price | null {
  const enabled = models.filter((m) => m.enabled)
  const pinned = enabled.find((m) => m.id === pinnedId)
  // Every model Automatic may reach, not just the first few: models that fail during a run are skipped, and the
  // ones after them may cost more (ranked 'chat' has no rule, so it holds every phase's candidates), plus the phase pins.
  const candidates = pinned ? [pinned] : [...ranked(enabled, 'chat'), ...enabled.filter((m) => Object.values(pins).includes(m.id))]
  let price: Price = { in: 0, out: 0 }
  for (const m of candidates) {
    if (m.local) continue
    if (m.cost_in === null || m.cost_out === null) return null
    price = { in: Math.max(price.in, m.cost_in), out: Math.max(price.out, m.cost_out) }
  }
  return price
}

/**
 * What a run will likely spend, from the typical size of each call: never more than the limits, which the meter
 * enforces. `micros` null when the price is unknown. A run that finds nothing more to add stops earlier.
 */
export function estimate(l: UltraLimits, price: Price | null): { tokens: number; micros: number | null; seconds: number; calls: number } {
  const pages = pagesPerIteration(l)
  let tin = 0
  let tout = 0
  let calls = 0
  let seconds = 0
  for (let i = 1; i <= l.iterations; i++) {
    const sources = Math.min(l.sources, i * pages)
    const read = Math.min(pages, Math.max(0, l.sources - (i - 1) * pages))
    if (!read) break
    tin += 1_000 + (i > 1 ? 3_000 : 0) + read * (tokensOf(PAGE_CHARS) + 300) + (800 + sources * 200) + (3_000 + sources * 1_000)
    tout += 400 + read * 400 + 3_000 + 2_500
    calls += 3 + read
    seconds += 10 + 5 + Math.ceil(read / 4) * 10 + 40 + 25
  }
  const scale = Math.min(1, l.tokens / Math.max(1, tin + tout))
  const tokens = Math.round((tin + tout) * scale)
  const cost = price && Math.min(micros(price, tin * scale, tout * scale), Math.round(l.cost * 1e6))
  return { tokens, micros: cost, seconds: Math.min(seconds, l.minutes * 60), calls }
}

/** Micro-USD as dollars in the UI language; sub-cent amounts keep four decimals. */
export const usd = (micros: number, lang: string) =>
  (micros / 1e6).toLocaleString(lang, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: micros < 10_000 ? 4 : 2 })
