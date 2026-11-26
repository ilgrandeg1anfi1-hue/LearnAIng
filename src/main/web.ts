// Downloads one web page for the research pipeline, guarded against SSRF. No electron import: Vitest runs it.
// node:http(s) rather than fetch: its `lookup` hook checks the address the socket really connects to, so a hostname
// that resolves (or re-resolves, DNS rebinding) to a private address is refused at connect time, on every redirect hop.
// No cookies: none are sent and Set-Cookie is ignored. No proxy (like the providers).
import { lookup as dnsLookup, type LookupAddress } from 'node:dns'
import http, { type IncomingMessage } from 'node:http'
import https from 'node:https'
import { isIP } from 'node:net'
import { pipeline } from 'node:stream'
import type { Worker } from 'node:worker_threads'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'
import { isPublicAddress } from './security'
import createReadableWorker from './web-worker?nodeWorker'

export const PAGE_MAX_BYTES = 3 * 1024 * 1024 // decompressed
export const PAGE_TIMEOUT_MS = 15_000
export const READABLE_TIMEOUT_MS = 15_000
const MAX_REDIRECTS = 5
const TYPES = ['text/html', 'application/xhtml+xml', 'text/plain']
// A browser-like name: many sites refuse requests without one.
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) LearnAIng'

// 'heavy': the page could not be read in time, or its reader crashed or ran out of memory.
export type WebErrorCode = 'url' | 'blocked' | 'status' | 'type' | 'tooBig' | 'redirects' | 'network' | 'heavy'
export class WebError extends Error {
  constructor(
    readonly code: WebErrorCode,
    detail = ''
  ) {
    super(`${code}${detail && `: ${detail}`}`)
  }
}

export type Fetched = { url: string; type: string; body: string }
type Lookup = typeof dnsLookup
/** `allowed` and `lookup` exist for the tests; the app uses the defaults. */
export type FetchOptions = { signal?: AbortSignal; allowed?: (ip: string) => boolean; lookup?: Lookup }

/** http(s) URL without credentials; an IP-literal host must be allowed (the lookup hook never sees those). */
function checkUrl(raw: string, allowed: (ip: string) => boolean): URL {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    throw new WebError('url', raw.slice(0, 200))
  }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) throw new WebError('url', u.protocol)
  const host = u.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host) ? !allowed(host) : host === 'localhost' || host.endsWith('.localhost')) throw new WebError('blocked', host)
  return u
}

/** dns.lookup that fails when any address the name resolves to is not allowed. Handles both `all` call styles of net.connect. */
function guarded(allowed: (ip: string) => boolean, lookup: Lookup) {
  return (hostname: string, options: { all?: boolean; family?: number }, callback: (...args: unknown[]) => void) => {
    lookup(hostname, { ...options, all: true }, (err, addresses: LookupAddress[]) => {
      if (err) return callback(err)
      const bad = addresses.find((a) => !allowed(a.address))
      if (bad || !addresses.length) return callback(new WebError('blocked', `${hostname} → ${bad?.address ?? 'nothing'}`))
      if (options.all) callback(null, addresses)
      else callback(null, addresses[0].address, addresses[0].family)
    })
  }
}

function get(u: URL, opts: Required<Pick<FetchOptions, 'allowed' | 'lookup'>> & { signal?: AbortSignal }): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const req = (u.protocol === 'https:' ? https : http).request(u, {
      method: 'GET',
      headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml,text/plain;q=0.8', 'accept-encoding': 'gzip, deflate, br' },
      lookup: guarded(opts.allowed, opts.lookup) as never,
      agent: false, // no pooled socket that was opened for another host
      signal: opts.signal
    })
    req.on('response', resolve)
    req.on('error', (e) => reject(e instanceof WebError || (e as Error).name === 'AbortError' ? e : new WebError('network', (e as Error).message)))
    req.end()
  })
}

async function readBody(res: IncomingMessage, max: number): Promise<Buffer> {
  const declared = Number(res.headers['content-length'])
  if (declared > max && !res.headers['content-encoding']) throw new WebError('tooBig')
  const encoding = String(res.headers['content-encoding'] ?? '').toLowerCase()
  const decompress = encoding === 'gzip' ? createGunzip() : encoding === 'br' ? createBrotliDecompress() : encoding === 'deflate' ? createInflate() : null
  // pipeline, not pipe: a response cut off (timeout, Stop, dropped connection) must end the decompressor too, or the
  // read below never settles and the whole research waits forever.
  const stream = decompress ? pipeline(res, decompress, () => {}) : res
  const parts: Buffer[] = []
  let total = 0
  try {
    for await (const part of stream as AsyncIterable<Buffer>) {
      total += part.length
      if (total > max) throw new WebError('tooBig') // counted after decompression: a small gzip bomb stops here too
      parts.push(part)
    }
  } catch (e) {
    throw e instanceof WebError || (e as Error).name === 'AbortError' ? e : new WebError('network', (e as Error).message)
  } finally {
    res.destroy()
  }
  return Buffer.concat(parts)
}

function decode(body: Buffer, contentType: string): string {
  const charset = /charset=["']?([\w-]+)/i.exec(contentType)?.[1]
  try {
    return new TextDecoder(charset ?? 'utf-8').decode(body)
  } catch {
    return new TextDecoder('utf-8').decode(body) // unknown charset label
  }
}

/** GET with redirects (each hop checked again), timeout, size cap and HTML/text only. */
export async function fetchPage(url: string, { signal, allowed = isPublicAddress, lookup = dnsLookup }: FetchOptions = {}): Promise<Fetched> {
  const timeout = AbortSignal.timeout(PAGE_TIMEOUT_MS)
  const all = signal ? AbortSignal.any([signal, timeout]) : timeout
  let current = url
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const u = checkUrl(current, allowed)
    const res = await get(u, { allowed, lookup, signal: all })
    const status = res.statusCode ?? 0
    const location = res.headers.location
    if (status >= 300 && status < 400 && location) {
      res.destroy()
      const next = new URL(location, u)
      if (u.protocol === 'https:' && next.protocol === 'http:') throw new WebError('blocked', 'downgrade') // no https to http
      current = next.href
      continue
    }
    if (status < 200 || status >= 300) {
      res.destroy()
      throw new WebError('status', String(status))
    }
    const type = String(res.headers['content-type'] ?? 'text/html')
    if (!TYPES.some((t) => type.toLowerCase().startsWith(t))) {
      res.destroy()
      throw new WebError('type', type.slice(0, 100))
    }
    return { url: u.href, type, body: decode(await readBody(res, PAGE_MAX_BYTES), type) }
  }
  throw new WebError('redirects')
}

/** Main text of a fetched page, read in a worker thread: Readability on hostile markup can run for minutes. */
export async function readable(page: Fetched, signal?: AbortSignal): Promise<{ title: string; text: string }> {
  return runReadable(createReadableWorker({ workerData: { page }, resourceLimits: { maxOldGenerationSizeMb: 1536 } }), READABLE_TIMEOUT_MS, signal)
}

/**
 * Settles with the worker's first message. A timeout, a crash or an out-of-memory exit is 'heavy': the page is not read.
 * An abort of `signal` (Stop) ends the worker at once and rejects with the signal's reason.
 */
export function runReadable(worker: Worker, timeoutMs: number, signal?: AbortSignal): Promise<{ title: string; text: string }> {
  return new Promise((resolve, reject) => {
    let settled = false
    const settle = (fn: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop) // one signal serves a whole research: no listener left per page
      void worker.terminate() // the reader may leave timers or handles open after its result
      fn()
    }
    const fail = () => settle(() => reject(new WebError('heavy')))
    const stop = () => settle(() => reject(signal?.reason))
    const timer = setTimeout(fail, timeoutMs)
    worker.on('message', (page: { title: string; text: string }) => settle(() => resolve(page)))
    // The error listener stays attached after settling: an 'error' with no listener would crash the main process.
    worker.on('error', fail)
    worker.on('exit', fail)
    if (signal?.aborted) stop()
    else signal?.addEventListener('abort', stop, { once: true })
  })
}
