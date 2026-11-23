import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { translate, type Key } from '../../shared/i18n'
import { EvidenceSummary } from './Evidence'

// DOMPurify needs a window (not in Node): the summary does not use Markdown.
vi.mock('./markdown', () => ({ renderMarkdown: () => '' }))

const t = (key: Key, vars?: Record<string, string>) => translate('it', key, vars)
const side = (n: number) => ({ n, quote: 'q', found: true, before: '', match: 'q', after: '' })
const summary = (evidence: unknown) => renderToStaticMarkup(<EvidenceSummary message={{ id: 1, evidence } as never} t={t} onOpen={() => {}} />)

describe('EvidenceSummary (QA 2026-11-23)', () => {
  it('contradictions without claims still open the panel', () => {
    const html = summary({ claims: [], conflicts: [{ note: 'discordanza', verified: true, quotes: [side(1), side(2)] }] })
    expect(html).toContain('<button')
    expect(html).toContain(t('verify.conflictCount', { count: '1' }))
  })

  it('nothing checked: the warning, no button', () => {
    expect(summary({ claims: [], conflicts: [] })).toContain(t('verify.none'))
  })
})
