import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { SearchError } from './search'
import { bundledProvider, bundleLaunch, localEngine, type Launch, type LocalEngine } from './searxng'

// A stand-in for SearXNG: Node serving /healthz, /search (JSON) and /die on a port the system picks, announced on stdout
// like learnaing_searxng.py does, and appended to a log file so the tests know every port it used.
const dir = mkdtempSync(join(tmpdir(), 'searxng-test-'))
const fake = join(dir, 'fake.mjs')
writeFileSync(
  fake,
  `import { appendFileSync } from 'node:fs'
import { createServer } from 'node:http'
const [mode, log] = process.argv.slice(2)
if (mode === 'crash') { process.stderr.write('Traceback\\nModuleNotFoundError: boom\\n'); process.exit(3) }
const server = createServer((req, res) => {
  if (req.url === '/die') process.exit(1)
  if (req.url === '/healthz' && mode !== 'hang') return res.end('OK')
  if (req.url.startsWith('/search?')) return res.end(JSON.stringify({ results: [{ url: 'https://example.org/' + server.address().port, title: 'T', content: 'S' }] }))
  res.writeHead(404).end()
}).listen(0, '127.0.0.1', () => {
  appendFileSync(log, server.address().port + '\\n')
  if (mode !== 'silent') console.log('other output\\nLEARNAING_PORT=' + server.address().port)
})`
)
afterAll(() => rmSync(dir, { recursive: true, force: true }))

let engine: LocalEngine | null = null
afterEach(() => engine?.stop())

let runs = 0
function fakeEngine(mode = 'ok', timeout?: number) {
  const log = join(dir, `ports-${runs++}.txt`)
  engine = localEngine((): Launch => ({ command: process.execPath, args: [fake, mode, log], env: process.env }), timeout)
  const ports = () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map(Number) : [])
  return { engine, ports }
}
const up = async (base: string) => (await fetch(`${base}/healthz`).catch(() => null))?.ok === true

/** A GET with headers fetch() cannot set (Host): what a DNS-rebinding page or another origin would send. */
function get(base: string, path: string, headers: Record<string, string> = {}): Promise<number> {
  return new Promise((resolve, reject) => {
    request(`${base}${path}`, { headers }, (res) => (res.resume(), resolve(res.statusCode ?? 0)))
      .on('error', reject)
      .end()
  })
}

describe('localEngine', () => {
  it('starts once for concurrent callers and keeps the running server', async () => {
    const { engine, ports } = fakeEngine()
    const [a, b] = await Promise.all([engine.url(), engine.url()])
    expect(a).toBe(b)
    expect(a).toBe(`http://127.0.0.1:${ports()[0]}`)
    expect(await engine.url()).toBe(a)
    expect(ports()).toHaveLength(1)
    expect(await up(a)).toBe(true)
  })

  it('starts a new server after the old one died', async () => {
    const { engine, ports } = fakeEngine()
    const first = await engine.url()
    await fetch(`${first}/die`).catch(() => {})
    await expect.poll(() => engine.url()).not.toBe(first)
    expect(ports()).toHaveLength(2)
  })

  it('explains a start that failed with the last line the process wrote', async () => {
    const { engine } = fakeEngine('crash')
    const e = await engine.url().catch((e) => e)
    expect(e).toBeInstanceOf(SearchError)
    expect(e).toMatchObject({ code: 'local', detail: 'exit code 3: ModuleNotFoundError: boom' })
  })

  it('gives up on a server that never gets ready, and kills it', async () => {
    const { engine, ports } = fakeEngine('hang', 1500)
    await expect(engine.url()).rejects.toMatchObject({ code: 'local', detail: 'not ready after 1.5 s' })
    await expect.poll(() => fetch(`http://127.0.0.1:${ports()[0]}/search?q=x`).then(() => true, () => false)).toBe(false)
  })

  it('uses only the port the process announces: one that never announces it is given up, and killed', async () => {
    const { engine, ports } = fakeEngine('silent', 1500)
    await expect(engine.url()).rejects.toMatchObject({ code: 'local', detail: 'not ready after 1.5 s' })
    // It was listening and healthy all along: without its announcement the app never used it.
    expect(ports()).toHaveLength(1)
    await expect.poll(() => fetch(`http://127.0.0.1:${ports()[0]}/healthz`).then(() => true, () => false)).toBe(false)
  })

  it('a missing python.exe is a failed start, not a crash of the app', async () => {
    engine = localEngine(() => bundleLaunch(join(dir, 'nothing-here'), dir))
    await expect(engine.url()).rejects.toMatchObject({ code: 'local', detail: expect.stringContaining('ENOENT') })
  })

  it('stop() kills the server; failed() only kills the server it names', async () => {
    const { engine } = fakeEngine()
    const base = await engine.url()
    engine.failed('http://127.0.0.1:1')
    expect(await up(base)).toBe(true)
    engine.stop()
    await expect.poll(() => up(base)).toBe(false)
  })
})

describe('bundledProvider', () => {
  it('searches through the local server and, when it stopped answering, restarts it and tries once more', async () => {
    const { engine, ports } = fakeEngine()
    const search = bundledProvider(engine)
    expect(await search.search('q', 5)).toEqual([{ url: `https://example.org/${ports()[0]}`, title: 'T', snippet: 'S' }])
    // Killed behind its back (the exit is not seen yet): the next search fails once on the network, then restarts it.
    await fetch(`http://127.0.0.1:${ports()[0]}/die`).catch(() => {})
    expect(await search.search('q', 5)).toEqual([{ url: `https://example.org/${ports()[1]}`, title: 'T', snippet: 'S' }])
    expect(ports()).toHaveLength(2)
  })

  it('a start that failed is reported as such', async () => {
    const { engine } = fakeEngine('crash')
    await expect(bundledProvider(engine).search('q', 5)).rejects.toMatchObject({ code: 'local' })
  })

  it('a start that failed is not tried again by every search of the same research (each would wait up to a minute)', async () => {
    const { engine, ports } = fakeEngine('hang', 1_000)
    const search = bundledProvider(engine)
    await expect(search.search('q', 5)).rejects.toMatchObject({ code: 'local' })
    const started = Date.now()
    await expect(search.search('q', 5)).rejects.toMatchObject({ code: 'local' })
    expect(Date.now() - started).toBeLessThan(500)
    expect(ports()).toHaveLength(1)
  })

  it('Stop is not held back by a server still starting (up to a minute): the search ends at once', async () => {
    const { engine } = fakeEngine('hang', 30_000)
    const stop = new AbortController()
    const search = bundledProvider(engine).search('q', 5, stop.signal)
    setTimeout(() => stop.abort(), 200)
    const started = Date.now()
    await expect(search).rejects.toThrow()
    expect(Date.now() - started).toBeLessThan(2_000)
  })
})

// The real bundle (npm run searxng): runs it without touching the web. Skipped where it was not built (CI unit job).
const root = join(__dirname, '../../vendor/searxng')
describe.skipIf(!existsSync(join(root, 'python', 'python.exe')))('built-in SearXNG (vendor/searxng)', () => {
  it('starts, serves JSON and refuses the formats it was not given', async () => {
    engine = localEngine(() => bundleLaunch(root, dir))
    const base = await engine.url()
    // No query: answered at once, before any engine is asked. JSON on (400 = missing q, in JSON); CSV off (403).
    const json = await fetch(`${base}/search?format=json`)
    expect(json.status).toBe(400)
    expect(json.headers.get('content-type')).toContain('application/json')
    expect((await fetch(`${base}/search?format=csv&q=x`)).status).toBe(403)
    // Engines that would write the query to their on-disk cache are not loaded at all (settings.yml), so no !bang reaches them.
    const engines = ((await (await fetch(`${base}/config`)).json()) as { engines: { name: string }[] }).engines.map((e) => e.name)
    expect(engines).toContain('duckduckgo')
    for (const off of ['europepmc', 'duckduckgo web', 'metacrawler', 'zoo search']) expect(engines).not.toContain(off)
  }, 90_000)

  it('answers only the app: DNS rebinding (another Host) and requests from web pages are refused', async () => {
    engine = localEngine(() => bundleLaunch(root, dir))
    const base = await engine.url()
    const port = Number(new URL(base).port)
    expect(await get(base, '/healthz')).toBe(200)
    // After rebinding, the page's own host name reaches 127.0.0.1; localhost is not the address the app uses either.
    for (const host of ['attacker.example', `attacker.example:${port}`, `localhost:${port}`, `127.0.0.1:${port + 1}`, '127.0.0.1']) {
      expect(await get(base, '/healthz', { Host: host }), host).toBe(403)
      expect(await get(base, '/search?format=json', { Host: host }), host).toBe(403)
    }
    // A web page in a browser sends an Origin, or Sec-Fetch-Site other than "none" (typed by the user): refused even on
    // the right Host. Nothing reaches SearXNG, so no search is made (format=json without q would be a 400).
    expect(await get(base, '/search?format=json', { Origin: 'https://attacker.example' })).toBe(403)
    expect(await get(base, '/search?format=json', { Origin: 'null' })).toBe(403)
    for (const site of ['cross-site', 'same-site', 'same-origin']) expect(await get(base, '/search?format=json', { 'Sec-Fetch-Site': site }), site).toBe(403)
    expect(await get(base, '/search?format=json', { 'Sec-Fetch-Site': 'none' })).toBe(400)
    // Forwarding headers do not help: the check reads the connection's own Host and address, before SearXNG's ProxyFix.
    expect(await get(base, '/healthz', { Host: 'attacker.example', 'X-Forwarded-Host': `127.0.0.1:${port}`, 'X-Forwarded-For': '127.0.0.1' })).toBe(403)
  }, 90_000)

  it('exits by itself when the app goes away (its stdin closes)', async () => {
    const { command, args, env } = bundleLaunch(root, dir)
    const child = spawn(command, args, { env, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true })
    const exited = new Promise((resolve) => child.once('exit', resolve))
    child.stdin.end()
    expect(await exited).toBe(0)
  }, 90_000)
})
