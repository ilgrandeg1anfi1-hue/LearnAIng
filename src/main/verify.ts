// Verification of a research report (ADR 017). The model lists the report's claims, classifies each one and quotes, for
// every source it cites, the passage that backs it; it also names passages of two sources that contradict each other.
// The code trusts none of it: a quote counts only if it is a normalized substring of the page as downloaded, and a claim
// is verified only when it has quotes and all of them are found. A claim whose words are mostly not in the report, or a
// contradiction with no passage found in any page, is the model's own text and is dropped. Pure: no model call, no electron import.

export type ClaimKind = 'fact' | 'hypothesis' | 'uncertain'
export const claimKinds: readonly ClaimKind[] = ['fact', 'hypothesis', 'uncertain']
/**
 * A passage of source `n` quoted by the model. `found`: located in the page; then `before`/`match`/`after` are the page's
 * own text around it and at it (shown in the evidence panel), empty otherwise.
 */
export type Quote = { n: number; quote: string; found: boolean; before: string; match: string; after: string }
export type ClaimCheck = { text: string; kind: ClaimKind; verified: boolean; quotes: Quote[] }
/** Two (or more) sources that contradict each other; `verified`: every passage found, in at least two different sources. */
export type Conflict = { note: string; verified: boolean; quotes: Quote[] }
export type Evidence = { claims: ClaimCheck[]; conflicts: Conflict[] }

export const CLAIMS_MAX = 40
export const CONFLICTS_MAX = 10
const QUOTES_MAX = 4
const CHECK_MAX = 16 // quotes checked per claim; a claim citing more reads as unverified
const TEXT_MAX = 500
const QUOTE_MAX = 600
const MIN_QUOTE = 12 // normalized characters: shorter quotes ("the api") would match almost any page
// With ellipses, each part must be a phrase and close to the previous one: scattered words joined by "..." are a
// paraphrase, not a copied passage, and a passage spanning the whole page is not one either.
const MIN_PART = 6
const GAP_MAX = 300
const CONTEXT = 300 // page characters kept on each side of a found passage

// Typography that differs between a page and a model's copy of it.
const FOLD: Record<string, string> = {
  '‘': "'", '’': "'", '‚': "'", '‛': "'", 'ʼ': "'", '′': "'", '´': "'", '`': "'",
  '“': '"', '”': '"', '„': '"', '‟': '"', '«': '"', '»': '"', '″': '"',
  '‐': '-', '‑': '-', '‒': '-', '–': '-', '—': '-', '―': '-', '−': '-',
  '…': '...'
}
const INVISIBLE = /[\u00ad\u200b-\u200d\u2060\ufeff]/

/** A text normalized for comparison, and for each of its UTF-16 units the index of the original character it came from. */
export type Normalized = { text: string; at: number[]; source: string }

/**
 * NFC, then per character: NFKC (ligatures, full-width forms, nbsp), lower case, curly quotes and dashes folded to ASCII,
 * "…" → "...", invisible characters dropped, whitespace runs → one space, trimmed. Letters and accents are kept.
 */
export function normalize(raw: string): Normalized {
  const source = raw.normalize('NFC')
  let text = ''
  const at: number[] = []
  let space = true // drops leading whitespace
  for (let i = 0; i < source.length; ) {
    const ch = String.fromCodePoint(source.codePointAt(i)!)
    const n = INVISIBLE.test(ch) ? '' : /\s/u.test(ch) ? ' ' : (FOLD[ch] ?? ch.normalize('NFKC').toLowerCase())
    for (let k = 0; k < n.length; k++) {
      const c = /\s/u.test(n[k]) ? ' ' : n[k]
      if (c === ' ' && space) continue
      space = c === ' '
      text += c
      at.push(i)
    }
    i += ch.length
  }
  if (text.endsWith(' ')) {
    text = text.slice(0, -1)
    at.pop()
  }
  return { text, at, source }
}

/** The parts of a quote between ellipses ("a … b", "a [...] b"), normalized; quote marks around it and fence escapes removed. */
function quoteParts(quote: string): string[] {
  const unfenced = quote.replace(/&lt;/g, '<').replace(/^[\s"'“”‘’«»]+|[\s"'“”‘’«»]+$/g, '')
  return normalize(unfenced)
    .text.split(/\s*[[(]?\.\.\.[\])]?\s*/)
    .map((p) => p.trim())
    .filter(Boolean)
}

/**
 * Where `quote` is in the page: its parts must appear in order (ellipses skip text). Undefined if not found or too short.
 * Returns the page's own text (NFC) before, at and after the passage.
 */
export function locate(quote: string, page: Normalized): { before: string; match: string; after: string } | undefined {
  const parts = quoteParts(quote)
  if (parts.join('').length < MIN_QUOTE || (parts.length > 1 && parts.some((p) => p.length < MIN_PART))) return undefined
  let from = 0
  let first = -1
  let last = -1
  for (const p of parts) {
    const i = page.text.indexOf(p, from)
    if (i < 0 || (first >= 0 && i - from > GAP_MAX)) return undefined
    if (first < 0) first = i
    last = i + p.length - 1
    from = i + p.length
  }
  const { source, at } = page
  const start = at[first]
  const end = at[last] + (source.codePointAt(at[last])! > 0xffff ? 2 : 1)
  return { before: source.slice(Math.max(0, start - CONTEXT), start), match: source.slice(start, end), after: source.slice(end, end + CONTEXT) }
}

/** Words of 4+ letters or digits, normalized. */
const words = (s: string) => new Set(normalize(s).text.match(/[\p{L}\p{N}]{4,}/gu) ?? [])
/** At least half of the claim's words are in the report (a claim with none of 4+ characters cannot be judged: kept). */
const inReport = (claim: string, report: Set<string>) => {
  const w = [...words(claim)]
  return w.filter((x) => report.has(x)).length * 2 >= w.length
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/**
 * The model's reply `{"claims": [{"text", "kind", "cites": [{"n", "quote"}]}], "conflicts": [{"note", "sides": [...]}]}`
 * checked against `pages` (pages[n - 1] = the text of source n as downloaded) and `report`, the answer it checks.
 * Undefined if the shape is wrong. A quote of a source that does not exist is kept, not found: an invented citation
 * leaves its claim unverified. Small models list claims of their own (seen with a 7B model: "The study was funded by
 * the National Institutes of Health" under an Italian report on photosynthesis): those are dropped.
 */
export function toEvidence(v: unknown, pages: string[], report: string): Evidence | undefined {
  if (!isRecord(v) || !Array.isArray(v.claims)) return undefined
  const reportWords = words(report)
  const normalized = new Map<number, Normalized>()
  const quote = (q: unknown): Quote | undefined => {
    if (!isRecord(q) || !Number.isInteger(q.n) || (q.n as number) < 1 || (q.n as number) > 999) return undefined
    const n = q.n as number
    const text = str(q.quote, QUOTE_MAX)
    if (!text) return undefined
    const page = pages[n - 1]
    if (page !== undefined && !normalized.has(n)) normalized.set(n, normalize(page))
    const hit = page === undefined ? undefined : locate(text, normalized.get(n)!)
    return { n, quote: text, found: hit !== undefined, before: hit?.before ?? '', match: hit?.match ?? '', after: hit?.after ?? '' }
  }
  /** The quotes shown (at most QUOTES_MAX) and whether every quote given was found: a malformed or extra one counts too. */
  const quotes = (list: unknown) => {
    const all = Array.isArray(list) ? list.slice(0, CHECK_MAX).map(quote) : []
    const ok = all.length > 0 && (list as unknown[]).length <= CHECK_MAX && all.every((q) => q?.found)
    const kept = all.filter((q): q is Quote => q !== undefined)
    // Past the cap, the quotes not found are the ones worth showing: they explain why the claim is unverified.
    const shown = kept.length > QUOTES_MAX ? [...kept.filter((q) => !q.found), ...kept.filter((q) => q.found)] : kept
    return { shown: shown.slice(0, QUOTES_MAX), ok }
  }
  const claims = v.claims
    .filter(isRecord)
    .map((c): ClaimCheck => {
      const cites = quotes(c.cites)
      const kind = claimKinds.includes(c.kind as ClaimKind) ? (c.kind as ClaimKind) : 'uncertain'
      return { text: str(c.text, TEXT_MAX), kind, verified: cites.ok, quotes: cites.shown }
    })
    .filter((c) => c.text && inReport(c.text, reportWords))
    .slice(0, CLAIMS_MAX)
  const conflicts = (Array.isArray(v.conflicts) ? v.conflicts : [])
    .filter(isRecord)
    .map((c): Conflict => {
      const sides = quotes(c.sides)
      return { note: str(c.note, TEXT_MAX), verified: sides.ok && new Set(sides.shown.map((q) => q.n)).size >= 2, quotes: sides.shown }
    })
    .filter((c) => c.note && c.quotes.length >= 2 && c.quotes.some((q) => q.found))
    .slice(0, CONFLICTS_MAX)
  return { claims, conflicts }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const isStr = (v: unknown): v is string => typeof v === 'string'
const isQuotes = (v: unknown) =>
  Array.isArray(v) &&
  v.every((q) => isObj(q) && Number.isInteger(q.n) && typeof q.found === 'boolean' && [q.quote, q.before, q.match, q.after].every(isStr))

/**
 * Every field the evidence panel renders, element by element: an imported file (backup.ts) or a damaged row with
 * `claims: [null]` would otherwise crash the renderer each time its chat opens.
 */
export const isEvidence = (v: unknown): v is Evidence =>
  isObj(v) &&
  Array.isArray(v.claims) &&
  v.claims.every((c) => isObj(c) && isStr(c.text) && claimKinds.includes(c.kind as ClaimKind) && typeof c.verified === 'boolean' && isQuotes(c.quotes)) &&
  Array.isArray(v.conflicts) &&
  v.conflicts.every((c) => isObj(c) && isStr(c.note) && typeof c.verified === 'boolean' && isQuotes(c.quotes))

/** Evidence saved with a message, read back from the DB; anything malformed reads as none. */
export function parseEvidence(json: string | null): Evidence | null {
  if (!json) return null
  try {
    const v: unknown = JSON.parse(json)
    return isEvidence(v) ? v : null
  } catch {
    return null
  }
}
