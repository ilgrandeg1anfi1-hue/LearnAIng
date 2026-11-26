// Web search over APIs, no scraping of search engines: Brave Search API (key) and SearXNG (self-hosted, JSON format on).
// The endpoint is configured by the user, like a model provider, so it may be on this machine (SearXNG): the SSRF guard
// is for the pages the results point to (web.ts), not for this request. No electron import: Vitest runs it.
import { redactKey } from './security'

export type SearchKind = 'brave' | 'searxng'
export const searchKinds: readonly SearchKind[] = ['brave', 'searxng']
export type SearchConnection = { kind: SearchKind; baseUrl: string; apiKey?: string }
export type SearchResult = { url: string; title: string; snippet: string }

/** The one interface the pipeline (and its test fakes) uses. */
export type SearchProvider = { search(query: string, count: number, signal?: AbortSignal): Promise<SearchResult[]> }

/** `local`: the SearXNG shipped with the app did not start (searxng.ts). */
export type SearchErrorCode = 'network' | 'auth' | 'rateLimit' | 'server' | 'badResponse' | 'local'
export class SearchError extends Error {
  constructor(
    readonly code: SearchErrorCode,
    readonly detail: string
  ) {
    super(`${code}: ${detail}`)
  }
}

const TIMEOUT_MS = 15_000
const MAX_BYTES = 2 * 1024 * 1024
const MAX_RESULTS = 20

export function searchProvider(c: SearchConnection): SearchProvider {
  return {
    async search(query, count, signal) {
      const base = c.baseUrl.replace(/\/+$/, '')
      const n = Math.min(count, MAX_RESULTS)
      const url =
        c.kind === 'brave'
          ? `${base}/web/search?${new URLSearchParams({ q: query, count: String(n) })}`
          : `${base}/search?${new URLSearchParams({ q: query, format: 'json' })}`
      const headers: Record<string, string> = { accept: 'application/json' }
      if (c.kind === 'brave' && c.apiKey) headers['x-subscription-token'] = c.apiKey
      const timeout = AbortSignal.timeout(TIMEOUT_MS)
      let res: Response
      try {
        // A redirect would resend the key header to wherever the server points.
        res = await fetch(url, { headers, redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
      } catch (e) {
        if (signal?.aborted) throw e
        throw fail(c, 'network', `${base}: ${(e as Error).cause ?? (e as Error).message}`)
      }
      let text: string
      try {
        text = await readText(c, res)
      } catch (e) {
        // Cut off halfway (server died, timeout) is the network, like a failed connection; Stop stays a Stop.
        if (signal?.aborted || e instanceof SearchError) throw e
        throw fail(c, 'network', `${base}: ${(e as Error).cause ?? (e as Error).message}`)
      }
      if (!res.ok) {
        const code = res.status === 401 || res.status === 403 ? 'auth' : res.status === 429 ? 'rateLimit' : 'server'
        // SearXNG answers 403 when the JSON format is not enabled in its settings.yml.
        throw fail(c, code, `HTTP ${res.status}: ${text}`)
      }
      let data: unknown
      try {
        data = JSON.parse(text)
      } catch {
        throw fail(c, 'badResponse', text)
      }
      type Raw = { url?: unknown; title?: unknown; description?: unknown; content?: unknown }
      const raw = (c.kind === 'brave' ? (data as { web?: { results?: unknown } })?.web?.results : (data as { results?: unknown })?.results) ?? []
      if (!Array.isArray(raw)) throw fail(c, 'badResponse', 'no results list')
      return (raw as Raw[]).flatMap((r) => (isWebUrl(r?.url) ? [{ url: r.url, title: clean(r.title, 300), snippet: clean(r.description ?? r.content, 1000) }] : [])).slice(0, n)
    }
  }
}

/** Results are untrusted: only absolute http(s) URLs are kept. */
const isWebUrl = (v: unknown): v is string => {
  if (typeof v !== 'string' || v.length > 2000) return false
  try {
    return ['http:', 'https:'].includes(new URL(v).protocol)
  } catch {
    return false
  }
}
// Brave marks query terms with <strong>; nothing here is rendered as HTML anyway.
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/<[^>]*>/g, '').trim().slice(0, max) : '')

// Same order as providers.ts: cut generously, mask the key, drop URL queries and fragments, then cut for real.
const DETAIL_MAX = 200
const URL_QUERY = /(https?:\/\/[^\s?#]*)[?#]\S*/gi
function fail(c: SearchConnection, code: SearchErrorCode, detail: string) {
  const key = c.apiKey ?? ''
  const masked = redactKey(detail.slice(0, DETAIL_MAX + 6 * key.length), c.apiKey)
  return new SearchError(code, masked.replace(URL_QUERY, '$1').slice(0, DETAIL_MAX))
}

async function readText(c: SearchConnection, res: Response): Promise<string> {
  if (!res.body) return ''
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return text + decoder.decode()
      total += value.byteLength
      if (total > MAX_BYTES) throw fail(c, 'badResponse', `body larger than ${MAX_BYTES} bytes`)
      text += decoder.decode(value, { stream: true })
    }
  } finally {
    reader.cancel().catch(() => {})
  }
}
