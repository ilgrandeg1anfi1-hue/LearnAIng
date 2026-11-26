// Model providers over plain fetch + SSE, no SDKs. Two wire protocols cover every supported service
// (OpenAI, OpenRouter, Ollama, LM Studio… speak "openai-compatible"). No electron import: Vitest runs it.
// The API key arrives decrypted from index.ts and leaves only as a request header; error texts are redacted.
import { redactKey } from './security'

export type Kind = 'openai-compatible' | 'anthropic'
export const kinds: readonly Kind[] = ['openai-compatible', 'anthropic']
export type Connection = { kind: Kind; baseUrl: string; apiKey?: string }
export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string }
/** `onTruncated`: called when the model stopped at `maxTokens`, so the answer is incomplete. */
export type StreamOptions = { model: string; json?: boolean; maxTokens: number; signal?: AbortSignal; onTruncated?: () => void }
/** What a model listing tells us; anything missing stays unknown in the registry. */
export type Discovered = { name: string; context?: number; costIn?: number; costOut?: number; json?: boolean }

/** The one interface the rest of the app (and test fakes) uses. */
export type Provider = {
  /** Yields text deltas; rejects with ProviderError, or with an AbortError when `signal` fires. */
  stream(messages: ChatMessage[], opts: StreamOptions): AsyncGenerator<string>
  models(signal?: AbortSignal): Promise<Discovered[]>
}

export type ErrorCode = 'network' | 'auth' | 'notFound' | 'rateLimit' | 'request' | 'server' | 'badResponse'
export class ProviderError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly detail: string
  ) {
    super(`${code}: ${detail}`)
  }
}

const ANTHROPIC_VERSION = '2026-10-21'
const JSON_INSTRUCTION = 'Reply with a single valid JSON value and nothing else.'
const MODELS_TIMEOUT = 10_000
const MAX_MODELS = 2000
// Byte caps: a malicious or broken server must not exhaust memory. Listings are a few MB at most.
const LIST_MAX_BYTES = 8 * 1024 * 1024
const ERROR_MAX_BYTES = 64 * 1024
const STREAM_MAX_BYTES = 16 * 1024 * 1024

export function connect(c: Connection): Provider {
  return c.kind === 'anthropic' ? anthropic(c) : openaiCompatible(c)
}

function openaiCompatible(c: Connection): Provider {
  const headers: Record<string, string> = c.apiKey ? { authorization: `Bearer ${c.apiKey}` } : {}
  return {
    async *stream(messages, { model, json, maxTokens, signal, onTruncated }) {
      const body = {
        model,
        messages: json ? [{ role: 'system', content: JSON_INSTRUCTION }, ...messages] : messages,
        stream: true,
        ...(json && { response_format: { type: 'json_object' } })
      }
      let res: Response
      try {
        res = await request(c, '/chat/completions', headers, { ...body, max_tokens: maxTokens }, signal)
      } catch (e) {
        // OpenAI reasoning models reject max_tokens, while Ollama and LM Studio only know max_tokens.
        if (!(e instanceof ProviderError && e.code === 'request' && e.detail.includes('max_completion_tokens'))) throw e
        res = await request(c, '/chat/completions', headers, { ...body, max_completion_tokens: maxTokens }, signal)
      }
      let finished = false
      for await (const data of sse(c, res)) {
        if (data === '[DONE]') return
        const chunk = parse(c, data) as { error?: { message?: string }; choices?: { delta?: { content?: unknown }; finish_reason?: unknown }[] }
        if (chunk.error) throw fail(c, 'server', chunk.error.message ?? data)
        const reason = chunk.choices?.[0]?.finish_reason
        if (reason === 'length') onTruncated?.()
        if (typeof reason === 'string' && reason) finished = true
        const text = chunk.choices?.[0]?.delta?.content
        if (typeof text === 'string' && text) yield text
      }
      // Neither [DONE] nor a finish reason: the connection dropped, and the partial text must not pass as complete.
      if (!finished) throw fail(c, 'network', 'stream ended before [DONE]')
    },
    async models(signal = AbortSignal.timeout(MODELS_TIMEOUT)) {
      const res = await request(c, '/models', headers, undefined, signal)
      // Extra fields are OpenRouter's; other servers list ids only.
      type Listed = { id?: unknown; context_length?: unknown; pricing?: { prompt?: unknown; completion?: unknown }; supported_parameters?: unknown }
      return listed<Listed>(c, await readText(c, res, LIST_MAX_BYTES)).map((m) => ({
        name: m.id as string,
        context: positive(m.context_length),
        costIn: perMillion(m.pricing?.prompt),
        costOut: perMillion(m.pricing?.completion),
        json: Array.isArray(m.supported_parameters) ? m.supported_parameters.includes('response_format') : undefined
      }))
    }
  }
}

function anthropic(c: Connection): Provider {
  const headers: Record<string, string> = { 'anthropic-version': ANTHROPIC_VERSION, ...(c.apiKey ? { 'x-api-key': c.apiKey } : {}) }
  return {
    async *stream(messages, { model, json, maxTokens, signal, onTruncated }) {
      // No prefill on current models: JSON is asked for in the system prompt.
      const all: ChatMessage[] = json ? [{ role: 'system', content: JSON_INSTRUCTION }, ...messages] : messages
      const system = all.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n')
      const body = { model, max_tokens: maxTokens, stream: true, messages: all.filter((m) => m.role !== 'system'), ...(system ? { system } : {}) }
      const res = await request(c, '/messages', headers, body, signal)
      for await (const data of sse(c, res)) {
        const event = parse(c, data) as { type?: string; delta?: { type?: string; text?: unknown; stop_reason?: unknown }; error?: { message?: string } }
        if (event.type === 'error') throw fail(c, 'server', event.error?.message ?? data)
        if (event.type === 'message_delta' && event.delta?.stop_reason === 'max_tokens') onTruncated?.()
        if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta' && typeof event.delta.text === 'string') {
          yield event.delta.text
        }
        if (event.type === 'message_stop') return
      }
      // Without message_stop the answer was cut off: do not present the partial text as complete.
      throw fail(c, 'network', 'stream ended before message_stop')
    },
    async models(signal = AbortSignal.timeout(MODELS_TIMEOUT)) {
      const res = await request(c, '/models?limit=1000', headers, undefined, signal)
      return listed<{ id?: unknown; max_input_tokens?: unknown }>(c, await readText(c, res, LIST_MAX_BYTES)).map((m) => ({
        name: m.id as string,
        context: positive(m.max_input_tokens)
      }))
    }
  }
}

/** GET (no body) or JSON POST. Non-2xx and transport failures become ProviderError; aborts pass through. */
async function request(c: Connection, path: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal) {
  const url = c.baseUrl.replace(/\/+$/, '') + path
  let res: Response
  try {
    res = await fetch(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? headers : { ...headers, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
      // A redirect would resend the key header to wherever the server points.
      redirect: 'error'
    })
  } catch (e) {
    if (isAbort(e)) throw e
    throw fail(c, 'network', `${url}: ${reason(e)}`)
  }
  if (!res.ok) throw fail(c, statusCode(res.status), `HTTP ${res.status}: ${await errorText(c, res)}`)
  return res
}

/** Whole body as text, at most `max` bytes. Transport failures become ProviderError; aborts pass through. */
async function readText(c: Connection, res: Response, max: number): Promise<string> {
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
      if (total > max) throw fail(c, 'badResponse', `body larger than ${max} bytes`)
      text += decoder.decode(value, { stream: true })
    }
  } catch (e) {
    if (isAbort(e) || e instanceof ProviderError) throw e
    throw fail(c, 'network', reason(e))
  } finally {
    reader.cancel().catch(() => {})
  }
}

/**
 * Server-sent events → the `data` of each event (multi-line data joined with \n).
 * Total size is capped; the connection is released when the consumer stops (early return, abort, end).
 */
async function* sse(c: Connection, res: Response): AsyncGenerator<string> {
  if (!res.body) throw fail(c, 'badResponse', 'empty body')
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let data: string[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      let text: string
      if (done) {
        // A final line or event without its newline still counts: the extra \n\n closes it.
        text = decoder.decode() + '\n\n'
      } else {
        total += value.byteLength
        if (total > STREAM_MAX_BYTES) throw fail(c, 'badResponse', `stream larger than ${STREAM_MAX_BYTES} bytes`)
        // stream: true keeps a UTF-8 sequence cut between two chunks intact.
        text = decoder.decode(value, { stream: true })
      }
      // Split on \n only: a \r\n cut between two chunks then still ends one line, not two.
      const lines = (buffer + text).split('\n')
      buffer = lines.pop()!
      for (const raw of lines) {
        const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw
        if (line === '') {
          if (data.length) yield data.join('\n')
          data = []
        } else if (line.startsWith('data:')) {
          data.push(line.slice(line.startsWith('data: ') ? 6 : 5))
        }
        // "event:", "id:", "retry:" and ":" comments carry nothing we need.
      }
      if (done) return
    }
  } catch (e) {
    if (isAbort(e) || e instanceof ProviderError) throw e
    throw fail(c, 'network', reason(e))
  } finally {
    reader.cancel().catch(() => {})
  }
}

function parse(c: Connection, text: string): unknown {
  try {
    const value: unknown = JSON.parse(text)
    if (typeof value === 'object' && value !== null) return value
  } catch {
    // reported below
  }
  throw fail(c, 'badResponse', text)
}

/** Model listing `{ data: [{ id, … }] }`, keeping only entries with a sane string id. */
function listed<T extends { id?: unknown }>(c: Connection, text: string): T[] {
  const { data } = parse(c, text) as { data?: unknown }
  if (!Array.isArray(data)) throw fail(c, 'badResponse', text)
  return data.filter((m): m is T => typeof m?.id === 'string' && m.id !== '' && m.id.length <= 200).slice(0, MAX_MODELS)
}

/** The provider's own error message when it sent one, else the raw body. */
async function errorText(c: Connection, res: Response): Promise<string> {
  // An oversized or unreadable error body is dropped: the status text stands in for it.
  const text = await readText(c, res, ERROR_MAX_BYTES).catch((e: unknown) => {
    if (isAbort(e)) throw e
    return ''
  })
  let message: unknown = text
  try {
    const body = JSON.parse(text)
    message = body?.error?.message ?? body?.message ?? body?.error ?? text
  } catch {
    // not JSON: keep the text
  }
  return (typeof message === 'string' ? message : JSON.stringify(message)) || res.statusText
}

/**
 * Every error leaves here with the key redacted, even if the server echoed it back whole, partly, JSON-escaped or URL-encoded.
 * Cut generously first (bounded work), mask, drop URL queries and fragments, then cut for real: a key straddling the cut must not leave its first characters behind.
 */
const DETAIL_MAX = 200
const URL_QUERY = /(https?:\/\/[^\s?#]*)[?#]\S*/gi
function fail(c: Connection, code: ErrorCode, detail: unknown): ProviderError {
  const text = String(detail) // stream error events may carry a non-string message
  const key = c.apiKey ?? ''
  const masked = redactKey(text.slice(0, DETAIL_MAX + 6 * key.length), c.apiKey)
  return new ProviderError(code, masked.replace(URL_QUERY, '$1').slice(0, DETAIL_MAX))
}

const statusCode = (status: number): ErrorCode =>
  status === 401 || status === 403 ? 'auth' : status === 404 ? 'notFound' : status === 429 ? 'rateLimit' : status < 500 ? 'request' : 'server'

const isAbort = (e: unknown) => e instanceof Error && e.name === 'AbortError'

// fetch failures hide the useful part (ECONNREFUSED, ENOTFOUND, timeout) in `cause`.
// localhost tries IPv4 and IPv6: the cause is then an AggregateError with an empty message, so its first error is used.
const reason = (e: unknown): string => {
  if (!(e instanceof Error)) return String(e)
  const cause = e.cause instanceof AggregateError ? e.cause.errors[0] : e.cause
  return cause instanceof Error && cause.message ? cause.message : e.message
}

const positive = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : undefined)

/** OpenRouter prices are USD per token as strings ("0.000003"); the registry keeps USD per million. */
function perMillion(v: unknown): number | undefined {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 1e10) / 1e4 : undefined
}

/**
 * Aborts after `ms` without any output: a request that hangs is cut off, one that is still writing (a long report from
 * a slow local model) is not. `touch()` on every delta; `clear()` when the request ends.
 */
export function idleTimeout(ms: number): { signal: AbortSignal; touch: () => void; clear: () => void } {
  const controller = new AbortController()
  let timer = setTimeout(() => controller.abort(), ms)
  return {
    signal: controller.signal,
    touch: () => {
      clearTimeout(timer)
      if (!controller.signal.aborted) timer = setTimeout(() => controller.abort(), ms)
    },
    clear: () => clearTimeout(timer)
  }
}
