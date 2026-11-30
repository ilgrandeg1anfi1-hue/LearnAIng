import { describe, expect, it } from 'vitest'
import { CHARS_PER_TOKEN, estimate, isUltraLimits, micros, OUT, priceOf, tokensIn, ULTRA_DEFAULTS, type Price, type UltraLimits, type Used } from '../shared/ultra'
import type { SearchResult } from './search'
import { BudgetStop, Meter, toGaps, ultra, type Call, type UltraDeps, type UltraState } from './ultra'

// A fake web: query → results, url → page text.
const WEB: Record<string, SearchResult[]> = {
  'api impollinazione': [
    { url: 'https://a.example/api', title: 'Api A', snippet: '' },
    { url: 'https://b.example/bombi', title: 'Bombi B', snippet: '' }
  ],
  'dati api': [
    { url: 'https://c.example/dati', title: 'Dati C', snippet: '' },
    { url: 'https://d.example/specie', title: 'Specie D', snippet: '' }
  ],
  'lacune api': [
    { url: 'https://e.example/pesticidi', title: 'Pesticidi E', snippet: '' },
    { url: 'https://a.example/api', title: 'Api A di nuovo', snippet: '' } // read in iteration 1: never again
  ]
}
const PAGES: Record<string, string> = {
  'https://a.example/api': 'Le api impollinano il 75% delle colture.',
  'https://b.example/bombi': 'I bombi volano anche con il freddo.',
  'https://c.example/dati': 'In Europa ci sono 84 specie di api in declino.',
  'https://d.example/specie': 'Le specie selvatiche sono la maggioranza.',
  'https://e.example/pesticidi': 'Il declino è dovuto anche ai pesticidi.'
}
// The gap analysis by round (= searches already run): two gaps, then one, then nothing left.
const ROUNDS = [
  [
    { gap: 'Perché sono importanti', query: 'api impollinazione' },
    { gap: 'Quante specie', query: 'dati api' }
  ],
  [
    { gap: 'Cause del declino', query: 'lacune api' },
    { gap: 'Già cercato', query: 'API IMPOLLINAZIONE' } // already run: dropped
  ],
  []
]
const LIMITS: UltraLimits = { iterations: 5, sources: 30, tokens: 1_000_000, cost: 10, minutes: 10 }

type Options = {
  price?: Price | null
  /** Ignores max_tokens, like a provider that misbehaves: the engine must cut it off itself. */
  greedy?: boolean
  /** The report never ends on its own (streams until aborted). */
  endless?: boolean
  /** No reply ends on its own (JSON replies padded after the object, which the parser ignores). */
  endlessAll?: boolean
  /** Pages as long as real ones: their first line, then 9 000 characters of other text. */
  long?: boolean
  /** The first model of each report fails halfway and the next one answers. */
  retry?: boolean
  /** Characters of filler in every report: a long report leaves little budget for the next iteration. */
  reportPad?: number
  /** Every plan after the first is prose instead of JSON: a model that cannot say what is still missing. */
  planFails?: boolean
  /** Milliseconds between two chunks of a reply. */
  delay?: number
  /** Hidden thinking tokens billed per call on top of the text, reported after each reply like Gemini does. */
  thinking?: number
  /** Called at the start of every model call, before anything is sent. */
  onCall?: (c: Call, kind: string) => void
  /** A reply the engine aborted mid-stream (not a cancel): its kind and the max_tokens it had. */
  onCut?: (kind: string, max: number) => void
}

// What the fake provider bills, independently of tokensIn: Han, kana and Hangul about a token each, the rest CHARS_PER_TOKEN characters a token.
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu
const bill = (text: string) => {
  const cjk = text.match(CJK)?.length ?? 0
  return cjk + Math.ceil((text.length - cjk) / CHARS_PER_TOKEN)
}

/** Fake deps with an independent ledger of what the "provider" would bill: input + output, output never past max_tokens. */
function fake(o: Options = {}) {
  const controller = new AbortController()
  const ops: { op: string; abortedAtStart: boolean; at: number }[] = []
  const ledger = { tokens: 0, micros: 0 }
  const checkpoints: UltraState[] = []
  const spent: Used[] = []
  const searched: string[] = []
  const read: string[] = []
  const price = o.price === undefined ? null : o.price
  const op = (name: string) => ops.push({ op: name, abortedAtStart: controller.signal.aborted, at: Date.now() })
  const kindOf = (system: string) =>
    system.includes('iterative web research') ? 'gaps' : system.includes('You extract facts') ? 'extract' : system.includes('You write a research report') ? 'report' : system.includes('You check a research report') ? 'verify' : 'other'

  let plans = 0
  const reply = (kind: string, user: string) => {
    if (kind === 'gaps') {
      const searches = /<searches>\n([\s\S]*?)\n?<\/searches>/.exec(user)?.[1] ?? ''
      const ran = searches.split('\n').filter((l) => l.startsWith('- ')).length
      const round = ran === 0 ? 0 : ran <= 2 ? 1 : 2
      if (o.planFails && plans++ > 0) return 'Non saprei cosa manca.' // its retry too
      return JSON.stringify({ gaps: ROUNDS[round] })
    }
    if (kind === 'extract') return JSON.stringify({ relevant: true, facts: [/<page[^>]*>\n([^\n]*)/.exec(user)?.[1] ?? ''] })
    if (kind === 'report') {
      const n = (user.match(/<source n=/g) ?? []).length
      return `## Risposta\n\nLe api impollinano il 75% delle colture [1]. Fonti usate: ${n} [${n}].${' Filler.'.repeat((o.reportPad ?? 0) / 8)}\n\n<!-- analysis -->\n\nAnalisi.`
    }
    if (kind === 'verify') {
      const line = /<source n="1"[^>]*>\n([^\n]*)/.exec(user)?.[1] ?? ''
      return JSON.stringify({ claims: [{ text: 'Le api impollinano il 75% delle colture.', kind: 'fact', cites: [{ n: 1, quote: line }] }, { text: 'Le api impollinano il 75%.', kind: 'fact', cites: [{ n: 1, quote: 'frase che non esiste nella pagina' }] }], conflicts: [] })
    }
    return '{}'
  }

  const deps: UltraDeps = {
    ask: async (c) => {
      const kind = kindOf(c.messages[0].content)
      op(`ask:${kind}`)
      o.onCall?.(c, kind)
      const input = c.messages.reduce((n, m) => n + bill(m.content), 0)
      // `retry`: the first model of each report fails after 3 000 characters, as with Automatic's fallback.
      for (let attempt = o.retry && kind === 'report' ? 0 : 1; ; attempt++) {
        const max = c.onAttempt()
        ledger.tokens += input
        ledger.micros += micros(price, input, 0)
        let text = reply(kind, c.messages.at(-1)!.content)
        if ((kind === 'report' && o.endless) || o.endlessAll) text = text + ' bla'.repeat(20_000)
        if (!o.greedy) text = text.slice(0, max * CHARS_PER_TOKEN)
        if (attempt === 0) text = text.slice(0, 3_000)
        let out = ''
        try {
          for (let i = 0; i < text.length; i += 300) {
            c.signal.throwIfAborted()
            await new Promise((r) => setTimeout(r, o.delay ?? 0))
            c.signal.throwIfAborted()
            const chunk = text.slice(i, i + 300)
            out += chunk
            c.onDelta(chunk)
          }
          if (attempt > 0) {
            if (o.thinking !== undefined) c.onOutputTokens(bill(out) + o.thinking)
            return out
          }
        } catch (e) {
          if (!controller.signal.aborted) o.onCut?.(kind, max)
          throw e
        } finally {
          const billed = Math.min(max, bill(out) + (o.thinking ?? 0))
          ledger.tokens += billed
          ledger.micros += micros(price, 0, billed)
        }
      }
    },
    search: async (q) => {
      op('search')
      searched.push(q)
      return WEB[q] ?? []
    },
    read: async (url) => {
      op('read')
      read.push(url)
      const text = PAGES[url]
      if (!text) throw new Error('404')
      return { url, title: '', text: o.long ? `${text}\n${'Riga di contorno senza nulla in comune.\n'.repeat(230)}` : text }
    },
    spent: (u) => spent.push({ ...u }),
    checkpoint: (s) => checkpoints.push(structuredClone(s)),
    progress: () => {},
    signal: controller.signal,
    price
  }
  return { deps, controller, ops, ledger, checkpoints, spent, searched, read }
}

describe('ultra: the loop', () => {
  it('does not call a run complete when the model cannot say what is still missing', async () => {
    const f = fake({ planFails: true })
    const r = await ultra('Perché le api sono importanti?', LIMITS, f.deps)
    expect(r.stop).toBe('plan')
    expect(r.answer).toContain('Le api impollinano') // the report of the first iteration is kept
    expect(f.checkpoints.map((c) => c.iteration)).toEqual([1])
  })

  it('iterates gaps → search → read → report → check until nothing is missing, checkpointing every iteration', async () => {
    const f = fake()
    const r = await ultra('Perché le api sono importanti?', LIMITS, f.deps)
    expect(r.stop).toBe('complete')
    expect(f.checkpoints.map((c) => c.iteration)).toEqual([1, 2, 3])
    // The duplicate query was dropped, and the page already read in iteration 1 was not read again.
    expect(f.searched).toEqual(['api impollinazione', 'dati api', 'lacune api'])
    expect(f.read.filter((u) => u === 'https://a.example/api')).toHaveLength(1)
    // Results of the queries interleaved by rank, as in deep mode.
    expect(r.sources.map((s) => s.url)).toEqual(['https://a.example/api', 'https://c.example/dati', 'https://b.example/bombi', 'https://d.example/specie', 'https://e.example/pesticidi'])
    // The report was rewritten with the sources of iteration 2; the check found the true quote and refused the invented one.
    expect(r.answer).toContain('Fonti usate: 5')
    expect(r.evidence.claims.map((c) => c.verified)).toEqual([true, false])
    expect(r.analysis).toBe('Analisi.')
    expect(r.used.calls).toBe(f.ops.filter((o) => o.op.startsWith('ask')).length)
  })

  it('stops at the iterations limit with the last report and its open gaps', async () => {
    const f = fake()
    const r = await ultra('Perché le api sono importanti?', { ...LIMITS, iterations: 1 }, f.deps)
    expect(r.stop).toBe('iterations')
    expect(r.state.iteration).toBe(1)
    expect(r.state.gaps).toEqual(['Perché sono importanti', 'Quante specie'])
    expect(f.searched).toEqual(['api impollinazione', 'dati api'])
  })

  it('never collects more sources than the limit', async () => {
    for (const sources of [1, 2, 3]) {
      const f = fake()
      const r = await ultra('Perché le api sono importanti?', { ...LIMITS, sources, iterations: 2 }, f.deps)
      expect(r.sources.length).toBeLessThanOrEqual(sources)
      expect(f.read.length).toBeLessThanOrEqual(sources)
    }
  })

  it('validates the gap analysis and drops searches already run', () => {
    expect(toGaps({ gaps: 'x' }, 4, [])).toBeUndefined()
    expect(toGaps({ gaps: [{ gap: 'a', query: 'q' }, { gap: '', query: 'r' }, { gap: 'b', query: 'Q' }, { gap: 'c', query: 'done' }] }, 4, ['DONE'])).toEqual({ gaps: [{ gap: 'a', query: 'q' }] })
  })
})

describe('ultra: budgets with a fake provider', () => {
  // Chinese, Japanese and Korean are about one token a character: counted as 3 characters a token, a run spent up to 3× its limit.
  it('counts CJK text as one token a character, so the limit holds for CJK questions and pages too (audit B-16)', async () => {
    expect(tokensIn('abcdef')).toBe(2)
    expect(tokensIn('蜜蜂很重要')).toBe(5)
    expect(tokensIn('みつばち 벌')).toBe(6) // 4 kana + 1 Hangul + a space (one third of a token, rounded up)
    expect(tokensIn('𠀀')).toBe(2) // extension B: one character in two UTF-16 units, never under-counted
    // The meter counts what the provider bills: as characters / 3 it saw a third of the question in every prompt
    // (35 000 tokens billed for a run it metered well below that).
    const f = fake()
    const r = await ultra('为什么蜜蜂对农业很重要'.repeat(300), { ...LIMITS, tokens: 40_000 }, f.deps)
    expect(r.used.tokens).toBe(f.ledger.tokens)
    expect(f.ledger.tokens).toBeLessThanOrEqual(40_000)
  })

  it('never spends more tokens than the limit, whether the provider respects max_tokens or not', async () => {
    for (const greedy of [false, true]) {
      for (const tokens of [10_000, 14_000, 20_000, 30_000, 60_000]) {
        const f = fake({ greedy })
        const r = await ultra('Perché le api sono importanti?', { ...LIMITS, tokens }, f.deps).catch((e: Error) => e)
        expect(f.ledger.tokens, `greedy ${greedy}, ${tokens}`).toBeLessThanOrEqual(tokens)
        expect(Math.max(...f.spent.map((u) => u.tokens))).toBeLessThanOrEqual(tokens)
        // Too small for one report: said so, nothing invented.
        if (!(r instanceof Error)) expect(['tokens', 'complete']).toContain(r.stop)
        else expect(r.message).toBe('budget')
      }
    }
  })

  it('charges the output the provider billed (thinking included) in place of the estimate, never twice', async () => {
    const thinking = fake({ thinking: 500 })
    const r = await ultra('Perché le api sono importanti?', LIMITS, thinking.deps)
    expect(r.used.tokens).toBe(thinking.ledger.tokens)
    const plain = fake()
    const p = await ultra('Perché le api sono importanti?', LIMITS, plain.deps)
    expect(p.used.tokens).toBe(plain.ledger.tokens)
    expect(r.used.calls).toBe(p.used.calls)
    expect(r.used.tokens - p.used.tokens).toBe(500 * r.used.calls)
  })

  it('never spends more than the cost limit', async () => {
    const price = { in: 3, out: 15 } // USD per million tokens
    for (const cost of [0.05, 0.1, 0.2, 0.4]) {
      const f = fake({ price, greedy: true })
      const r = await ultra('Perché le api sono importanti?', { ...LIMITS, cost }, f.deps).catch((e: Error) => e)
      expect(f.ledger.micros, `${cost}`).toBeLessThanOrEqual(cost * 1e6)
      expect(Math.max(...f.spent.map((u) => u.micros))).toBeLessThanOrEqual(cost * 1e6)
      if (!(r instanceof Error)) expect(['cost', 'complete']).toContain(r.stop)
    }
  })

  it('cuts a call off while it streams once it has written what the budget allows', async () => {
    // Replies that never end, and a model that fails halfway so the next one is sent the input again: spending the
    // reserve did not plan for. Near the end of the budget a call then gets less room than its own cap, and is cut there.
    const history = Array.from({ length: 6 }, (_, i) => ({ role: i % 2 ? ('assistant' as const) : ('user' as const), content: 'Turno precedente. '.repeat(100) }))
    const caps: Record<string, number> = { gaps: OUT.gaps, extract: OUT.extract, report: OUT.report, verify: OUT.verify }
    const cuts: string[] = []
    for (let tokens = 30_000; tokens <= 70_000; tokens += 5_000) {
      const f = fake({ endlessAll: true, greedy: true, long: true, retry: true, onCut: (kind, max) => max < caps[kind] && cuts.push(kind) })
      const r = await ultra('Perché le api sono importanti?', { ...LIMITS, tokens }, f.deps, history).catch((e: Error) => e)
      expect(f.ledger.tokens, `${tokens}`).toBeLessThanOrEqual(tokens)
      if (!(r instanceof Error)) expect(['tokens', 'complete']).toContain(r.stop)
    }
    expect(cuts.length).toBeGreaterThan(0)
  }, 60_000)

  it('cuts an endless reply at its own output cap when the budget is ample', async () => {
    const f = fake({ endless: true })
    const r = await ultra('Perché le api sono importanti?', { ...LIMITS, iterations: 1 }, f.deps)
    expect(r.stop).toBe('iterations')
    expect(r.answer.length).toBeLessThanOrEqual(OUT.report * CHARS_PER_TOKEN + 300)
  })

  it('flags a report it had to cut at its own cap (a provider writing past max_tokens) as truncated', async () => {
    // A provider stopping at max_tokens reports it itself (onTruncated, index.ts); one that does not is cut here.
    const f = fake({ endless: true, greedy: true })
    const r = await ultra('Perché le api sono importanti?', { ...LIMITS, iterations: 1 }, f.deps)
    expect(r.answer.length).toBeLessThanOrEqual(OUT.report * CHARS_PER_TOKEN + 300)
    expect(r.truncated).toBe(true)
  })

  it('stops at the time limit, also in the middle of a call, and starts nothing after it', async () => {
    const f = fake({ endless: true, delay: 5 })
    const minutes = 0.01 // 600 ms
    const start = Date.now()
    const r = await ultra('Perché le api sono importanti?', { ...LIMITS, minutes }, f.deps)
    const end = Date.now()
    expect(r.stop).toBe('time')
    expect(end - start).toBeLessThan(minutes * 60_000 + 300)
    expect(f.ops.every((o) => o.at <= start + minutes * 60_000 + 20)).toBe(true)
    expect(r.used.ms).toBeLessThanOrEqual(minutes * 60_000 + 50)
  })
})

describe('ultra: cancel and resume', () => {
  it('cancelled during a search: the time it took is saved, so a resume does not get it back', async () => {
    const f = fake()
    f.deps.search = (_q, _n, signal) =>
      new Promise((_, reject) => {
        setTimeout(() => f.controller.abort(), 300)
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
    await expect(ultra('Perché le api sono importanti?', LIMITS, f.deps)).rejects.toThrow()
    expect(f.spent.at(-1)!.ms).toBeGreaterThanOrEqual(290)
  })

  it('cancelled: rejects, and no search, page or model call starts afterwards', async () => {
    const f: ReturnType<typeof fake> = fake({
      delay: 2,
      onCall: (_c, kind) => {
        // In iteration 2, while extracts run in parallel.
        if (kind === 'extract' && f.checkpoints.length === 1) f.controller.abort()
      }
    })
    await expect(ultra('Perché le api sono importanti?', LIMITS, f.deps)).rejects.toThrow()
    const count = f.ops.length
    await new Promise((r) => setTimeout(r, 100))
    expect(f.ops.length).toBe(count)
    expect(f.ops.filter((o) => o.abortedAtStart).map((o) => o.op)).toEqual([])
  })

  it('resumes after a crash from the last iteration, with the budgets already spent', async () => {
    const limits = { ...LIMITS, tokens: 60_000 }
    const crashed: ReturnType<typeof fake> = fake({
      onCall: (_c, kind) => {
        if (kind === 'report' && crashed.checkpoints.length === 1) throw new Error('crash')
      }
    })
    await expect(ultra('Perché le api sono importanti?', limits, crashed.deps)).rejects.toThrow('crash')
    const saved = { ...crashed.checkpoints.at(-1)!, used: crashed.spent.at(-1)! }
    expect(saved.iteration).toBe(1)
    expect(saved.used.tokens).toBeGreaterThan(crashed.checkpoints.at(-1)!.used.tokens) // spending of the lost iteration counted

    const resumed = fake()
    const r = await ultra('Perché le api sono importanti?', limits, resumed.deps, [], saved)
    // Iteration 1 is not redone: its searches and pages are not repeated.
    expect(resumed.searched).not.toContain('api impollinazione')
    expect(resumed.read).not.toContain('https://a.example/api')
    expect(r.sources.slice(0, 4).map((s) => s.url)).toEqual(saved.sources.map((s) => s.url))
    expect(resumed.checkpoints[0].iteration).toBe(2)
    // One budget over both runs.
    expect(crashed.ledger.tokens + resumed.ledger.tokens).toBeLessThanOrEqual(limits.tokens)
    expect(r.used.tokens).toBeGreaterThanOrEqual(saved.used.tokens)
    expect(r.used.calls).toBe(saved.used.calls + resumed.ops.filter((o) => o.op.startsWith('ask')).length)
  })

  // A model outage while extracting is not "no sources": the run must stay resumable (index.ts marks only
  // ResearchError as failed) and say what went wrong.
  it('every extract failing on a model error rejects with that error, not with noSources', async () => {
    const down = new Error('model down')
    const f = fake({
      onCall: (_c, kind) => {
        if (kind === 'extract') throw down
      }
    })
    await expect(ultra('Perché le api sono importanti?', LIMITS, f.deps)).rejects.toBe(down)
  })

  it('a resumed run keeps the clock of the first one', async () => {
    const f = fake()
    const saved = { ...(await ultra('Perché le api sono importanti?', { ...LIMITS, iterations: 1 }, f.deps)).state, used: { tokens: 0, micros: 0, ms: 10 * 60_000, calls: 0 } }
    const again = fake()
    const r = await ultra('Perché le api sono importanti?', LIMITS, again.deps, [], saved)
    expect(r.stop).toBe('time')
    expect(again.ops).toEqual([])
  })
})

describe('ultra: meter and estimate', () => {
  it('reserves the output of calls in flight, so parallel calls cannot add up past the limit', () => {
    const used = { tokens: 0, micros: 0, ms: 0, calls: 0 }
    const m = new Meter({ ...LIMITS, tokens: 3_000 }, used, null)
    expect(m.open(1_000, 1_000)).toEqual({ allowed: 1_000, bound: 'cap' })
    expect(() => m.open(900, 1_000)).toThrow(BudgetStop) // 2 000 committed, 1 000 left: not enough for 900 + 256
    m.write(0, 200)
    m.close(200, 1_000)
    expect(m.committed().tokens).toBe(1_200)
    expect(m.open(1_000, 1_000)).toEqual({ allowed: 800, bound: 'tokens' })
  })

  it('cost in integer micro-USD, rounded up, never over the limit', () => {
    const used = { tokens: 0, micros: 0, ms: 0, calls: 0 }
    const price = { in: 0.1, out: 0.3 }
    const m = new Meter({ ...LIMITS, cost: 0.001 }, used, price) // 1 000 micro-USD
    const { allowed } = m.open(1_000, 100_000)
    m.write(0, allowed)
    expect(m.committed().micros).toBeLessThanOrEqual(1_000)
    expect(() => m.open(1_000, 1_000)).toThrow(BudgetStop)
  })

  it('estimate: within the limits, cost unknown without a price', () => {
    const e = estimate(ULTRA_DEFAULTS, { in: 3, out: 15 })
    expect(e.tokens).toBeLessThanOrEqual(ULTRA_DEFAULTS.tokens)
    expect(e.micros).toBeLessThanOrEqual(ULTRA_DEFAULTS.cost * 1e6)
    expect(e.seconds).toBeLessThanOrEqual(ULTRA_DEFAULTS.minutes * 60)
    expect(estimate(ULTRA_DEFAULTS, null).micros).toBeNull()
    expect(estimate({ ...ULTRA_DEFAULTS, tokens: 10_000 }, null).tokens).toBe(10_000)
  })

  it('price: the dearest candidate; unknown if one has no price; local models free', () => {
    const model = (id: number, cost_in: number | null, cost_out: number | null, local = false) => ({ id, name: `m${id}`, enabled: true, local, context: null, cost_in, cost_out, json: true, checked_at: 1, check_error: null })
    expect(priceOf([model(1, 1, 2), model(2, 3, 1)], null)).toEqual({ in: 3, out: 2 })
    expect(priceOf([model(1, 1, 2), model(2, null, null)], null)).toBeNull()
    expect(priceOf([model(1, 1, 2), model(2, null, null)], 1)).toEqual({ in: 1, out: 2 })
    expect(priceOf([model(1, null, null, true)], null)).toEqual({ in: 0, out: 0 })
    // A phase model from Settings counts even if it failed its check (it is used as chosen); a chat's own model wins.
    const failed = { ...model(3, 9, 9), check_error: 'down' }
    expect(priceOf([model(1, 1, 2), failed], null, { extract: 3 })).toEqual({ in: 9, out: 9 })
    expect(priceOf([model(1, 1, 2), failed], 1, { extract: 3 })).toEqual({ in: 1, out: 2 })
  })

  it('limits: integers within bounds, exactly these keys', () => {
    expect(isUltraLimits(ULTRA_DEFAULTS)).toBe(true)
    expect(isUltraLimits({ ...ULTRA_DEFAULTS, iterations: 0 })).toBe(false)
    expect(isUltraLimits({ ...ULTRA_DEFAULTS, sources: 2.5 })).toBe(false)
    expect(isUltraLimits({ ...ULTRA_DEFAULTS, cost: Number.NaN })).toBe(false)
    expect(isUltraLimits({ ...ULTRA_DEFAULTS, extra: 1 })).toBe(false)
    expect(isUltraLimits({ ...ULTRA_DEFAULTS, cost: 0.25 })).toBe(true)
  })
})

describe('ultra: stop reasons of later iterations (QA 2026-11-23)', () => {
  const QUESTION = 'Perché le api sono importanti?'

  it('a model outage while extracting in iteration 2 rejects with the error (resumable), not "complete"', async () => {
    const down = new Error('model down')
    const f = fake({
      onCall: (_c, kind) => {
        if (kind === 'extract' && f.checkpoints.length) throw down
      }
    })
    await expect(ultra(QUESTION, LIMITS, f.deps)).rejects.toBe(down)
    expect(f.checkpoints).toHaveLength(1) // iteration 1 is kept for the resume
  })

  it('a search outage in iteration 2 rejects with the error, not "complete"', async () => {
    const f = fake()
    const search = f.deps.search
    f.deps.search = async (q, n, s) => {
      if (f.checkpoints.length) throw new Error('search down')
      return search(q, n, s)
    }
    await expect(ultra(QUESTION, LIMITS, f.deps)).rejects.toThrow('search down')
  })

  it('a budget that cuts the extracts of a later iteration is the stop reason, never "complete"', async () => {
    const hidden: number[] = []
    for (let tokens = 42_000; tokens <= 42_500; tokens += 250) {
      const f = fake({ reportPad: 15_000 })
      const r = await ultra(QUESTION, { ...LIMITS, tokens }, f.deps).catch(() => undefined)
      if (r?.stop !== 'complete') continue
      const last = f.ops.slice(f.ops.findLastIndex((o) => o.op === 'ask:gaps'))
      if (last.some((o) => o.op === 'read') && !last.some((o) => o.op === 'ask:extract')) hidden.push(tokens)
    }
    expect(hidden).toEqual([])
  }, 60_000)

  it('price: every model Automatic may fall back to counts, not only the first three', () => {
    const model = (id: number, cost_in: number, cost_out: number) => ({ id, name: `m${id}`, enabled: true, local: false, context: null, cost_in, cost_out, json: true, checked_at: 1, check_error: null })
    // Ranked by price: the dearest four comes fourth, reached once the first three fail during the run.
    expect(priceOf([model(1, 1, 20), model(2, 1, 19), model(3, 1, 18), model(4, 5, 1)], null)).toEqual({ in: 5, out: 20 })
  })
})
