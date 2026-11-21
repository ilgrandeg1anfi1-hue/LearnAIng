// Pieces shared by the chat (App.tsx) and the course view (Course.tsx).
import { memo } from 'react'
import type { Citation } from '../../preload'
import type { Key } from '../../shared/i18n'
import { renderMarkdown } from './markdown'

export type T = (key: Key, vars?: Record<string, string>) => string

// Memoized: every streamed delta or keystroke re-renders App, and re-parsing the whole thread each time made long chats lag.
// `citeLabel`: name of the [n] buttons, with "{n}" left in for renderMarkdown to fill.
export const Prose = memo(function Prose({ content, citations = [], citeLabel }: { content: string; citations?: Citation[]; citeLabel?: string }) {
  return <div className="prose" dangerouslySetInnerHTML={{ __html: renderMarkdown(content, citations.map((c) => ({ n: c.n, source: c.document })), citeLabel) }} />
})

export function PlusIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 3v10M3 8h10" />
    </svg>
  )
}

export function PencilIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M10.5 2.5l3 3L6 13H3v-3z" />
    </svg>
  )
}

export function TrashIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5" />
    </svg>
  )
}

/** An open book: the study courses. */
export function BookIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 4.2C6.6 3 4.6 2.6 2 2.8v9.4c2.6-.2 4.6.2 6 1.4 1.4-1.2 3.4-1.6 6-1.4V2.8c-2.6-.2-4.6.2-6 1.4zM8 4.2v9.4" />
    </svg>
  )
}
