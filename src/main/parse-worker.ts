// Worker thread entry: parses one uploaded file, so a huge or hostile file stalls only this thread. No electron import.
import { readFile, stat } from 'node:fs/promises'
import { parentPort, workerData } from 'node:worker_threads'
import { DocError, MAX_FILE_BYTES, parse } from './docs'

const { path, name } = workerData as { path: string; name: string }
const port = parentPort!

async function run() {
  if ((await stat(path)).size > MAX_FILE_BYTES) throw new DocError('tooBig') // before reading it into memory
  const data = await readFile(path)
  return { parsed: await parse(name, data), size: data.length }
}

run().then(
  (result) => port.postMessage({ ok: true, ...result }),
  (e: unknown) =>
    port.postMessage(e instanceof DocError ? { ok: false, code: e.code } : { ok: false, message: e instanceof Error ? e.message : String(e) })
)
