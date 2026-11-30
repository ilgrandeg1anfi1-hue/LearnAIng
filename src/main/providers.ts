// Model providers over plain fetch + SSE, no SDKs. Three wire protocols cover every supported service
// (OpenAI, OpenRouter, Ollama, LM Studio… speak "openai-compatible"; Google Gemini has its own, ADR 022). No electron import: Vitest runs it.
// The API key arrives decrypted from index.ts and leaves only as a request header; error texts are redacted.
import { redactKey } from './security'

export type Kind = 'openai-compatible' | 'anthropic' | 'gemini'
export const kinds: readonly Kind[] = ['openai-compatible', 'anthropic', 'gemini']
export type Connection = { kind: Kind; baseUrl: string; apiKey?: string }
export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string }
/**
 * `onTruncated`: called when the model stopped at `maxTokens`, so the answer is incomplete.
 * `onOutputTokens`: the output tokens the provider billed (thinking included), when it reports them (Gemini only).
 */
export type StreamOptions = {
  model: string
  json?: boolean
  maxTokens: number
  signal?: AbortSignal
  onTruncated?: () => void
  onOutputTokens?: (tokens: number) => void
}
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
  return c.kind === 'anthropic' ? anthropic(c) : c.kind === 'gemini' ? gemini(c) : openaiCompatible(c)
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
        // Blocked by the provider's filter: what came before must not pass as a complete answer (as with Gemini).
        if (reason === 'content_filter') throw fail(c, 'request', 'finish reason content_filter')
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
        if (event.type === 'message_delta' && event.delta?.stop_reason === 'refusal') throw fail(c, 'request', 'stop reason refusal')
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

// Gemini API (generativelanguage.googleapis.com/v1beta): streamGenerateContent over SSE, the key in a header (never in the URL).
// Every stream ends with a chunk carrying finishReason; MAX_TOKENS and CONTINUATION mean the answer is incomplete, any other
// reason but STOP means the answer was blocked or broken (safety, recitation…) and must not pass as complete.
const GEMINI_TRUNCATED = ['MAX_TOKENS', 'CONTINUATION']
const GEMINI_PAGES = 10
// Google asks clients to back off on 429 and 5xx: two retries of the opening request, before any output.
const GEMINI_RETRY_MS = [1_000, 2_000]

function gemini(c: Connection): Provider {
  const headers: Record<string, string> = c.apiKey ? { 'x-goog-api-key': c.apiKey } : {}
  return {
    async *stream(messages, { model, json, maxTokens, signal, onTruncated, onOutputTokens }) {
      const system = [...(json ? [JSON_INSTRUCTION] : []), ...messages.filter((m) => m.role === 'system').map((m) => m.content)]
      const body = {
        contents: messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
        ...(system.length && { systemInstruction: { parts: [{ text: system.join('\n\n') }] } }),
        generationConfig: { maxOutputTokens: maxTokens, ...(json && { responseMimeType: 'application/json' }) }
      }
      const res = await geminiRequest(c, `/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, headers, body, signal)
      type Chunk = {
        error?: { message?: string }
        promptFeedback?: { blockReason?: unknown }
        candidates?: { content?: { parts?: { text?: unknown; thought?: unknown }[] }; finishReason?: unknown }[]
        usageMetadata?: { candidatesTokenCount?: unknown; thoughtsTokenCount?: unknown }
      }
      let finished = false
      let output: number | undefined
      for await (const data of sse(c, res)) {
        const chunk = parse(c, data) as Chunk
        if (chunk.error) throw fail(c, 'server', chunk.error.message ?? data)
        if (chunk.promptFeedback?.blockReason) throw fail(c, 'request', `prompt blocked: ${String(chunk.promptFeedback.blockReason)}`)
        // Counts are cumulative: the last chunk's are the call's.
        const usage = chunk.usageMetadata
        if (usage) output = (positive(usage.candidatesTokenCount) ?? 0) + (positive(usage.thoughtsTokenCount) ?? 0)
        const candidate = chunk.candidates?.[0]
        // Thought parts (only sent when asked for) are the model's reasoning, not the answer.
        for (const part of candidate?.content?.parts ?? []) if (part?.thought !== true && typeof part?.text === 'string' && part.text) yield part.text
        const reason = candidate?.finishReason
        if (typeof reason === 'string' && reason) {
          if (GEMINI_TRUNCATED.includes(reason)) onTruncated?.()
          else if (reason !== 'STOP') throw fail(c, 'request', `finish reason ${reason}`)
          finished = true
        }
      }
      // Without a finish reason the connection dropped: do not present the partial text as complete.
      if (!finished) throw fail(c, 'network', 'stream ended before a finish reason')
      if (output) onOutputTokens?.(output)
    },
    async models(signal = AbortSignal.timeout(MODELS_TIMEOUT)) {
      type Listed = { name?: unknown; inputTokenLimit?: unknown; supportedGenerationMethods?: unknown }
      const found: Discovered[] = []
      let token = ''
      for (let page = 0; page < GEMINI_PAGES && found.length < MAX_MODELS; page++) {
        const query = `?pageSize=1000${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`
        const text = await readText(c, await geminiRequest(c, `/models${query}`, headers, undefined, signal), LIST_MAX_BYTES)
        const { models = [], nextPageToken } = parse(c, text) as { models?: unknown; nextPageToken?: unknown }
        if (!Array.isArray(models)) throw fail(c, 'badResponse', text)
        for (const m of models as Listed[]) {
          const name = typeof m?.name === 'string' ? m.name.replace(/^models\//, '') : ''
          // Embedding, TTS-only and other models without generateContent cannot chat.
          const chats = Array.isArray(m?.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent')
          if (name && name.length <= 200 && chats) found.push({ name, context: positive(m.inputTokenLimit) })
        }
        if (typeof nextPageToken !== 'string' || !nextPageToken) break
        token = nextPageToken
      }
      return found.slice(0, MAX_MODELS)
    }
  }
}

/**
 * `request` with Gemini's quirks: a wrong key comes back as 400 INVALID_ARGUMENT "API key not valid", so it is reported as
 * `auth`; rate limits and server errors are retried with a backoff before giving up (the caller may still fall back).
 */
async function geminiRequest(c: Connection, path: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await request(c, path, headers, body, signal)
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e
      if (e.code === 'request' && /api key/i.test(e.detail)) throw new ProviderError('auth', e.detail)
      if ((e.code !== 'rateLimit' && e.code !== 'server') || attempt >= GEMINI_RETRY_MS.length) throw e
      await wait(GEMINI_RETRY_MS[attempt], signal)
    }
  }
}

/** Resolves after `ms`; rejects at once, like fetch, with the signal's reason when it fires. */
function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const abort = () => {
      clearTimeout(timer)
      reject(signal!.reason)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', abort, { once: true })
  })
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
  // A server that ignores stream: true sends one JSON body: that is not a dropped connection, and retrying will not help.
  if (res.headers.get('content-type')?.includes('application/json')) throw fail(c, 'badResponse', 'a JSON body instead of a stream (streaming not supported)')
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
