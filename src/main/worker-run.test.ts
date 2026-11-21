import { Worker } from 'node:worker_threads'
import { describe, expect, it, vi } from 'vitest'
import { DocError } from './docs'
import { runParse } from './worker-run'

const post = (value: string) => `require('node:worker_threads').parentPort.postMessage(${value})`

/** Runs `runParse` on an eval worker and returns the rejection, or null if it resolved. */
async function failure(code: string, timeoutMs = 5000, options: { resourceLimits?: { maxOldGenerationSizeMb: number } } = {}) {
  try {
    await runParse(new Worker(code, { eval: true, ...options }), timeoutMs)
    return null
  } catch (e) {
    return e
  }
}

describe('runParse', () => {
  it('resolves with the parsed document and its size', async () => {
    const parsed = { kind: 'txt', pages: null, parts: [{ page: null, text: 'ciao' }] }
    const result = await runParse(new Worker(post(JSON.stringify({ ok: true, parsed, size: 4 })), { eval: true }), 5000)
    expect(result).toEqual({ parsed, size: 4 })
  })

  it('rejects with the DocError code the worker reports', async () => {
    const e = await failure(post(`{ ok: false, code: 'corrupt' }`))
    expect(e).toBeInstanceOf(DocError)
    expect((e as DocError).code).toBe('corrupt')
  })

  it('rejects with a plain Error for any other failure', async () => {
    const e = await failure(post(`{ ok: false, message: 'boom' }`))
    expect(e).toBeInstanceOf(Error)
    expect(e).not.toBeInstanceOf(DocError)
    expect((e as Error).message).toBe('boom')
  })

  it('gives up on a worker that never answers, and terminates it', async () => {
    const worker = new Worker('while (true) {}', { eval: true })
    const terminate = vi.spyOn(worker, 'terminate')
    const e = await runParse(worker, 200).catch((err: unknown) => err)
    expect(e).toBeInstanceOf(DocError)
    expect((e as DocError).code).toBe('heavy')
    expect(terminate).toHaveBeenCalled()
  })

  it('reports a worker that runs out of memory as heavy', async () => {
    const code = 'const keep = []; while (true) keep.push("x".repeat(1000000) + keep.length)'
    const e = await failure(code, 10_000, { resourceLimits: { maxOldGenerationSizeMb: 16 } })
    expect(e).toBeInstanceOf(DocError)
    expect((e as DocError).code).toBe('heavy')
  })

  it('rejects when the worker exits without a message', async () => {
    const e = await failure('process.exit(0)')
    expect(e).toBeInstanceOf(Error)
    expect(e).not.toBeInstanceOf(DocError)
  })
})
