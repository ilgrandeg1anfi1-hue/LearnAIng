// Rule-based model choice per pipeline phase: transparent rules on registry metadata, no "smart" routing.
// Shared: main routes the request, the renderer shows which model "Automatic" stands for.
// A model chosen by hand for a chat always wins over this.

export type Routable = {
  enabled: boolean
  local: boolean
  context: number | null
  cost_in: number | null
  cost_out: number | null
  json: boolean
  checked_at: number | null
  check_error: string | null
}
type Rule = { prefer: 'best' | 'cheap'; json?: boolean; minContext?: number }

/** What each phase needs: `chat` for plain chat, the others for the research pipeline (src/main/research.ts). */
export const rules = {
  chat: { prefer: 'best' },
  plan: { prefer: 'cheap', json: true },
  extract: { prefer: 'cheap', json: true },
  synthesize: { prefer: 'best', minContext: 32_000 }
} satisfies Record<string, Rule>
export type Phase = keyof typeof rules

/** USD per million tokens, input + output. Local models are free; unknown cloud prices are null. */
const price = (m: Routable) => (m.local ? 0 : m.cost_in === null || m.cost_out === null ? null : m.cost_in + m.cost_out)
const compare = (a: number, b: number) => (a < b ? -1 : a > b ? 1 : 0)
const unchecked = (m: Routable) => Number(m.checked_at === null)

/**
 * Candidates for a phase, best first: enabled models that meet its needs (unknown context passes) and did not
 * fail their last check. Models that answered their last check come before unchecked ones, then:
 * "cheap" → lowest price, unknown prices last;
 * "best" → cloud before local, then highest price, then largest context (price as the proxy for capability).
 * Ties keep registry order.
 * `hasDocuments` (chat with private documents): while a usable local model exists, only local models are candidates,
 * so history and excerpts never reach the cloud. Without one, the rules above apply unchanged.
 */
export function ranked<T extends Routable>(models: T[], phase: Phase, hasDocuments = false): T[] {
  const rule: Rule = rules[phase]
  const fit = models.filter(
    (m) =>
      m.enabled && m.check_error === null && (!rule.json || m.json) && (!rule.minContext || m.context === null || m.context >= rule.minContext)
  )
  const local = fit.filter((m) => m.local)
  return (hasDocuments && local.length ? local : fit).sort(
    (a, b) =>
      compare(unchecked(a), unchecked(b)) ||
      (rule.prefer === 'cheap'
        ? compare(price(a) ?? Infinity, price(b) ?? Infinity)
        : compare(Number(a.local), Number(b.local)) || compare(price(b) ?? -1, price(a) ?? -1) || compare(b.context ?? 0, a.context ?? 0))
  )
}

export const route = <T extends Routable>(models: T[], phase: Phase, hasDocuments = false): T | undefined =>
  ranked(models, phase, hasDocuments)[0]
