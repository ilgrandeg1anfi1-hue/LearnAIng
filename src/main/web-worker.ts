// Worker thread entry: reads one fetched page, so hostile markup stalls only this thread. No electron import.
// Tests import this file for readableText: the entry runs only in a worker started with a page (workerData is null otherwise).
import { parentPort, workerData } from 'node:worker_threads'
import { htmlToText, normalize } from './docs'
import type { Fetched } from './web'

/** Main text of a fetched page (Readability, else the whole body), with its title. linkedom runs no scripts and fetches nothing. */
export async function readableText(page: Fetched): Promise<{ title: string; text: string }> {
  if (page.type.toLowerCase().startsWith('text/plain')) return { title: '', text: normalize(page.body) }
  const { parseHTML } = await import('linkedom')
  const { Readability } = await import('@mozilla/readability')
  const { document } = parseHTML(page.body)
  const title = document.title ?? ''
  let article: { title?: string | null; content?: string | null } | null = null
  try {
    article = new Readability(document as unknown as Document).parse()
  } catch {
    // Readability gives up on odd markup: the whole body text below still works.
  }
  return { title: article?.title || title, text: normalize(await htmlToText(article?.content || page.body)) }
}

const job = workerData as { page: Fetched } | null
if (job?.page) void readableText(job.page).then((result) => parentPort!.postMessage(result))
