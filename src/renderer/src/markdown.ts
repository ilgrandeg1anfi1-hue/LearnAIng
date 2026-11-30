import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { CITATION } from '../../shared/citations'
import { stripThinking } from '../../shared/reply'
import { mathExtension } from './math'

marked.use(mathExtension)

// Links leave the app only via window.open → main's handler (http(s) only, after confirmation).
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noopener noreferrer')
  }
})

/**
 * Markdown from untrusted sources (model output, pages, user) → sanitized HTML.
 * `cited`: numbers that have a saved citation, with the name of their source; their "[n]" become buttons with `data-cite`
 * (outside code and links), named by `label` with its "{n}" filled in. The source name goes in `data-source`, shown by CSS on hover.
 * `inline`: one line of text, no paragraph around it (the options of an exercise).
 */
export function renderMarkdown(text: string, cited: { n: number; source: string }[] = [], label = '{n}', inline = false): string {
  const parsed = inline ? marked.parseInline(stripThinking(text), { async: false }) : marked.parse(stripThinking(text), { async: false })
  // No forms, styles or ids/names/classes from the content: they could mimic or cover the app's own controls (UI redress).
  // Styles are blocked by the CSP too (style-src 'self'), but not in the dev server: not left to the CSP alone.
  const html = DOMPurify.sanitize(parsed, {
    FORBID_TAGS: ['form', 'input', 'textarea', 'select', 'button', 'style'],
    // The app's own data attributes too: a fake data-message could point a citation at another message's evidence.
    FORBID_ATTR: ['id', 'name', 'class', 'style', 'data-message', 'data-cite', 'data-source'],
  })
  if (!cited.length) return html
  const root = document.createElement('template')
  root.innerHTML = html // already sanitized; a template's content is inert
  const walker = document.createTreeWalker(root.content, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (!n.parentElement?.closest('code, pre, a, math')) nodes.push(n as Text)
  for (const node of nodes) {
    const parts = node.data.split(new RegExp(CITATION.source))
    if (parts.length === 1) continue
    // split() with a capture group alternates text and the numbers inside one "[…]".
    node.replaceWith(
      ...parts.flatMap((part, i): (string | Node)[] => {
        if (i % 2 === 0) return part ? [part] : []
        const numbers = part.split(',').map(Number)
        if (!numbers.every((n) => cited.some((c) => c.n === n))) return [`[${part}]`]
        return numbers.map((n) => {
          const button = document.createElement('button')
          button.type = 'button'
          button.className = 'cite'
          button.dataset.cite = String(n)
          button.textContent = String(n)
          button.setAttribute('aria-label', label.replace('{n}', String(n)))
          // Untrusted (a page title): set as an attribute value and shown with CSS attr(), never parsed as HTML.
          const source = cited.find((c) => c.n === n)?.source.trim()
          if (source) button.dataset.source = source.slice(0, 200)
          return button
        })
      })
    )
  }
  // Sanitized again: what reaches the page always comes straight out of DOMPurify, whatever a re-parse might mutate.
  // The citation buttons (button.cite) are added after the first pass: this pass re-allows only button and class for them.
  return DOMPurify.sanitize(root.innerHTML, { FORBID_TAGS: ['form', 'input', 'textarea', 'select', 'style'], FORBID_ATTR: ['id', 'name', 'style'] })
}
