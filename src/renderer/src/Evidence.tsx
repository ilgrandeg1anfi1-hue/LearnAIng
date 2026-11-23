// The verification of a research answer (ADR 017): every claim with its state and kind, contradictions first. A quote
// opens the source's own text around the passage, highlighted, with a link that opens the page at that passage.
// shortcut: claims live in this panel, not highlighted in the report text (needs locating each sentence in the rendered
// Markdown); add that if the panel is not enough.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Evidence, Message, Source } from '../../preload'
import { CloseIcon, type T } from './ui'

type Quote = Evidence['claims'][number]['quotes'][number]

/** Under a research answer: how many claims passed, and the button that opens the panel. Nothing for answers before 0.7. */
export function EvidenceSummary({ message: m, t, onOpen }: { message: Message; t: T; onOpen: (button: HTMLButtonElement) => void }) {
  const e = m.evidence
  if (!e) return null
  if (!e.claims.length && !e.conflicts.length) return <p className="evidence-summary warning">{t('verify.none')}</p>
  const verified = e.claims.filter((c) => c.verified).length
  // Contradictions alone still open the panel, which lists them.
  const parts = e.claims.length ? [t('verify.summary', { verified: String(verified), total: String(e.claims.length) })] : []
  if (e.conflicts.length) parts.push(t('verify.conflictCount', { count: String(e.conflicts.length) }))
  return (
    <p className={`evidence-summary${verified < e.claims.length || e.conflicts.length ? ' warning' : ''}`}>
      <button type="button" onClick={(ev) => onOpen(ev.currentTarget)}>
        {parts.join(' · ')}
      </button>
    </p>
  )
}

/** The page at the passage (URL text fragment): its first and last words, so long passages still match. */
function atPassage(url: string, q: Quote): string {
  if (!q.found) return url
  const enc = (s: string) => encodeURIComponent(s).replace(/-/g, '%2D')
  const words = q.match.split(/\s+/).filter(Boolean)
  const text = words.length <= 8 ? enc(words.join(' ')) : `${enc(words.slice(0, 4).join(' '))},${enc(words.slice(-4).join(' '))}`
  return `${url.split('#')[0]}#:~:text=${text}`
}

function State({ ok, t }: { ok: boolean; t: T }) {
  return <span className={`state ${ok ? 'ok' : 'bad'}`}>{t(ok ? 'verify.verified' : 'verify.unverified')}</span>
}

export function EvidencePanel({ message: m, t, onClose }: { message: Message; t: T; onClose: () => void }) {
  const [open, setOpen] = useState<Quote | null>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  const source = (n: number) => m.sources.find((s) => s.n === n)
  const back = () => setOpen(null)
  // Back in the list (kept mounted, only hidden), focus returns to the quote that was opened, before the next key press.
  useLayoutEffect(() => {
    if (!open) opener.current?.focus()
  }, [open])
  const quotes = (list: Quote[]) =>
    list.length ? (
      <ul className="quotes">
        {list.map((q, i) => {
          const s = source(q.n)
          const title = s ? s.title : t('verify.missing', { n: String(q.n) })
          return (
            <li key={i}>
              <button
                type="button"
                className={`quote ${q.found ? 'ok' : 'bad'}`}
                aria-label={t('verify.openQuote', { n: String(q.n), source: title })}
                onClick={(ev) => {
                  opener.current = ev.currentTarget
                  setOpen(q)
                }}
              >
                [{q.n}] {title}
              </button>
            </li>
          )
        })}
      </ul>
    ) : (
      <p className="muted">{t('verify.noQuote')}</p>
    )
  const e = m.evidence
  return (
    <aside className="evidence checks" aria-label={t('verify.title')} onKeyDown={(ev) => ev.key === 'Escape' && (open ? back() : onClose())}>
      <header>
        <h2>{t('verify.title')}</h2>
        <button className="icon" autoFocus aria-label={t('evidence.close')} title={t('evidence.close')} onClick={onClose}>
          <CloseIcon />
        </button>
      </header>
      {open && <Passage quote={open} source={source(open.n)} t={t} onBack={back} />}
      {e && (
        <div className="checks-list" hidden={open !== null}>
          {e.conflicts.length > 0 && (
            <section>
              <h3>{t('verify.conflicts')}</h3>
              <ul>
                {e.conflicts.map((c, i) => (
                  <li key={i} className="conflict">
                    <State ok={c.verified} t={t} />
                    <p>{c.note}</p>
                    {quotes(c.quotes)}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section>
            <h3>{t('verify.claims')}</h3>
            <ol>
              {e.claims.map((c, i) => (
                <li key={i} className={`claim ${c.verified ? 'ok' : 'bad'}`}>
                  <State ok={c.verified} t={t} /> <span className="kind">{t(`verify.kind.${c.kind}`)}</span>
                  <p>{c.text}</p>
                  {quotes(c.quotes)}
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
    </aside>
  )
}

/** One quote in its source: the page's own text with the passage marked and scrolled to, or why it is not there. */
function Passage({ quote: q, source, t, onBack }: { quote: Quote; source?: Source; t: T; onBack: () => void }) {
  const target = useRef<HTMLElement>(null)
  useEffect(() => {
    // Block body: scrollIntoView returns a Promise in Electron 45, and a returned value would become the cleanup.
    target.current?.scrollIntoView({ block: 'center' })
    target.current?.focus()
  }, [])
  return (
    <div className="passage-view">
      <button type="button" className="back" onClick={onBack}>
        ← {t('verify.back')}
      </button>
      <p className="source">
        [{q.n}] {source ? source.title : t('verify.missing', { n: String(q.n) })}
      </p>
      {source && (
        <p className="source-url">
          <a href={atPassage(source.url, q)} target="_blank" rel="noreferrer">
            {t('verify.openPage')}
          </a>
        </p>
      )}
      {q.found ? (
        <blockquote className="passage">
          {q.before}
          <mark ref={(el) => void (target.current = el)} tabIndex={-1}>
            {q.match}
          </mark>
          {q.after}
        </blockquote>
      ) : (
        <>
          <p className="warning" ref={(el) => void (target.current = el)} tabIndex={-1}>
            {t('verify.notFound')}
          </p>
          <p className="muted">{t('verify.modelQuote')}</p>
          <blockquote className="passage">{q.quote}</blockquote>
        </>
      )}
    </div>
  )
}
