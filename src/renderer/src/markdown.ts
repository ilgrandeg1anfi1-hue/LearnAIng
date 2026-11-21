import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { CITATION } from '../../shared/citations'

// Links leave the app only via window.open → main's handler (http(s) only, after confirmation).
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noopener noreferrer')
  }
})

/**
 * Markdown from untrusted sources (model output, pages, user) → sanitized HTML.
 * `cited`: numbers that have a saved citation; their "[n]" become buttons with `data-cite` (outside code and links),
 * named by `label` with its "{n}" filled in.
 */
export function renderMarkdown(text: string, cited: number[] = [], label = '{n}'): string {
  const html = DOMPurify.sanitize(marked.parse(text, { async: false }))
  if (!cited.length) return html
  const root = document.createElement('template')
  root.innerHTML = html // already sanitized; a template's content is inert
  const walker = document.createTreeWalker(root.content, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (!n.parentElement?.closest('code, pre, a')) nodes.push(n as Text)
  for (const node of nodes) {
    const parts = node.data.split(new RegExp(CITATION.source))
    if (parts.length === 1) continue
    // split() with a capture group alternates text and the numbers inside one "[…]".
    node.replaceWith(
      ...parts.flatMap((part, i): (string | Node)[] => {
        if (i % 2 === 0) return part ? [part] : []
        const numbers = part.split(',').map(Number)
        if (!numbers.every((n) => cited.includes(n))) return [`[${part}]`]
        return numbers.map((n) => {
          const button = document.createElement('button')
          button.type = 'button'
          button.className = 'cite'
          button.dataset.cite = String(n)
          button.textContent = String(n)
          button.setAttribute('aria-label', label.replace('{n}', String(n)))
          return button
        })
      })
    )
  }
  // Sanitized again: what reaches the page always comes straight out of DOMPurify, whatever a re-parse might mutate.
  return DOMPurify.sanitize(root.innerHTML)
}
