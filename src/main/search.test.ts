import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { SearchError, searchProvider } from './search'

type Handler = (req: IncomingMessage, res: ServerResponse) => void
let handler: Handler
let server: Server
let base: string
const seen: IncomingMessage[] = []

beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push(req)
    handler(req, res)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => new Promise((resolve) => server.close(resolve)))
beforeEach(() => {
  seen.length = 0
})

const KEY = 'BSA-test-SECRET-123456' // gitleaks:allow (fake key, only sent to the local mock)
const json = (res: ServerResponse, body: unknown, status = 200) => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

describe('Brave adapter', () => {
  it('sends the key header and the query, keeps only http(s) results, strips markup', async () => {
    handler = (_req, res) =>
      json(res, {
        web: {
          results: [
            { title: 'Le <strong>api</strong>', url: 'https://a.example/api', description: 'Sulle <strong>api</strong>' },
            { title: 'bad', url: 'javascript:alert(1)' },
            { title: 'file', url: 'file:///etc/passwd' },
            { title: 'no url' },
            { title: 42, url: 'http://b.example/', description: null }
          ]
        }
      })
    const results = await searchProvider({ kind: 'brave', baseUrl: `${base}/res/v1/`, apiKey: KEY }).search('api impollinazione', 5)
    expect(results).toEqual([
      { url: 'https://a.example/api', title: 'Le api', snippet: 'Sulle api' },
      { url: 'http://b.example/', title: '', snippet: '' }
    ])
    const url = new URL(seen[0].url!, base)
    expect(url.pathname).toBe('/res/v1/web/search')
    expect(url.searchParams.get('q')).toBe('api impollinazione')
    expect(url.searchParams.get('count')).toBe('5')
    expect(seen[0].headers['x-subscription-token']).toBe(KEY)
  })

  it('maps errors and never echoes the key', async () => {
    handler = (_req, res) => json(res, { error: `invalid token ${KEY}` }, 401)
    const e = await searchProvider({ kind: 'brave', baseUrl: base, apiKey: KEY }).search('q', 5).catch((e: unknown) => e)
    expect(e).toBeInstanceOf(SearchError)
    expect(e).toMatchObject({ code: 'auth' })
    expect((e as Error).message).not.toContain('SECRET')
    handler = (_req, res) => json(res, {}, 429)
    await expect(searchProvider({ kind: 'brave', baseUrl: base, apiKey: KEY }).search('q', 5)).rejects.toMatchObject({ code: 'rateLimit' })
    handler = (_req, res) => {
      res.writeHead(302, { location: 'https://elsewhere.example/' })
      res.end()
    }
    await expect(searchProvider({ kind: 'brave', baseUrl: base, apiKey: KEY }).search('q', 5)).rejects.toMatchObject({ code: 'network' })
  })
})

describe('SearXNG adapter', () => {
  it('asks for JSON without any key header, caps the count', async () => {
    handler = (_req, res) =>
      json(res, { results: Array.from({ length: 30 }, (_, i) => ({ url: `https://s${i}.example/`, title: `T${i}`, content: `C${i}` })) })
    const results = await searchProvider({ kind: 'searxng', baseUrl: base, apiKey: KEY }).search('ciao', 3)
    expect(results.map((r) => r.url)).toEqual(['https://s0.example/', 'https://s1.example/', 'https://s2.example/'])
    expect(results[0]).toEqual({ url: 'https://s0.example/', title: 'T0', snippet: 'C0' })
    const url = new URL(seen[0].url!, base)
    expect(url.pathname).toBe('/search')
    expect(url.searchParams.get('format')).toBe('json')
    expect(seen[0].headers['x-subscription-token']).toBeUndefined()
  })

  it('explains a disabled JSON format (403), bad bodies and a server that is down', async () => {
    handler = (_req, res) => {
      res.writeHead(403)
      res.end('Forbidden')
    }
    await expect(searchProvider({ kind: 'searxng', baseUrl: base }).search('q', 5)).rejects.toMatchObject({ code: 'auth' })
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' })
      res.end('<html>')
    }
    await expect(searchProvider({ kind: 'searxng', baseUrl: base }).search('q', 5)).rejects.toMatchObject({ code: 'badResponse' })
    handler = (_req, res) => json(res, { results: 'nope' })
    await expect(searchProvider({ kind: 'searxng', baseUrl: base }).search('q', 5)).rejects.toMatchObject({ code: 'badResponse' })
    await expect(searchProvider({ kind: 'searxng', baseUrl: 'http://127.0.0.1:1' }).search('q', 5)).rejects.toMatchObject({ code: 'network' })
    // A body cut off halfway is the network too (the built-in engine is restarted, Automatica falls back), not a raw error.
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json', 'content-length': '1000' })
      res.write('{"results": [')
      setTimeout(() => res.destroy(), 50)
    }
    await expect(searchProvider({ kind: 'searxng', baseUrl: base }).search('q', 5)).rejects.toMatchObject({ code: 'network' })
    // Stop stays a Stop.
    const stop = new AbortController()
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.write('{')
      setTimeout(() => stop.abort(), 50)
      setTimeout(() => res.end('}'), 300)
    }
    await expect(searchProvider({ kind: 'searxng', baseUrl: base }).search('q', 5, stop.signal)).rejects.not.toBeInstanceOf(SearchError)
  })

  it('drops URL queries and fragments from error details, and caps them at 200 characters', async () => {
    const provider = searchProvider({ kind: 'searxng', baseUrl: base })
    handler = (_req, res) => {
      res.writeHead(500)
      res.end('Upstream https://up.example/x?token=SECRET#f failed')
    }
    await expect(provider.search('q', 5)).rejects.toMatchObject({ code: 'server', detail: 'HTTP 500: Upstream https://up.example/x failed' })
    handler = (_req, res) => {
      res.writeHead(500)
      res.end('y'.repeat(300))
    }
    const e = await provider.search('q', 5).catch((e: unknown) => e)
    expect((e as SearchError).detail).toHaveLength(200)
  })
})
