// Rule-based model choice per pipeline phase: transparent rules on registry metadata, no "smart" routing.
// Shared: main routes the request, the renderer shows which model "Automatic" stands for.
// A model chosen by hand wins over this: the chat's own, else the one chosen in Settings for the phase.
import { looksSmall } from './reply'

export type Routable = {
  name: string
  enabled: boolean
  local: boolean
  context: number | null
  cost_in: number | null
  cost_out: number | null
  json: boolean
  checked_at: number | null
  check_error: string | null
}
type Rule = { minContext?: number }

/** What each phase needs: `chat` for plain chat, the others for the research pipeline (src/main/research.ts). */
export const rules = {
  chat: {},
  // Same model as chat and report: one short call per round, and a weak planner drops the question's details
  // (seen: a 0.5B model lost the year). No JSON-mode requirement: the reply is parsed from text anyway.
  plan: {},
  // Deep research only (normal research picks passages without a model). Was "cheap + JSON": with a local gateway every
  // cloud model counts as free, and the tie went to a 0.5B model whose facts were poor. Quality over cost (ADR 012).
  extract: {},
  synthesize: { minContext: 32_000 }
} satisfies Record<string, Rule>
export type Phase = keyof typeof rules

/** USD per million tokens, input + output. Local models are free; unknown cloud prices are null. */
const price = (m: Routable) => (m.local ? 0 : m.cost_in === null || m.cost_out === null ? null : m.cost_in + m.cost_out)
const compare = (a: number, b: number) => (a < b ? -1 : a > b ? 1 : 0)
const unchecked = (m: Routable) => Number(m.checked_at === null)

/**
 * Candidates for a phase, best first: enabled models that meet its needs (unknown context passes) and did not
 * fail their last check. Small models (≤ 4B by name) come last, used only when nothing else is left: a checked 0.5B
 * model was chosen over fifty unchecked large ones (ADR 014). Then models that answered their last check come before unchecked ones, then cloud before local,
 * then highest price, then largest context (price as the proxy for capability).
 * Ties keep registry order.
 * `hasDocuments` (chat with private documents): while a local model is enabled, only local models are candidates, so
 * history and excerpts never reach the cloud. A local model that failed its last check is still tried (after the ones
 * that work) instead: a failure of the local server (a 5xx) must not send the documents to the cloud without the
 * user's choice (a cloud model chosen for the chat). With no local model enabled, the rules above apply unchanged.
 */
export function ranked<T extends Routable>(models: T[], phase: Phase, hasDocuments = false): T[] {
  const rule: Rule = rules[phase]
  const fits = (m: T) => m.enabled && (!rule.minContext || m.context === null || m.context >= rule.minContext)
  const keepLocal = hasDocuments && models.some((m) => m.enabled && m.local)
  return models
    .filter((m) => fits(m) && (keepLocal ? m.local : m.check_error === null))
    .sort(
      (a, b) =>
        compare(Number(a.check_error !== null), Number(b.check_error !== null)) ||
        compare(Number(looksSmall(a.name)), Number(looksSmall(b.name))) ||
        compare(unchecked(a), unchecked(b)) ||
        compare(Number(a.local), Number(b.local)) ||
        compare(price(b) ?? -1, price(a) ?? -1) ||
        compare(b.context ?? 0, a.context ?? 0)
    )
}

/** Automatic choice: models tried in turn when one fails before writing anything. */
export const AUTO_ATTEMPTS = 3

export const route = <T extends Routable>(models: T[], phase: Phase, hasDocuments = false): T | undefined =>
  ranked(models, phase, hasDocuments)[0]

/** Models chosen by hand per phase in Settings (`route.<phase>` = model id). */
export type Pins = Partial<Record<Phase, number>>
export const pinsOf = (settings: Partial<Record<string, string>>): Pins =>
  Object.fromEntries(Object.keys(rules).flatMap((phase) => (Number(settings[`route.${phase}`]) > 0 ? [[phase, Number(settings[`route.${phase}`])]] : [])))

/**
 * Models tried in turn for a request: the chat's own model, else the phase's model from Settings, else the router's
 * first AUTO_ATTEMPTS (any usable model if none fits the phase). A model chosen by hand is used alone, as chosen.
 * `hasDocuments`: a phase's cloud model is passed over while a local model is enabled, so documents stay on this PC.
 */
export function candidates<T extends Routable & { id: number }>(enabled: T[], phase: Phase, chatPin: number | null, pins: Pins = {}, hasDocuments = false): T[] {
  const auto = ranked(enabled, phase, hasDocuments)
  const keepLocal = hasDocuments && enabled.some((m) => m.enabled && m.local)
  const pinned = enabled.find((m) => m.id === chatPin) ?? enabled.find((m) => m.id === pins[phase] && (m.local || !keepLocal))
  if (pinned) return [pinned]
  return (auto.length ? auto : ranked(enabled, 'chat', hasDocuments)).slice(0, AUTO_ATTEMPTS)
}
