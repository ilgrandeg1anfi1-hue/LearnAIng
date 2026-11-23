// TeX in model output ($…$, $$…$$, \(…\), \[…\], \ce{…} for chemistry) → MathML, rendered natively by Chromium.
// MathML output only: KaTeX's HTML output needs inline styles, which the CSP (style-src 'self') blocks, plus its fonts.
// No DOM here, so Vitest runs it; the result still goes through DOMPurify in markdown.ts.
import katex from 'katex'
import 'katex/contrib/mhchem'
import type { MarkedExtension, Tokens } from 'marked'

const CACHE_MAX = 500
// Streaming re-renders the whole answer every frame: each formula is converted once.
const cache = new Map<string, string>()

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** One formula → MathML; invalid TeX stays readable as code instead of half-rendered markup. */
export function tex(source: string, display: boolean): string {
  const key = `${display ? 'D' : 'I'}${source}`
  let html = cache.get(key)
  if (html === undefined) {
    try {
      // trust: false keeps \href, \includegraphics and the like out; the size limits stop pathological input.
      html = katex
        .renderToString(source, { output: 'mathml', displayMode: display, throwOnError: true, trust: false, strict: 'ignore', maxSize: 50, maxExpand: 1000 })
        // The TeX source annotation: hidden by Chromium, but text a sanitizer could unwrap into view.
        .replace(/<annotation[\s\S]*?<\/annotation>/g, '')
    } catch {
      html = `<code>${escapeHtml(source)}</code>`
    }
    if (cache.size >= CACHE_MAX) cache.clear()
    cache.set(key, html)
  }
  return html
}

type MathToken = Tokens.Generic & { text: string; display: boolean }

// $…$ follows Pandoc's rule, so prices are left alone ("$5 e $10"): no space just inside the dollars, no digit right after.
// A formula never spans a blank line ((?!\n[ \t]*\n)): an unclosed delimiter would swallow the paragraphs after it.
const INLINE = [
  { re: /^\$\$(?!\$)((?:(?!\n[ \t]*\n)[\s\S])+?)\$\$/, display: true },
  { re: /^\\\[((?:(?!\n[ \t]*\n)[\s\S])+?)\\\]/, display: true },
  { re: /^\\\(((?:(?!\n[ \t]*\n)[\s\S])+?)\\\)/, display: false },
  { re: /^\$(?![\s$])((?:\\.|[^\\$\n])+?)(?<!\s)\$(?!\d)/, display: false }
]
const BLOCK = /^ {0,3}(?:\$\$((?:(?!\n[ \t]*\n)[\s\S])+?)\$\$|\\\[((?:(?!\n[ \t]*\n)[\s\S])+?)\\\])[ \t]*(?:\n+|$)/

/** marked extension: runs before marked's own escapes, which would turn "\(" into "(" and "\frac" into "frac". */
export const mathExtension: MarkedExtension = {
  extensions: [
    {
      name: 'mathBlock',
      level: 'block',
      // Only at a line start: a "$$" in the middle of a sentence is the inline rule's.
      start: (src) => src.match(/^ {0,3}(?:\$\$|\\\[)/m)?.index,
      tokenizer(src) {
        const m = BLOCK.exec(src)
        if (!m) return undefined
        return { type: 'mathBlock', raw: m[0], text: (m[1] ?? m[2]).trim(), display: true } satisfies MathToken
      },
      renderer: (token) => `${tex((token as MathToken).text, true)}\n`
    },
    {
      name: 'mathInline',
      level: 'inline',
      start: (src) => {
        const i = src.search(/\$|\\[[(]/)
        return i < 0 ? undefined : i
      },
      tokenizer(src) {
        for (const { re, display } of INLINE) {
          const m = re.exec(src)
          if (m && m[1].trim()) return { type: 'mathInline', raw: m[0], text: m[1].trim(), display } satisfies MathToken
        }
        return undefined
      },
      renderer: (token) => tex((token as MathToken).text, (token as MathToken).display)
    }
  ]
}
