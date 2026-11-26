// SearXNG shipped with the app (ADR 021): its own embeddable Python (vendor/searxng, resources/searxng once packaged)
// runs it on 127.0.0.1, on a port the launcher binds itself and announces, only while the app runs. Started early,
// restarted on demand after a crash or a hang, stopped on quit; the launcher exits by itself if the app dies (stdin
// closed). No electron import: Vitest runs it.
import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { SearchError, searchProvider, type SearchProvider } from './search'

export type Launch = { command: string; args: string[]; env: NodeJS.ProcessEnv }

/** How to start the bundle in `root`; `tmp` gets SearXNG's caches (it writes them to the temp folder). */
export function bundleLaunch(root: string, tmp: string): Launch {
  return {
    command: join(root, 'python', 'python.exe'),
    args: ['-m', 'learnaing_searxng'],
    env: {
      ...process.env,
      SEARXNG_SETTINGS_PATH: join(root, 'settings.yml'),
      // A new one every start: nothing of SearXNG's (cookies, preferences) has to survive a restart.
      SEARXNG_SECRET: randomBytes(32).toString('hex'),
      // The install folder may be read-only (Program Files, MSIX): no .pyc files written next to the sources.
      PYTHONDONTWRITEBYTECODE: '1',
      PYTHONUTF8: '1',
      TEMP: tmp,
      TMP: tmp
    }
  }
}

export type LocalEngine = {
  /** Base URL of the running server, started (once, shared by concurrent callers) when it is not running. */
  url(): Promise<string>
  /** The server at `base` stopped answering: kill it, so the next url() starts a new one. */
  failed(base: string): void
  stop(): void
}

const READY_TIMEOUT_MS = 60_000 // first start on a slow disk, with the antivirus scanning every file
/** After a failed start, searches fail at once with its error for this long; the next research tries again. */
const RETRY_AFTER_MS = 30_000

/**
 * The launcher binds 127.0.0.1 on a port the system picks and prints `LEARNAING_PORT=<n>` (learnaing_searxng.py):
 * a port chosen here and handed over could be taken by another process in between, which would then get the queries.
 */
const ANNOUNCE = /^LEARNAING_PORT=(\d{1,5})$/

export function localEngine(launch: () => Launch, readyTimeoutMs = READY_TIMEOUT_MS): LocalEngine {
  let child: ChildProcess | null = null
  let ready: string | null = null
  let starting: Promise<string> | null = null
  let failure: { at: number; error: unknown } | null = null
  let stops = 0 // a start ended by stop() (quit, another engine chosen) is not a failure to remember

  async function start(): Promise<string> {
    const { command, args, env } = launch()
    const p = spawn(command, args, { env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    child = p
    // stdout is read to its end too (a full pipe would block the server); only the announcement counts.
    const announced = new Promise<string>((resolve) => {
      if (!p.stdout) return
      createInterface({ input: p.stdout }).on('line', (line) => {
        const port = ANNOUNCE.exec(line.trim())?.[1]
        if (port) resolve(`http://127.0.0.1:${port}`)
      })
    })
    // Read all of stderr (a full pipe would block the server); keep only the last line, to explain a failed start.
    // Request lines carry the queries: they stay in memory and are never shown once the server is up.
    let last = ''
    p.stderr?.setEncoding('utf8').on('data', (d: string) => (last = d.trim().split(/\r?\n/).at(-1) || last))
    const exited = new Promise<never>((_, reject) => {
      p.once('error', reject)
      p.once('exit', (code) => reject(new Error(`exit code ${code}${last ? `: ${last}` : ''}`)))
    })
    exited.catch(() => {})
    p.once('exit', () => {
      if (child !== p) return
      child = null
      ready = null
    })
    let timer: NodeJS.Timeout | undefined
    const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(`not ready after ${readyTimeoutMs / 1000} s`)), readyTimeoutMs)))
    late.catch(() => {})
    let base: string
    try {
      base = await Promise.race([announced, exited, late])
      while (!(await Promise.race([healthy(base), exited, late]))) await Promise.race([new Promise((r) => setTimeout(r, 250)), exited, late])
    } catch (e) {
      p.kill()
      throw new SearchError('local', (e as Error).message.slice(0, 200))
    } finally {
      clearTimeout(timer)
    }
    if (child !== p) throw new SearchError('local', 'stopped while starting')
    ready = base
    return base
  }

  return {
    url() {
      if (ready) return Promise.resolve(ready)
      // The searches of one research come one after another: each would wait for a start that just failed.
      if (failure && Date.now() - failure.at < RETRY_AFTER_MS) return Promise.reject(failure.error)
      const at = stops
      starting ??= start()
        .catch((error: unknown) => {
          if (stops === at) failure = { at: Date.now(), error }
          throw error
        })
        .finally(() => (starting = null))
      return starting
    },
    failed(base) {
      if (ready === base) this.stop()
    },
    stop() {
      stops++
      failure = null
      child?.kill()
      child = null
      ready = null
    }
  }
}

/**
 * Searches through the local server. A network error means it died or hangs (crash, sleep, killed): it is restarted
 * and the search tried once more. Other errors (an engine refused, bad answer) are SearXNG's own and go up as they are.
 */
export function bundledProvider(local: LocalEngine): SearchProvider {
  return {
    async search(query, count, signal) {
      const base = await until(local.url(), signal)
      try {
        return await searchProvider({ kind: 'searxng', baseUrl: base }).search(query, count, signal)
      } catch (e) {
        if (!(e instanceof SearchError && e.code === 'network')) throw e
        local.failed(base)
        return searchProvider({ kind: 'searxng', baseUrl: await until(local.url(), signal) }).search(query, count, signal)
      }
    }
  }
}

/** Stop must not wait for a start (up to READY_TIMEOUT_MS): the caller gives up, the start goes on for the next search. */
function until<T>(p: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return p
  signal.throwIfAborted()
  let onAbort = () => {}
  const aborted = new Promise<never>((_, reject) => signal.addEventListener('abort', (onAbort = () => reject(signal.reason)), { once: true }))
  return Promise.race([p, aborted]).finally(() => signal.removeEventListener('abort', onAbort))
}

async function healthy(base: string): Promise<boolean> {
  try {
    return (await fetch(`${base}/healthz`, { signal: AbortSignal.timeout(2000) })).ok
  } catch {
    return false
  }
}

