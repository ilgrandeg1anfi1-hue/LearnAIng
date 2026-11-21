// Runs one parse in a worker thread and turns its outcome into a promise. No electron import: Vitest runs it.
import type { Worker } from 'node:worker_threads'
import { DocError, type DocErrorCode, type Parsed } from './docs'

type Message = { ok: true; parsed: Parsed; size: number } | { ok: false; code?: DocErrorCode; message?: string }

export function runParse(worker: Worker, timeoutMs: number): Promise<{ parsed: Parsed; size: number }> {
  return new Promise((resolve, reject) => {
    let settled = false
    const settle = (fn: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      worker.off('message', onMessage)
      worker.off('exit', onExit)
      void worker.terminate() // a parser library may leave timers or handles open after posting its result
      fn()
    }
    const onMessage = (msg: Message) =>
      settle(() => {
        if (msg.ok) resolve({ parsed: msg.parsed, size: msg.size })
        else if (msg.code) reject(new DocError(msg.code))
        else reject(new Error(msg.message ?? 'parse failed'))
      })
    const onError = (err: Error) =>
      settle(() => {
        // The error listener stays attached after settling: an 'error' with no listener would crash the main process.
        if ((err as { code?: string }).code === 'ERR_WORKER_OUT_OF_MEMORY') reject(new DocError('heavy'))
        else reject(err)
      })
    const onExit = () => settle(() => reject(new Error('parse worker exited without a result')))
    const timer = setTimeout(() => settle(() => reject(new DocError('heavy'))), timeoutMs)
    worker.on('message', onMessage)
    worker.on('error', onError)
    worker.on('exit', onExit)
  })
}
