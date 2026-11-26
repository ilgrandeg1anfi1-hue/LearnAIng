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
