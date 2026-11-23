import { Marked } from 'marked'
import { describe, expect, it } from 'vitest'
import { mathExtension, tex } from './math'

const md = new Marked(mathExtension)
const html = (s: string) => md.parse(s, { async: false })

describe('math in Markdown', () => {
  it('renders every delimiter models use as MathML, keeping the backslash commands', () => {
    for (const s of ['$E = h\\nu$', '\\(E = h\\nu\\)', '\\[E = h\\nu\\]', '$$E = h\\nu$$']) {
      const out = html(`Energia: ${s} fine`)
      expect(out, s).toContain('<math')
      expect(out, s).toContain('ν')
      expect(out, s).not.toContain('\\nu')
    }
  })

  it('renders display blocks on their own lines, also across lines', () => {
    const out = html('Prima\n\n$$\n\\int_0^1 x^2\\,dx = \\frac{1}{3}\n$$\n\nDopo')
    expect(out).toContain('display="block"')
    expect(out).toContain('<mfrac>')
    expect(out).toContain('<p>Dopo</p>')
    expect(html('Testo\n\\[\na^2 + b^2 = c^2\n\\]\naltro')).toContain('display="block"')
  })

  it('renders chemistry with \\ce', () => {
    const out = html('$\\ce{2H2 + O2 -> 2H2O}$')
    expect(out).toContain('<math')
    expect(out).toContain('<msub>')
    expect(out).not.toContain('\\ce')
  })

  it('leaves prices, code and escaped dollars alone', () => {
    expect(html('Costa $5 e $10 al mese')).not.toContain('<math')
    expect(html('Usa `$x$` nel codice')).toContain('<code>$x$</code>')
    expect(html('```\n$$x$$\n```')).not.toContain('<math')
    expect(html('Prezzo $ 5 $')).not.toContain('<math')
  })

  it('shows invalid TeX as code, escaped', () => {
    expect(tex('\\frac{1}{', false)).toBe('<code>\\frac{1}{</code>')
    expect(tex('<img src=x onerror=alert(1)>\\undefinedcommand', false)).not.toContain('<img')
  })

  it('does not run commands that load or link anything', () => {
    const out = tex('\\href{https://example.com}{x} \\includegraphics{a.png}', false)
    expect(out).not.toContain('href=')
    expect(out).not.toContain('<img')
  })

  it('stays fast on pathological input', () => {
    const start = Date.now()
    html(`${'$a'.repeat(5000)} ${'\\('.repeat(5000)}`)
    expect(Date.now() - start).toBeLessThan(2000)
  })
})

describe('math: delimiters across a blank line (QA 2026-11-23)', () => {
  it('a display block never spans a blank line: the paragraph inside stays text', () => {
    expect(html('$$\nx\n\nParagrafo normale\n$$\n\nfine')).toMatch(/<p>Paragrafo normale/)
    expect(html('\\[\nx\n\nParagrafo normale\n\\]\n\nfine')).toMatch(/<p>Paragrafo normale/)
  })
})

