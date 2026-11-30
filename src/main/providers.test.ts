import { createServer, type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { connect, idleTimeout, ProviderError, type ChatMessage, type Connection } from './providers'
import { KEY_FRAGMENT_MIN } from './security'

// Mock HTTP server: each test sets `handler`; every request is recorded in `seen`.
type Handler = (req: IncomingMessage, res: ServerResponse) => void
let handler: Handler
let server: Server
let base: string
const seen: { method?: string; url?: string; headers: IncomingHttpHeaders; body: string }[] = []

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = ''
    req.on('data', (d) => (body += d))
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body })
      handler(req, res)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
})
afterAll(() => new Promise((resolve) => server.close(resolve)))
beforeEach(() => {
  seen.length = 0
})
afterEach(() => {
  server.closeAllConnections()
  vi.unstubAllGlobals()
})

const KEY = 'sk-test-SECRET-0123456789' // gitleaks:allow (fake key, only sent to the local mock)
const ESC_KEY = 'sk-test-FAKE"q\\7Zp9Lm2Xw4Rt8Vb6' // gitleaks:allow (fake key with the characters JSON and URLs escape)
const openai = (c: Partial<Connection> = {}) => connect({ kind: 'openai-compatible', baseUrl: base, apiKey: KEY, ...c })
const anthropic = () => connect({ kind: 'anthropic', baseUrl: base, apiKey: KEY })
const chat: ChatMessage[] = [{ role: 'user', content: 'Ciao' }]

async function collect(gen: AsyncGenerator<string>) {
  let text = ''
  for await (const t of gen) text += t
  return text
}

function events(res: ServerResponse, datas: unknown[]) {
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  for (const d of datas) res.write(`data: ${typeof d === 'string' ? d : JSON.stringify(d)}\n\n`)
  res.end()
}

const delta = (content: string) => ({ choices: [{ delta: { content } }] })

/** Error thrown by `p` (fails the test if it resolves). */
async function failure(p: Promise<unknown>): Promise<ProviderError> {
  const e = await p.then(
    () => undefined,
    (e: unknown) => e
  )
  expect(e).toBeInstanceOf(ProviderError)
  return e as ProviderError
}

/** True if `text` holds a run of KEY_FRAGMENT_MIN characters of `key`, plain, JSON-escaped or URL-encoded. */
function leaksKey(text: string, key: string): boolean {
  return [key, JSON.stringify(key).slice(1, -1), encodeURIComponent(key)].some((form) => {
    for (let i = 0; i + KEY_FRAGMENT_MIN <= form.length; i++) if (text.includes(form.slice(i, i + KEY_FRAGMENT_MIN))) return true
    return false
  })
}

describe('openai-compatible', () => {
  it('streams deltas and sends the expected request', async () => {
    handler = (_req, res) =>
      events(res, [{ choices: [{ delta: { role: 'assistant' } }] }, delta('Ciao, '), delta('mondo'), { choices: [{ delta: {}, finish_reason: 'stop' }] }, '[DONE]'])
    expect(await collect(openai().stream(chat, { model: 'm1', maxTokens: 100 }))).toBe('Ciao, mondo')
    expect(seen).toHaveLength(1)
    expect(seen[0]).toMatchObject({ method: 'POST', url: '/v1/chat/completions' })
    expect(seen[0].headers.authorization).toBe(`Bearer ${KEY}`)
    expect(JSON.parse(seen[0].body)).toEqual({ model: 'm1', messages: chat, stream: true, max_tokens: 100 })
  })

  it('reports an answer cut off at the token limit', async () => {
    let cut = 0
    handler = (_req, res) => events(res, [delta('parz'), { choices: [{ delta: {}, finish_reason: 'length' }] }, '[DONE]'])
    expect(await collect(openai().stream(chat, { model: 'm', maxTokens: 5, onTruncated: () => cut++ }))).toBe('parz')
    expect(cut).toBe(1)
    handler = (_req, res) => events(res, [delta('ok'), { choices: [{ delta: {}, finish_reason: 'stop' }] }, '[DONE]'])
    await collect(openai().stream(chat, { model: 'm', maxTokens: 5, onTruncated: () => cut++ }))
    expect(cut).toBe(1)
  })

  it('sends no authorization header without a key (local servers)', async () => {
    handler = (_req, res) => events(res, [delta('ok'), '[DONE]'])
    await collect(openai({ apiKey: undefined }).stream(chat, { model: 'm', maxTokens: 10 }))
    expect(seen[0].headers.authorization).toBeUndefined()
  })

  it('json mode asks for a JSON object', async () => {
    handler = (_req, res) => events(res, [delta('{}'), '[DONE]'])
    await collect(openai().stream(chat, { model: 'm', maxTokens: 10, json: true }))
    const body = JSON.parse(seen[0].body)
    expect(body.response_format).toEqual({ type: 'json_object' })
    expect(body.messages[0]).toMatchObject({ role: 'system', content: expect.stringContaining('JSON') })
    expect(body.messages.slice(1)).toEqual(chat)
  })

  it('retries with max_completion_tokens when the model rejects max_tokens', async () => {
    handler = (_req, res) => {
      if (JSON.parse(seen.at(-1)!.body).max_tokens) {
        res.writeHead(400, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { message: "Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens' instead." } }))
      } else events(res, [delta('ok'), '[DONE]'])
    }
    expect(await collect(openai().stream(chat, { model: 'm', maxTokens: 50 }))).toBe('ok')
    expect(seen).toHaveLength(2)
    const retry = JSON.parse(seen[1].body)
    expect(retry.max_completion_tokens).toBe(50)
    expect(retry).not.toHaveProperty('max_tokens')
  })

  it('handles events split anywhere, CRLF and multibyte text', async () => {
    const text = 'Perché 日本 🙂'
    const bytes = new TextEncoder().encode(
      `: keep-alive\r\n\r\nevent: x\r\ndata: ${JSON.stringify(delta(text))}\r\n\r\ndata: ${JSON.stringify(delta('!'))}\n\ndata: [DONE]\n\n`
    )
    // One byte per chunk: every boundary (inside \r\n, inside a UTF-8 sequence) gets exercised.
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const b of bytes) controller.enqueue(new Uint8Array([b]))
        controller.close()
      }
    })
    vi.stubGlobal('fetch', async () => new Response(body, { status: 200 }))
    expect(await collect(openai().stream(chat, { model: 'm', maxTokens: 10 }))).toBe(text + '!')
  })

  it('reports an error sent inside the stream', async () => {
    handler = (_req, res) => events(res, [delta('a'), { error: { message: 'upstream exploded' } }])
    const e = await failure(collect(openai().stream(chat, { model: 'm', maxTokens: 10 })))
    expect(e).toMatchObject({ code: 'server', detail: 'upstream exploded' })
  })

  it('reports data that is not JSON', async () => {
    handler = (_req, res) => events(res, ['<html>'])
    expect((await failure(collect(openai().stream(chat, { model: 'm', maxTokens: 10 })))).code).toBe('badResponse')
  })

  it('stops a stream that exceeds the size cap', async () => {
    // 17 MiB of ':' with no newline: the cap must trip before the whole body is buffered.
    let sent = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent++ < 17) controller.enqueue(new Uint8Array(1 << 20).fill(0x3a))
        else controller.close()
      }
    })
    vi.stubGlobal('fetch', async () => new Response(body, { status: 200 }))
    expect((await failure(collect(openai().stream(chat, { model: 'm', maxTokens: 10 })))).code).toBe('badResponse')
    expect(sent).toBeLessThanOrEqual(18) // the reader was cancelled, not drained
  })

  it('lists models, with metadata when the server gives it (OpenRouter)', async () => {
    handler = (_req, res) =>
      res.end(
        JSON.stringify({
          data: [
            { id: 'plain' },
            { id: 'rich', context_length: 128000, pricing: { prompt: '0.000003', completion: '0.000015' }, supported_parameters: ['tools', 'response_format'] },
            { id: 'nojson', supported_parameters: ['tools'], pricing: { prompt: '-1' } },
            { id: 42 },
            { id: 'x'.repeat(201) }
          ]
        })
      )
    const models = await openai().models()
    expect(seen[0]).toMatchObject({ method: 'GET', url: '/v1/models' })
    expect(seen[0].headers.authorization).toBe(`Bearer ${KEY}`)
    expect(models).toEqual([
      { name: 'plain', context: undefined, costIn: undefined, costOut: undefined, json: undefined },
      { name: 'rich', context: 128000, costIn: 3, costOut: 15, json: true },
      { name: 'nojson', context: undefined, costIn: undefined, costOut: undefined, json: false }
    ])
  })
})

describe('anthropic', () => {
  it('streams text deltas only and sends the expected request', async () => {
    handler = (_req, res) =>
      events(res, [
        { type: 'message_start', message: { id: 'msg_1' } },
        { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
        { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'hidden' } },
        { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
        { type: 'ping' },
        { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Ciao' } },
        { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: '!' } },
        { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
        { type: 'message_stop' }
      ])
    const messages: ChatMessage[] = [{ role: 'system', content: 'Be brief.' }, ...chat, { role: 'assistant', content: 'Hi' }, { role: 'user', content: 'Again' }]
    expect(await collect(anthropic().stream(messages, { model: 'claude-x', maxTokens: 200 }))).toBe('Ciao!')
    expect(seen[0]).toMatchObject({ method: 'POST', url: '/v1/messages' })
    expect(seen[0].headers['x-api-key']).toBe(KEY)
    expect(seen[0].headers['anthropic-version']).toBe('2026-10-21')
    expect(seen[0].headers.authorization).toBeUndefined()
    expect(JSON.parse(seen[0].body)).toEqual({ model: 'claude-x', max_tokens: 200, stream: true, system: 'Be brief.', messages: messages.slice(1) })
  })

  it('reports an answer cut off at max_tokens', async () => {
    let cut = 0
    handler = (_req, res) =>
      events(res, [
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'parz' } },
        { type: 'message_delta', delta: { stop_reason: 'max_tokens' } },
        { type: 'message_stop' }
      ])
    expect(await collect(anthropic().stream(chat, { model: 'c', maxTokens: 5, onTruncated: () => cut++ }))).toBe('parz')
    expect(cut).toBe(1)
  })

  it('a refusal is an error, not a complete answer (audit 2026-11-30)', async () => {
    handler = (_req, res) =>
      events(res, [
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Non posso' } },
        { type: 'message_delta', delta: { stop_reason: 'refusal' } },
        { type: 'message_stop' }
      ])
    await expect(collect(anthropic().stream(chat, { model: 'c', maxTokens: 10 }))).rejects.toMatchObject({ code: 'request' })
  })

  it('json mode goes in the system prompt', async () => {
    handler = (_req, res) => events(res, [{ type: 'message_stop' }])
    await collect(anthropic().stream(chat, { model: 'c', maxTokens: 10, json: true }))
    const body = JSON.parse(seen[0].body)
    expect(body.system).toContain('JSON')
    expect(body.messages).toEqual(chat)
  })

  it('reports an error event in the stream', async () => {
    handler = (_req, res) => events(res, [{ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }])
    const e = await failure(collect(anthropic().stream(chat, { model: 'c', maxTokens: 10 })))
    expect(e).toMatchObject({ code: 'server', detail: 'Overloaded' })
  })

  it('reports a stream cut before message_stop instead of returning partial text', async () => {
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(`data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Ci' } })}\n\n`)
    }
    const e = await failure(collect(anthropic().stream(chat, { model: 'c', maxTokens: 10 })))
    expect(e).toMatchObject({ code: 'network', detail: 'stream ended before message_stop' })
  })

  it('reads a final event that has no trailing newline', async () => {
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(
        `data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Ciao' } })}\n\n` +
          `data: ${JSON.stringify({ type: 'message_stop' })}`
      )
    }
    expect(await collect(anthropic().stream(chat, { model: 'c', maxTokens: 10 }))).toBe('Ciao')
  })

  it('lists models with their context window', async () => {
    handler = (_req, res) => res.end(JSON.stringify({ data: [{ id: 'claude-a', max_input_tokens: 1000000 }, { id: 'claude-b' }], has_more: false }))
    expect(await anthropic().models()).toEqual([
      { name: 'claude-a', context: 1000000 },
      { name: 'claude-b', context: undefined }
    ])
    expect(seen[0].url).toBe('/v1/models?limit=1000')
    expect(seen[0].headers['x-api-key']).toBe(KEY)
  })
})

describe('errors', () => {
  it.each([
    [401, 'auth'],
    [403, 'auth'],
    [404, 'notFound'],
    [429, 'rateLimit'],
    [400, 'request'],
    [402, 'request'],
    [500, 'server'],
    [529, 'server']
  ])('HTTP %i → %s, with the provider message and the key masked', async (status, code) => {
    handler = (_req, res) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ type: 'error', error: { message: `Incorrect API key provided: ${KEY}` } }))
    }
    for (const p of [openai(), anthropic()]) {
      const e = await failure(collect(p.stream(chat, { model: 'm', maxTokens: 10 })))
      expect(e.code).toBe(code)
      expect(e.detail).toContain(`HTTP ${status}: Incorrect API key provided: ***`)
      expect(e.message + e.detail + String(e.stack)).not.toContain(KEY)
    }
  })

  it('masks a key echoed where the error detail is cut', async () => {
    // Key straddling the 200-character cut: masking after cutting would leak its first characters.
    const body = 'x'.repeat(190 - 'HTTP 401: '.length) + KEY
    handler = (_req, res) => {
      res.writeHead(401)
      res.end(body)
    }
    const e = await failure(collect(openai().stream(chat, { model: 'm', maxTokens: 10 })))
    expect(e.detail).toMatch(/x\*\*\*$/)
    expect(e.detail).not.toContain(KEY.slice(0, 6))
  })

  it('masks a partial OpenAI-style echo of a key with " and \\', async () => {
    const partial = `${ESC_KEY.slice(0, 12)}${'*'.repeat(16)}${ESC_KEY.slice(-4)}`
    handler = (_req, res) => {
      res.writeHead(401, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { message: `Incorrect API key provided: ${partial}` } }))
    }
    const e = await failure(collect(openai({ apiKey: ESC_KEY }).stream(chat, { model: 'm', maxTokens: 10 })))
    expect(e.detail).toBe('HTTP 401: Incorrect API key provided: ' + '*'.repeat(22)) // 3 + 16 + 3: the masks and the stars
    expect(leaksKey(e.message, ESC_KEY)).toBe(false)
    expect(e.detail.length).toBeLessThanOrEqual(200)
  })

  it('masks a key JSON-escaped inside an error object', async () => {
    handler = (_req, res) => {
      res.writeHead(401, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { code: 'invalid', detail: ESC_KEY } }))
    }
    const e = await failure(collect(openai({ apiKey: ESC_KEY }).stream(chat, { model: 'm', maxTokens: 10 })))
    expect(e.detail).toBe('HTTP 401: {"code":"invalid","detail":"***"}')
    expect(leaksKey(e.message, ESC_KEY)).toBe(false)
  })

  it('masks a partial key straddling the 200-character cut', async () => {
    // The key starts at character 195: cutting before masking would leave 'sk-te' in the detail.
    const prefix = 'HTTP 401: '
    handler = (_req, res) => {
      res.writeHead(401)
      res.end('x'.repeat(195 - prefix.length) + ESC_KEY)
    }
    const e = await failure(collect(openai({ apiKey: ESC_KEY }).stream(chat, { model: 'm', maxTokens: 10 })))
    expect(e.detail).toBe(prefix + 'x'.repeat(185) + '***')
    expect(e.detail.length).toBeLessThanOrEqual(200)
    expect(leaksKey(e.message, ESC_KEY)).toBe(false)
  })

  it('keeps a plain-text error body', async () => {
    handler = (_req, res) => {
      res.writeHead(502)
      res.end('Bad gateway')
    }
    expect(await failure(openai().models())).toMatchObject({ code: 'server', detail: 'HTTP 502: Bad gateway' })
  })

  it('drops the query string and fragment of URLs in the error detail', async () => {
    handler = (_req, res) => {
      res.writeHead(502)
      res.end('Upstream https://proxy.example/v1/x?token=abc&n=1#frag failed')
    }
    expect(await failure(openai().models())).toMatchObject({ code: 'server', detail: 'HTTP 502: Upstream https://proxy.example/v1/x failed' })
  })

  it('caps a model listing that is too large', async () => {
    handler = (_req, res) => res.end('x'.repeat(9 * 1024 * 1024))
    expect((await failure(openai().models())).code).toBe('badResponse')
  })

  it('drops an oversized error body and keeps the status text', async () => {
    handler = (_req, res) => {
      res.writeHead(500, 'Oops')
      res.end('x'.repeat(100_000))
    }
    expect(await failure(openai().models())).toMatchObject({ code: 'server', detail: 'HTTP 500: Oops' })
  })

  it('names the error hidden in an AggregateError cause (localhost IPv4/IPv6)', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('fetch failed', { cause: new AggregateError([Object.assign(new Error('connect ECONNREFUSED ::1:11434'), { code: 'ECONNREFUSED' })], '') })
    })
    const e = await failure(openai({ baseUrl: 'http://localhost:11434/v1' }).models())
    expect(e.code).toBe('network')
    expect(e.detail).toContain('ECONNREFUSED')
  })

  it('reports a server that is not running', async () => {
    const closed = createServer()
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve))
    const port = (closed.address() as AddressInfo).port
    await new Promise((resolve) => closed.close(resolve))
    const e = await failure(openai({ baseUrl: `http://127.0.0.1:${port}/v1` }).models())
    expect(e.code).toBe('network')
    expect(e.detail).toContain('ECONNREFUSED')
  })

  it('never follows a redirect (it would carry the key elsewhere)', async () => {
    handler = (req, res) => {
      if (req.url === '/v1/chat/completions') {
        res.writeHead(307, { location: '/elsewhere' })
        res.end()
      } else events(res, [delta('leaked'), '[DONE]'])
    }
    expect((await failure(collect(openai().stream(chat, { model: 'm', maxTokens: 10 })))).code).toBe('network')
    expect(seen.map((r) => r.url)).toEqual(['/v1/chat/completions'])
  })

  it('times out a model listing that never answers', async () => {
    handler = () => {} // never responds
    const e = await failure(openai().models(AbortSignal.timeout(200)))
    expect(e.code).toBe('network')
  })
})

describe('abort', () => {
  it('stops the stream mid-answer and closes the connection', async () => {
    let closed!: Promise<void>
    handler = (_req, res) => {
      closed = new Promise((resolve) => res.on('close', () => resolve()))
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write(`data: ${JSON.stringify(delta('first'))}\n\n`) // and then nothing: a slow model
    }
    const controller = new AbortController()
    const received: string[] = []
    const run = (async () => {
      for await (const t of openai().stream(chat, { model: 'm', maxTokens: 10, signal: controller.signal })) {
        received.push(t)
        controller.abort()
      }
    })()
    await expect(run).rejects.toMatchObject({ name: 'AbortError' })
    expect(received).toEqual(['first'])
    await closed
  })

  it('aborts before the server answers', async () => {
    handler = () => {}
    const controller = new AbortController()
    const run = collect(anthropic().stream(chat, { model: 'c', maxTokens: 10, signal: controller.signal }))
    setTimeout(() => controller.abort(), 50)
    await expect(run).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('openai-compatible: a stream cut off (QA 2026-11-23)', () => {
  it('a stream that ends without [DONE] or a finish reason is an error, not a complete answer', async () => {
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(`data: ${JSON.stringify(delta('Il '))}\n\ndata: ${JSON.stringify(delta('mondo'))}\n\n`)
    }
    await expect(collect(openai().stream(chat, { model: 'm', maxTokens: 10 }))).rejects.toMatchObject({ code: 'network' })
  })

  it('an answer stopped by the content filter is an error, not a complete answer (audit 2026-11-30)', async () => {
    handler = (_req, res) => events(res, [delta('Il '), { choices: [{ delta: {}, finish_reason: 'content_filter' }] }])
    await expect(collect(openai().stream(chat, { model: 'm', maxTokens: 10 }))).rejects.toMatchObject({ code: 'request' })
  })

  it('a server that ignores stream: true and answers with one JSON body is a bad response, not a dropped connection', async () => {
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }))
    }
    await expect(collect(openai().stream(chat, { model: 'm', maxTokens: 10 }))).rejects.toMatchObject({ code: 'badResponse' })
  })

  it('a finish reason without [DONE] is a complete answer', async () => {
    handler = (_req, res) => events(res, [delta('ok'), { choices: [{ delta: {}, finish_reason: 'stop' }] }])
    expect(await collect(openai().stream(chat, { model: 'm', maxTokens: 10 }))).toBe('ok')
  })
})

describe('idleTimeout', () => {
  afterEach(() => vi.useRealTimers())

  it('fires only after a silence as long as the limit, however long the output goes on', () => {
    vi.useFakeTimers()
    const idle = idleTimeout(1_000)
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(900)
      idle.touch() // a delta
    }
    expect(idle.signal.aborted).toBe(false) // 9 s of output, never 1 s of silence
    vi.advanceTimersByTime(1_000)
    expect(idle.signal.aborted).toBe(true)
    const done = idleTimeout(1_000)
    done.clear()
    vi.advanceTimersByTime(5_000)
    expect(done.signal.aborted).toBe(false)
  })
})

describe('gemini', () => {
  const gemini = (apiKey = KEY) => connect({ kind: 'gemini', baseUrl: base, apiKey })
  const part = (text: string, finishReason?: string, extra: object = {}) => ({
    candidates: [{ content: { role: 'model', parts: [{ text }] }, ...(finishReason && { finishReason }) }],
    ...extra
  })
  const status = (code: number, body: unknown) => (_req: IncomingMessage, res: ServerResponse) => {
    res.writeHead(code, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
  }

  it('streams the answer text, skips thought parts, reports billed output and sends the expected request', async () => {
    handler = (_req, res) =>
      events(res, [
        { candidates: [{ content: { role: 'model', parts: [{ text: 'hidden', thought: true }, { text: 'Ciao' }] } }], usageMetadata: { candidatesTokenCount: 1, thoughtsTokenCount: 30 } },
        part('!', 'STOP', { usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 2, thoughtsTokenCount: 40, totalTokenCount: 54 } })
      ])
    const messages: ChatMessage[] = [{ role: 'system', content: 'Be brief.' }, ...chat, { role: 'assistant', content: 'Hi' }, { role: 'user', content: 'Again' }]
    const billed: number[] = []
    expect(await collect(gemini().stream(messages, { model: 'gemini-x', maxTokens: 200, onOutputTokens: (n) => billed.push(n) }))).toBe('Ciao!')
    expect(billed).toEqual([42]) // once, the final count: answer + thinking
    expect(seen[0]).toMatchObject({ method: 'POST', url: '/v1/models/gemini-x:streamGenerateContent?alt=sse' })
    expect(seen[0].headers['x-goog-api-key']).toBe(KEY)
    expect(seen[0].headers.authorization).toBeUndefined()
    expect(seen[0].url).not.toContain(KEY)
    expect(JSON.parse(seen[0].body)).toEqual({
      contents: [
        { role: 'user', parts: [{ text: 'Ciao' }] },
        { role: 'model', parts: [{ text: 'Hi' }] },
        { role: 'user', parts: [{ text: 'Again' }] }
      ],
      systemInstruction: { parts: [{ text: 'Be brief.' }] },
      generationConfig: { maxOutputTokens: 200 }
    })
  })

  it('json mode asks for application/json and says so in the system instruction', async () => {
    handler = (_req, res) => events(res, [part('{}', 'STOP')])
    await collect(gemini().stream(chat, { model: 'g', maxTokens: 10, json: true }))
    const body = JSON.parse(seen[0].body)
    expect(body.generationConfig).toEqual({ maxOutputTokens: 10, responseMimeType: 'application/json' })
    expect(body.systemInstruction.parts[0].text).toContain('JSON')
  })

  it('reports an answer cut off at maxOutputTokens', async () => {
    let cut = 0
    handler = (_req, res) => events(res, [part('parz', 'MAX_TOKENS')])
    expect(await collect(gemini().stream(chat, { model: 'g', maxTokens: 5, onTruncated: () => cut++ }))).toBe('parz')
    expect(cut).toBe(1)
  })

  it('a blocked answer or prompt is an error, never a complete answer', async () => {
    handler = (_req, res) => events(res, [part('Inizio', 'SAFETY')])
    expect(await failure(collect(gemini().stream(chat, { model: 'g', maxTokens: 10 })))).toMatchObject({ code: 'request', detail: 'finish reason SAFETY' })
    handler = (_req, res) => events(res, [{ promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } }])
    expect(await failure(collect(gemini().stream(chat, { model: 'g', maxTokens: 10 })))).toMatchObject({
      code: 'request',
      detail: 'prompt blocked: PROHIBITED_CONTENT'
    })
  })

  it('a stream that ends without a finish reason is an error', async () => {
    handler = (_req, res) => events(res, [part('Il '), part('mondo')])
    expect(await failure(collect(gemini().stream(chat, { model: 'g', maxTokens: 10 })))).toMatchObject({ code: 'network' })
  })

  it('an error object in the stream is reported', async () => {
    handler = (_req, res) => events(res, [{ error: { code: 500, message: 'Internal', status: 'INTERNAL' } }])
    expect(await failure(collect(gemini().stream(chat, { model: 'g', maxTokens: 10 })))).toMatchObject({ code: 'server', detail: 'Internal' })
  })

  it('a key rejected with 400 "API key not valid" is an auth error, masked, and not retried', async () => {
    handler = status(400, { error: { code: 400, message: `API key not valid: ${ESC_KEY}. Please pass a valid API key.`, status: 'INVALID_ARGUMENT' } })
    const e = await failure(collect(gemini(ESC_KEY).stream(chat, { model: 'g', maxTokens: 10 })))
    expect(e.code).toBe('auth')
    expect(e.detail).toContain('HTTP 400: API key not valid: ***')
    expect(leaksKey(e.message, ESC_KEY)).toBe(false)
    expect(seen).toHaveLength(1)
  })

  it('other 400s are request errors and are not retried', async () => {
    handler = status(400, { error: { code: 400, message: 'Invalid JSON payload', status: 'INVALID_ARGUMENT' } })
    expect(await failure(collect(gemini().stream(chat, { model: 'g', maxTokens: 10 })))).toMatchObject({ code: 'request' })
    expect(seen).toHaveLength(1)
  })

  it('retries a rate limit or an overload with a backoff, then answers', async () => {
    let calls = 0
    handler = (req, res) => (++calls <= 2 ? status(calls === 1 ? 429 : 503, { error: { message: 'busy' } })(req, res) : events(res, [part('ok', 'STOP')]))
    expect(await collect(gemini().stream(chat, { model: 'g', maxTokens: 10 }))).toBe('ok')
    expect(seen).toHaveLength(3)
  })

  it('gives up after two retries with the last error', async () => {
    handler = status(429, { error: { code: 429, message: 'Resource exhausted', status: 'RESOURCE_EXHAUSTED' } })
    expect(await failure(collect(gemini().stream(chat, { model: 'g', maxTokens: 10 })))).toMatchObject({ code: 'rateLimit' })
    expect(seen).toHaveLength(3)
  })

  it('a stop during the backoff ends the request at once', async () => {
    handler = status(503, { error: { message: 'busy' } })
    const controller = new AbortController()
    const run = collect(gemini().stream(chat, { model: 'g', maxTokens: 10, signal: controller.signal }))
    setTimeout(() => controller.abort(), 200)
    const started = Date.now()
    await expect(run).rejects.toMatchObject({ name: 'AbortError' })
    expect(Date.now() - started).toBeLessThan(900)
    expect(seen).toHaveLength(1)
  })

  it('lists the models that can generate text, across pages, with their input limit', async () => {
    handler = (req, res) => {
      res.setHeader('connection', 'close') // no pooled socket left for afterEach to reset under the next test
      const second = req.url?.includes('pageToken=p%2F2')
      const first = {
        models: [
          { name: 'models/gemini-a', inputTokenLimit: 1048576, outputTokenLimit: 65536, supportedGenerationMethods: ['generateContent'] },
          { name: 'models/text-embedding', inputTokenLimit: 2048, supportedGenerationMethods: ['embedContent'] },
          { name: 'models/no-methods' }
        ],
        nextPageToken: 'p/2'
      }
      res.end(JSON.stringify(second ? { models: [{ name: 'models/gemini-b', supportedGenerationMethods: ['generateContent', 'countTokens'] }] } : first))
    }
    expect(await gemini().models()).toEqual([
      { name: 'gemini-a', context: 1048576 },
      { name: 'gemini-b', context: undefined }
    ])
    expect(seen.map((s) => s.url)).toEqual(['/v1/models?pageSize=1000', '/v1/models?pageSize=1000&pageToken=p%2F2'])
    expect(seen[0].headers['x-goog-api-key']).toBe(KEY)
  })

  it('a listing without a models array is a bad response', async () => {
    handler = (_req, res) => res.end(JSON.stringify({ models: 'nope' }))
    expect(await failure(gemini().models())).toMatchObject({ code: 'badResponse' })
  })
})
