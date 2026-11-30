import { describe, expect, it } from 'vitest'
import { locate, normalize, parseEvidence, toEvidence } from './verify'

const NBSP = String.fromCharCode(0xa0)
const SOFT_HYPHEN = String.fromCharCode(0xad)
const ZWSP = String.fromCharCode(0x200b)

describe('normalize', () => {
  it('folds case, typography and whitespace, keeps letters and accents', () => {
    expect(normalize(`  L’Ape  “operaia” —${NBSP}vive\n\t30 giorni…  `).text).toBe(`l'ape "operaia" - vive 30 giorni...`)
    expect(normalize('ﬁore ＡＢＣ').text).toBe('fiore abc') // ligature, full-width
    expect(normalize(`impol${SOFT_HYPHEN}lina${ZWSP}zione`).text).toBe('impollinazione')
    expect(normalize('perché è così').text).toBe('perché è così')
    expect(normalize('perché').text).not.toBe('perche')
  })

  it('composes decomposed accents (NFC), so "e" + combining acute matches "é"', () => {
    expect(normalize('perche' + String.fromCharCode(0x301)).text).toBe('perché')
  })

  it('maps every normalized character back to the character it came from', () => {
    const raw = 'A  ﬁ’b'
    const n = normalize(raw)
    expect(n.text).toBe("a fi'b")
    expect(n.at).toEqual([0, 1, 3, 3, 4, 5])
    expect(n.at.length).toBe(n.text.length)
  })

  it('empty and blank text', () => {
    expect(normalize('').text).toBe('')
    expect(normalize(' \n ').text).toBe('')
  })
})

describe('locate', () => {
  const page = 'Introduzione.\nLe api impollinano il 75%  delle colture alimentari, secondo la FAO.\nAltro testo.'

  it('finds a quote that differs only by case, quotes and spacing, and returns the page’s own text', () => {
    const hit = locate('"le API impollinano il 75% delle colture"', normalize(page))
    expect(hit?.match).toBe('Le api impollinano il 75%  delle colture')
    expect(hit?.before).toBe('Introduzione.\n')
    expect(hit?.after).toBe(' alimentari, secondo la FAO.\nAltro testo.')
  })

  it('a paraphrase or a changed number is not found', () => {
    expect(locate('Le api impollinano tre quarti delle colture', normalize(page))).toBeUndefined()
    expect(locate('Le api impollinano il 80% delle colture', normalize(page))).toBeUndefined()
  })

  it('ellipses skip text, but the parts must be in order', () => {
    expect(locate('Le api impollinano … secondo la FAO', normalize(page))?.match).toBe('Le api impollinano il 75%  delle colture alimentari, secondo la FAO')
    expect(locate('Le api impollinano [...] la FAO', normalize(page))).toBeDefined()
    expect(locate('secondo la FAO … Le api impollinano', normalize(page))).toBeUndefined()
  })

  it('too short a quote is not evidence', () => {
    expect(locate('Le api', normalize(page))).toBeUndefined()
    expect(locate('…', normalize(page))).toBeUndefined()
  })

  it('undoes the prompt fence ("<" sent as "&lt;")', () => {
    expect(locate('se x &lt; 3 allora y vale 2', normalize('Regola: se x < 3 allora y vale 2.'))?.match).toBe('se x < 3 allora y vale 2')
  })

  it('keeps a character outside the BMP whole at the end of the match', () => {
    const emoji = String.fromCodePoint(0x1f41d)
    expect(locate(`le api sono utili ${emoji}`, normalize(`Sì, le api sono utili ${emoji}!`))?.match).toBe(`le api sono utili ${emoji}`)
  })
})

describe('toEvidence', () => {
  const pages = ['Le api impollinano il 75% delle colture alimentari.', 'Secondo altri studi le api impollinano il 35% delle colture.']
  const report = 'Le api impollinano il 75% delle colture. Inventata, mista: quote from the wrong source.'

  it('a claim whose quotes are all in their sources is verified, linked to the right source and passage', () => {
    const e = toEvidence({ claims: [{ text: 'Le api impollinano il 75% delle colture.', kind: 'fact', cites: [{ n: 1, quote: 'Le api impollinano il 75% delle colture' }] }], conflicts: [] }, pages, report)
    expect(e?.claims).toEqual([
      {
        text: 'Le api impollinano il 75% delle colture.',
        kind: 'fact',
        verified: true,
        quotes: [{ n: 1, quote: 'Le api impollinano il 75% delle colture', found: true, before: '', match: 'Le api impollinano il 75% delle colture', after: ' alimentari.' }]
      }
    ])
    expect(pages[e!.claims[0].quotes[0].n - 1]).toContain(e!.claims[0].quotes[0].match)
  })

  it('an invented quote leaves the claim unverified, even next to a real one', () => {
    const e = toEvidence(
      {
        claims: [
          { text: 'Inventata.', kind: 'fact', cites: [{ n: 1, quote: 'Le api producono il 90% del miele mondiale' }] },
          { text: 'Mista.', kind: 'fact', cites: [{ n: 1, quote: 'Le api impollinano il 75% delle colture' }, { n: 2, quote: 'le api impollinano il 50% delle colture' }] },
          { text: 'Quote from the wrong source.', kind: 'fact', cites: [{ n: 2, quote: 'Le api impollinano il 75% delle colture' }] }
        ],
        conflicts: []
      },
      pages,
      report
    )!
    expect(e.claims.map((c) => c.verified)).toEqual([false, false, false])
    expect(e.claims[0].quotes[0]).toMatchObject({ found: false, match: '', before: '', after: '' })
    expect(e.claims[1].quotes.map((q) => q.found)).toEqual([true, false])
  })

  it('a citation of a source that does not exist is kept, not found; a claim without quotes is unverified', () => {
    const e = toEvidence({ claims: [{ text: 'A.', kind: 'fact', cites: [{ n: 7, quote: 'Le api impollinano il 75% delle colture' }] }, { text: 'B.', kind: 'hypothesis', cites: [] }] }, pages, report)!
    expect(e.claims[0]).toMatchObject({ verified: false, quotes: [{ n: 7, found: false }] })
    expect(e.claims[1]).toMatchObject({ verified: false, quotes: [], kind: 'hypothesis' })
    expect(e.conflicts).toEqual([]) // missing list: none
  })

  it('kinds: an unknown one reads as uncertain; malformed items are dropped', () => {
    const e = toEvidence({ claims: [{ text: 'X.', kind: 'certain', cites: [{ n: '1', quote: 'x' }, 'no', { n: 1 }] }, { kind: 'fact' }, 'text', null] }, pages, report)!
    expect(e.claims).toEqual([{ text: 'X.', kind: 'uncertain', verified: false, quotes: [] }])
  })

  it('the wrong shape is undefined (askJson retries)', () => {
    expect(toEvidence(undefined, pages, report)).toBeUndefined()
    expect(toEvidence({ claims: 'none' }, pages, report)).toBeUndefined()
    expect(toEvidence([], pages, report)).toBeUndefined()
  })

  it('contradictory sources: the conflict is reported, verified when both passages are found in two sources', () => {
    const e = toEvidence(
      {
        claims: [],
        conflicts: [
          { note: '75% contro 35%', sides: [{ n: 1, quote: 'impollinano il 75% delle colture' }, { n: 2, quote: 'le api impollinano il 35% delle colture' }] },
          { note: 'one source against itself', sides: [{ n: 1, quote: 'impollinano il 75% delle colture' }, { n: 1, quote: 'Le api impollinano il 75%' }] },
          { note: 'invented side', sides: [{ n: 1, quote: 'impollinano il 75% delle colture' }, { n: 2, quote: 'le api impollinano il 5% delle colture' }] },
          { note: 'one side only', sides: [{ n: 1, quote: 'impollinano il 75% delle colture' }] }
        ]
      },
      pages,
      report
    )!
    expect(e.conflicts.map((c) => [c.note, c.verified])).toEqual([
      ['75% contro 35%', true],
      ['one source against itself', false],
      ['invented side', false]
    ])
    expect(e.conflicts[0].quotes.map((q) => [q.n, q.match])).toEqual([
      [1, 'impollinano il 75% delle colture'],
      [2, 'le api impollinano il 35% delle colture']
    ])
  })

  it("claims that are not in the report and contradictions found in no page are dropped (the model's own text)", () => {
    const e = toEvidence(
      {
        claims: [
          { text: 'The study was funded by the National Institutes of Health.', kind: 'fact', cites: [{ n: 1, quote: 'funded by the National Institutes of Health' }] },
          { text: 'Le api impollinano tre quarti delle colture.', kind: 'fact', cites: [] }, // paraphrase: most words are the report's
          { text: 'Il 75%.', kind: 'fact', cites: [] } // no word to judge by: kept
        ],
        conflicts: [{ note: 'Dates of study commencement differ', sides: [{ n: 1, quote: 'the study began in 2019' }, { n: 2, quote: 'the study began in 2020' }] }]
      },
      pages,
      'Le api impollinano il 75% delle colture alimentari, secondo la FAO.'
    )!
    expect(e.claims.map((c) => c.text)).toEqual(['Le api impollinano tre quarti delle colture.', 'Il 75%.'])
    expect(e.conflicts).toEqual([])
  })

  it('caps the number of claims', () => {
    const claims = Array.from({ length: 60 }, (_, i) => ({ text: `C${i}`, kind: 'fact', cites: [] }))
    expect(toEvidence({ claims }, pages, report)!.claims.length).toBe(40)
  })
})

describe('parseEvidence', () => {
  it('reads saved evidence back; anything malformed is none', () => {
    const e = { claims: [], conflicts: [] }
    expect(parseEvidence(JSON.stringify(e))).toEqual(e)
    expect(parseEvidence(null)).toBeNull()
    expect(parseEvidence('{')).toBeNull()
    expect(parseEvidence('{"claims": 1}')).toBeNull()
    expect(parseEvidence('null')).toBeNull()
  })

  it('validates every element the panel renders (hostile import: a null claim crashed the renderer)', () => {
    const quote = { n: 1, quote: 'q', found: true, before: '', match: 'q', after: '' }
    const ok = { claims: [{ text: 't', kind: 'fact', verified: true, quotes: [quote] }], conflicts: [{ note: 'n', verified: false, quotes: [quote, quote] }] }
    expect(parseEvidence(JSON.stringify(ok))).toEqual(ok)
    for (const bad of [
      { claims: [null], conflicts: [] },
      { claims: [{ ...ok.claims[0], text: { x: 1 } }], conflicts: [] },
      { claims: [{ ...ok.claims[0], kind: 'other' }], conflicts: [] },
      { claims: [{ ...ok.claims[0], quotes: [{ ...quote, match: 5 }] }], conflicts: [] },
      { claims: [], conflicts: [{ note: 'n', verified: true, quotes: null }] }
    ])
      expect(parseEvidence(JSON.stringify(bad))).toBeNull()
  })
})

describe('toEvidence: citations that cannot be checked (QA 2026-11-23)', () => {
  const pages = ['Le api impollinano il 75% delle colture alimentari.', 'Secondo altri studi le api impollinano il 35% delle colture.']
  const report = 'Le api impollinano il 75% delle colture. Inventata, mista: quote from the wrong source.'
  const REAL = 'Le api impollinano il 75% delle colture'
  const claim = (cites: unknown[]) => toEvidence({ claims: [{ text: 'C.', kind: 'fact', cites }], conflicts: [] }, pages, report)!.claims[0]

  it('a citation with index 0, negative, too large or without a quote leaves the claim unverified', () => {
    for (const bad of [{ n: 0, quote: REAL }, { n: -1, quote: REAL }, { n: 1000, quote: REAL }, { n: 1, quote: '' }, 'testo']) {
      expect(claim([{ n: 1, quote: REAL }, bad]).verified, JSON.stringify(bad)).toBe(false)
    }
    expect(claim([{ n: 1, quote: REAL }]).verified).toBe(true)
  })

  it('past the four quotes shown, an invented one still counts and is the one shown', () => {
    const c = claim([...Array.from({ length: 5 }, () => ({ n: 1, quote: REAL })), { n: 2, quote: 'il miele mondiale cresce del 40%' }])
    expect(c.verified).toBe(false)
    expect(c.quotes).toHaveLength(4)
    expect(c.quotes[0]).toMatchObject({ n: 2, found: false })
  })

  it('scattered words joined by ellipses, or parts far apart, are not a copied passage', () => {
    const page = `Le api sono in pericolo. Il rapporto della FAO dice che il governo non ha stanziato fondi per le api. ${'Altro testo. '.repeat(100)}Fine della pagina qui.`
    expect(locate('le api ... FAO ... stanziato fondi', normalize(page))).toBeUndefined()
    expect(locate('Le api sono in pericolo ... Fine della pagina qui', normalize(page))).toBeUndefined()
    expect(locate('Le api sono in pericolo ... Il rapporto della FAO', normalize(page))).toBeDefined()
  })
})
