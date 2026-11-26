import { getEventListeners } from 'node:events'
import http, { createServer, type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import https from 'node:https'
import type { AddressInfo } from 'node:net'
import { Worker } from 'node:worker_threads'
import { gzipSync } from 'node:zlib'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { isPublicAddress } from './security'
import { fetchPage, PAGE_MAX_BYTES, runReadable, WebError, type FetchOptions } from './web'
import { readableText } from './web-worker'

describe('isPublicAddress', () => {
  it.each([
    '127.0.0.1', '127.255.0.9', '0.0.0.0', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1',
    '192.0.2.1', '198.18.0.1', '224.0.0.1', '255.255.255.255', '::', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1',
    '::127.0.0.1', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'ff02::1', '64:ff9b::a00:1', '2002:a00:1::1', '2001:0:4136::1', '2001:db8::1',
    '0:0:0:0:0:0:0:1', 'localhost', 'example.com', '', '1.2.3'
  ])('%s is not public', (ip) => expect(isPublicAddress(ip)).toBe(false))

  it.each(['8.8.8.8', '1.1.1.1', '172.15.255.255', '172.32.0.1', '93.184.216.34', '::ffff:8.8.8.8', '2606:4700:4700::1111', '2a00:1450:4001::200e'])(
    '%s is public',
    (ip) => expect(isPublicAddress(ip)).toBe(true)
  )
})

// Test servers listen on loopback, which the guard refuses: the tests allow exactly 127.0.0.1 and resolve fake names
// through a fake DNS. Everything else (127.0.0.2, private ranges, names resolving to them) stays blocked as in the app.
type Handler = (req: IncomingMessage, res: ServerResponse) => void
let handler: Handler
let server: Server
let port: number
let other: Server // on 127.0.0.2: loopback too, but not allowed
let otherPort: number
let otherHits = 0
const seen: IncomingHttpHeaders[] = []

const dns: Record<string, string[]> = {}
const opts: FetchOptions = {
  allowed: (ip) => ip === '127.0.0.1' || isPublicAddress(ip),
  lookup: ((host: string, _o: unknown, cb: (e: Error | null, a: { address: string; family: number }[]) => void) => {
    const addresses = dns[host]
    if (!addresses) return cb(Object.assign(new Error(`ENOTFOUND ${host}`), { code: 'ENOTFOUND' }), [])
    cb(null, addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })))
  }) as never
}

beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push(req.headers)
    handler(req, res)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
  other = createServer((_req, res) => {
    otherHits++
    res.end('internal secret')
  })
  await new Promise<void>((resolve) => other.listen(0, '127.0.0.2', resolve))
  otherPort = (other.address() as AddressInfo).port
  Object.assign(dns, { 'public.test': ['127.0.0.1'], 'rebind.test': ['10.0.0.7'], 'mixed.test': ['127.0.0.1', '192.168.0.10'], 'internal.test': ['127.0.0.2'] })
})
afterAll(async () => {
  server.closeAllConnections()
  other.closeAllConnections()
  await Promise.all([new Promise((r) => server.close(r)), new Promise((r) => other.close(r))])
})
beforeEach(() => {
  seen.length = 0
  otherHits = 0
})

const page = (res: ServerResponse, body: string | Buffer, headers: Record<string, string> = {}) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...headers })
  res.end(body)
}
const redirect = (to: string): Handler => (_req, res) => {
  res.writeHead(302, { location: to, 'set-cookie': 'session=abc' })
  res.end()
}
const blocked = (p: Promise<unknown>) => expect(p).rejects.toMatchObject({ code: 'blocked' })

describe('fetchPage SSRF guard', () => {
  it('reads a page from an allowed address, through a name', async () => {
    handler = (_req, res) => page(res, '<html><title>T</title><body>ciao</body></html>')
    const got = await fetchPage(`http://public.test:${port}/a`, opts)
    expect(got).toMatchObject({ url: `http://public.test:${port}/a`, body: '<html><title>T</title><body>ciao</body></html>' })
    expect(seen[0].cookie).toBeUndefined()
  })

  it.each([
    'http://127.0.0.1/', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data/', 'http://[::ffff:127.0.0.1]/', 'http://2130706433/',
    'http://0x7f.1/', 'http://10.0.0.1/', 'http://192.168.1.1/', 'http://0.0.0.0/', 'http://[fd00::1]/', 'http://localhost/', 'http://app.localhost/'
  ])('refuses %s with the real policy, before connecting', async (url) => {
    await blocked(fetchPage(url))
  })

  it.each(['file:///C:/Windows/win.ini', 'ftp://example.com/', 'javascript:alert(1)', 'http://user:pw@example.com/', 'not a url'])('refuses %s', async (url) => {
    await expect(fetchPage(url, opts)).rejects.toMatchObject({ code: 'url' })
  })

  it('refuses names that resolve to a private address, also when only one of their addresses is', async () => {
    await blocked(fetchPage(`http://rebind.test:${port}/`, opts))
    await blocked(fetchPage(`http://mixed.test:${port}/`, opts))
    await blocked(fetchPage(`http://internal.test:${otherPort}/`, opts))
    expect(otherHits).toBe(0)
  })

  it('checks every redirect hop: to a private IP, to a name resolving to one, to localhost', async () => {
    for (const target of [`http://127.0.0.2:${otherPort}/`, `http://internal.test:${otherPort}/`, `http://rebind.test:${port}/`, 'http://169.254.169.254/', `http://localhost:${port}/`]) {
      handler = redirect(target)
      await blocked(fetchPage(`http://public.test:${port}/start`, opts))
    }
    expect(otherHits).toBe(0)
  })

  it.each(['file:///C:/Windows/win.ini', 'ftp://public.test/', 'http://user:pw@public.test/'])('refuses a redirect to %s', async (target) => {
    handler = redirect(target)
    await expect(fetchPage(`http://public.test:${port}/start`, opts)).rejects.toMatchObject({ code: 'url' })
  })

  it('follows allowed redirects without sending cookies, up to a limit', async () => {
    handler = (req, res) => (req.url === '/end' ? page(res, 'arrivato') : redirect('/end')(req, res))
    expect((await fetchPage(`http://public.test:${port}/start`, opts)).body).toBe('arrivato')
    expect(seen.map((h) => h.cookie)).toEqual([undefined, undefined])
    handler = redirect('/again')
    await expect(fetchPage(`http://public.test:${port}/`, opts)).rejects.toMatchObject({ code: 'redirects' })
    expect(seen.length).toBe(2 + 6)
  })
})

describe('fetchPage downgrade', () => {
  afterEach(() => vi.restoreAllMocks())

  it('refuses a redirect from https to http, without connecting to the http target', async () => {
    // The mock server speaks plain http only: the https hop is sent to it through the http module (the URL keeps https).
    vi.spyOn(https, 'request').mockImplementation(((u: URL, o: object) => http.request(String(u).replace(/^https:/, 'http:'), o)) as never)
    handler = redirect(`http://public.test:${port}/end`)
    await blocked(fetchPage(`https://public.test:${port}/start`, opts))
    expect(seen.length).toBe(1) // the https hop only
  })
})

describe('fetchPage limits', () => {
  it('refuses bodies over the cap, declared or not, and gzip bombs after decompression', async () => {
    const big = Buffer.alloc(PAGE_MAX_BYTES + 1, 'a')
    handler = (_req, res) => page(res, big)
    await expect(fetchPage(`http://public.test:${port}/`, opts)).rejects.toMatchObject({ code: 'tooBig' })
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' }) // chunked, no length
      res.write(big.subarray(0, 1024 * 1024))
      res.write(big.subarray(1024 * 1024))
      res.end()
    }
    await expect(fetchPage(`http://public.test:${port}/`, opts)).rejects.toMatchObject({ code: 'tooBig' })
    const bomb = gzipSync(Buffer.alloc(50 * 1024 * 1024)) // ~50 KB on the wire
    handler = (_req, res) => page(res, bomb, { 'content-encoding': 'gzip' })
    await expect(fetchPage(`http://public.test:${port}/`, opts)).rejects.toMatchObject({ code: 'tooBig' })
  })

  it('decompresses gzip, decodes the declared charset, refuses other types and error statuses', async () => {
    handler = (_req, res) => page(res, gzipSync('<p>già</p>'), { 'content-encoding': 'gzip' })
    expect((await fetchPage(`http://public.test:${port}/`, opts)).body).toBe('<p>già</p>')
    handler = (_req, res) => page(res, Buffer.from([0x63, 0x61, 0x66, 0xe8]), { 'content-type': 'text/html; charset=iso-8859-1' })
    expect((await fetchPage(`http://public.test:${port}/`, opts)).body).toBe('cafè')
    handler = (_req, res) => page(res, '%PDF-1.7', { 'content-type': 'application/pdf' })
    await expect(fetchPage(`http://public.test:${port}/`, opts)).rejects.toMatchObject({ code: 'type' })
    handler = (_req, res) => {
      res.writeHead(404)
      res.end()
    }
    await expect(fetchPage(`http://public.test:${port}/`, opts)).rejects.toMatchObject({ code: 'status' })
  })

  // pipe() never ended the decompressor when the response was cut off: the read, and the whole research, hung forever.
  it.each(['gzip', 'br', 'deflate'])('stops when the signal fires in the middle of a %s body that stalls', async (encoding) => {
    const { brotliCompressSync, deflateSync } = await import('node:zlib')
    const body = Buffer.alloc(100_000, 'a')
    const packed = encoding === 'gzip' ? gzipSync(body) : encoding === 'br' ? brotliCompressSync(body) : deflateSync(body)
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': encoding })
      res.write(packed.subarray(0, 20)) // then silence, connection left open
    }
    const controller = new AbortController()
    const p = fetchPage(`http://public.test:${port}/`, { ...opts, signal: controller.signal })
    setTimeout(() => controller.abort(), 100)
    await expect(p).rejects.toThrow()
  }, 3000)

  it('stops when the signal fires (a server that never answers)', async () => {
    handler = () => {}
    const controller = new AbortController()
    const p = fetchPage(`http://public.test:${port}/`, { ...opts, signal: controller.signal })
    setTimeout(() => controller.abort(), 50)
    await expect(p).rejects.toThrow()
    await expect(p).rejects.not.toBeInstanceOf(WebError)
  })
})

/** Runs `runReadable` on an eval worker and returns the rejection, or null if it resolved. */
async function readableFailure(code: string, timeoutMs = 5000) {
  try {
    await runReadable(new Worker(code, { eval: true }), timeoutMs)
    return null
  } catch (e) {
    return e
  }
}

describe('runReadable', () => {
  it('resolves with the title and text the worker posts', async () => {
    const code = `require('node:worker_threads').parentPort.postMessage({ title: 'T', text: 'ciao' })`
    expect(await runReadable(new Worker(code, { eval: true }), 5000)).toEqual({ title: 'T', text: 'ciao' })
  })

  it('gives up on a reader that never answers as heavy, and terminates it', async () => {
    const worker = new Worker('while (true) {}', { eval: true })
    const terminate = vi.spyOn(worker, 'terminate')
    const e = await runReadable(worker, 200).catch((err: unknown) => err)
    expect(e).toBeInstanceOf(WebError)
    expect((e as WebError).code).toBe('heavy')
    expect(terminate).toHaveBeenCalled()
  })

  it('reports a reader that crashes as heavy', async () => {
    const e = await readableFailure("throw new Error('boom')")
    expect(e).toBeInstanceOf(WebError)
    expect((e as WebError).code).toBe('heavy')
  })

  // QA-011: Stop must end the reader at once, not after its timeout.
  it('stops a reader on abort: rejects with the reason and terminates the worker before the timeout', async () => {
    const worker = new Worker('while (true) {}', { eval: true })
    const terminate = vi.spyOn(worker, 'terminate')
    const controller = new AbortController()
    const start = Date.now()
    const pending = runReadable(worker, 10_000, controller.signal).catch((err: unknown) => err)
    setTimeout(() => controller.abort(new Error('stopped')), 50)
    const e = await pending
    expect((e as Error).message).toBe('stopped')
    expect(terminate).toHaveBeenCalled()
    expect(Date.now() - start).toBeLessThan(5_000)
  })

  it('an already aborted signal never starts waiting on the reader', async () => {
    const worker = new Worker('while (true) {}', { eval: true })
    const terminate = vi.spyOn(worker, 'terminate')
    const e = await runReadable(worker, 10_000, AbortSignal.abort(new Error('gone'))).catch((err: unknown) => err)
    expect((e as Error).message).toBe('gone')
    expect(terminate).toHaveBeenCalled()
  })

  // QV-001: one long research reads many pages on one signal; each read must take its abort listener away when it ends.
  it('leaves no abort listener on the signal after a result, a failure or an abort', async () => {
    const signal = new AbortController().signal
    await runReadable(new Worker(`require('node:worker_threads').parentPort.postMessage({ title: 'T', text: 'ok' })`, { eval: true }), 5000, signal)
    await runReadable(new Worker("throw new Error('boom')", { eval: true }), 5000, signal).catch(() => {})
    expect(getEventListeners(signal, 'abort')).toHaveLength(0)
    const controller = new AbortController()
    const pending = runReadable(new Worker('while (true) {}', { eval: true }), 10_000, controller.signal).catch(() => {})
    controller.abort()
    await pending
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0)
  })
})

describe('readableText', () => {
  it('keeps the article text and drops navigation and scripts', async () => {
    const paragraphs = Array.from({ length: 6 }, (_, i) => `<p>Il paragrafo numero ${i + 1} dell'articolo parla di api e di impollinazione, con abbastanza testo da sembrare un articolo vero.</p>`)
    const html = `<html><head><title>Le api</title><script>alert(1)</script></head><body>
      <nav><a href="/">Home</a> <a href="/menu">Menu del sito</a></nav>
      <article><h1>Le api</h1>${paragraphs.join('')}</article>
      <footer>Cookie policy</footer></body></html>`
    const { title, text } = await readableText({ url: 'https://x.example/api', type: 'text/html', body: html })
    expect(title).toBe('Le api')
    expect(text).toContain('Il paragrafo numero 1')
    expect(text).toContain('Il paragrafo numero 6')
    expect(text).not.toContain('Menu del sito')
    expect(text).not.toContain('alert')
  })

  it('falls back to the body text when there is no article, and reads plain text as it is', async () => {
    expect((await readableText({ url: 'https://x.example/', type: 'text/html', body: '<p>breve</p>' })).text).toBe('breve')
    expect(await readableText({ url: 'https://x.example/', type: 'text/plain', body: 'solo testo\n\n\n\nqui' })).toEqual({ title: '', text: 'solo testo\n\nqui' })
  })
})
