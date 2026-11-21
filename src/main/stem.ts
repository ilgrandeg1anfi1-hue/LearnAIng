// Search stems: Snowball Italian and English (Porter2) stemmers, ported from the official
// .sbl sources (snowballstem.org/algorithms/italian and /english), plus a derivational variant.
// In Snowball `or` binds tighter than sequencing; the code below follows that reading.

type Marks = { rv: number; r1: number; r2: number }
type Action = (stem: string, m: Marks) => string | null

/** Longest suffix of `w` in `list` that starts at or after index `min`. */
function longestSuffix(w: string, list: readonly string[], min = 0): string | undefined {
  let best: string | undefined
  for (const s of list) {
    if (w.endsWith(s) && w.length - s.length >= min && (best === undefined || s.length > best.length)) best = s
  }
  return best
}

/** Snowball `gopast`: index just past the first char at or after `from` where `test` holds, or -1. */
function gopast(w: string, from: number, test: (c: string) => boolean): number {
  for (let i = from; i < w.length; i++) if (test(w[i])) return i + 1
  return -1
}

/** Snowball `gopast v gopast non-v`: index just past the first vowel-then-consonant pair from `from`, or -1. */
function afterVC(w: string, from: number, isV: (c: string) => boolean): number {
  const a = gopast(w, from, isV)
  return a < 0 ? -1 : gopast(w, a, (c) => !isV(c))
}

// ---- Italian ----

const IT_V = 'aeiouàèìòù'
const itV = (c: string) => IT_V.includes(c)

/** Prelude: acute to grave, qu -> qU, and i/u between vowels -> I/U (no longer vowels). */
function itPrelude(word: string): string {
  const c = word
    .replace(/á/g, 'à')
    .replace(/é/g, 'è')
    .replace(/í/g, 'ì')
    .replace(/ó/g, 'ò')
    .replace(/ú/g, 'ù')
    .replace(/qu/g, 'qU')
    .split('')
  for (let i = 0; i + 2 < c.length; ) {
    if (itV(c[i]) && (c[i + 1] === 'u' || c[i + 1] === 'i') && itV(c[i + 2])) {
      c[i + 1] = c[i + 1].toUpperCase()
      i += 3
    } else i++
  }
  return c.join('')
}

/** RV, R1, R2 of the Italian stemmer (mark_regions). */
function itMarks(w: string): Marks {
  const n = w.length
  let rv = n
  if (w.startsWith('divan')) rv = 5
  else if (n >= 2) {
    const v0 = itV(w[0])
    const v1 = itV(w[1])
    let r = -1
    if (v0 && !v1) r = gopast(w, 2, itV)
    else if (v0) r = gopast(w, 1, (c) => !itV(c))
    else if (!v1) r = gopast(w, 2, itV)
    else if (n >= 3) r = 3
    if (r >= 0) rv = r
  }
  const p1 = afterVC(w, 0, itV)
  const r1 = p1 < 0 ? n : p1
  const p2 = afterVC(w, r1, itV)
  return { rv, r1, r2: p2 < 0 ? n : p2 }
}

const IT_PRONOUNS = [
  'ci', 'gli', 'la', 'le', 'li', 'lo', 'mi', 'ne', 'si', 'ti', 'vi',
  'sene', 'gliela', 'gliele', 'glieli', 'glielo', 'gliene',
  'mela', 'mele', 'meli', 'melo', 'mene', 'tela', 'tele', 'teli', 'telo', 'tene',
  'cela', 'cele', 'celi', 'celo', 'cene', 'vela', 'vele', 'veli', 'velo', 'vene',
]

/** Step 0: an attached pronoun after -ando/-endo is deleted, after -ar/-er/-ir it becomes -e; the verb ending must be in RV. */
function itAttached(w: string, m: Marks): string | null {
  const p = longestSuffix(w, IT_PRONOUNS)
  if (p === undefined) return null
  const s = w.slice(0, -p.length)
  const e = longestSuffix(s, ['ando', 'endo', 'ar', 'er', 'ir'])
  if (e === undefined || s.length - e.length < m.rv) return null
  return e === 'ando' || e === 'endo' ? s : s + 'e'
}

const r2Delete: Action = (s, m) => (s.length >= m.r2 ? s : null)
const r2Replace = (rep: string): Action => (s, m) => (s.length >= m.r2 ? s + rep : null)

/** Step 1: standard suffixes; the longest matching suffix wins, then its action runs (or fails). */
const IT_STANDARD: [readonly string[], Action][] = [
  [
    ['anza', 'anze', 'ico', 'ici', 'ica', 'ice', 'iche', 'ichi', 'ismo', 'ismi', 'abile', 'abili',
      'ibile', 'ibili', 'ista', 'iste', 'isti', 'istà', 'istè', 'istì', 'oso', 'osi', 'osa', 'ose',
      'mente', 'atrice', 'atrici', 'ante', 'anti'],
    r2Delete,
  ],
  [
    ['azione', 'azioni', 'atore', 'atori'],
    (s, m) => {
      if (s.length < m.r2) return null
      return s.endsWith('ic') && s.length - 2 >= m.r2 ? s.slice(0, -2) : s
    },
  ],
  [['logia', 'logie'], r2Replace('log')],
  [['uzione', 'uzioni', 'usione', 'usioni'], r2Replace('u')],
  [['enza', 'enze'], r2Replace('ente')],
  [['amento', 'amenti', 'imento', 'imenti'], (s, m) => (s.length >= m.rv ? s : null)],
  [
    ['amente'],
    (s, m) => {
      if (s.length < m.r1) return null
      const e = longestSuffix(s, ['iv', 'os', 'ic', 'abil'])
      if (e === undefined || s.length - e.length < m.r2) return s
      const t = s.slice(0, -e.length)
      return e === 'iv' && t.endsWith('at') && t.length - 2 >= m.r2 ? t.slice(0, -2) : t
    },
  ],
  [
    ['ità'],
    (s, m) => {
      if (s.length < m.r2) return null
      const e = longestSuffix(s, ['abil', 'ic', 'iv'])
      return e !== undefined && s.length - e.length >= m.r2 ? s.slice(0, -e.length) : s
    },
  ],
  [
    ['ivo', 'ivi', 'iva', 'ive'],
    (s, m) => {
      if (s.length < m.r2) return null
      let t = s
      if (t.endsWith('at') && t.length - 2 >= m.r2) {
        t = t.slice(0, -2)
        if (t.endsWith('ic') && t.length - 2 >= m.r2) t = t.slice(0, -2)
      }
      return t
    },
  ],
]

function itStandard(w: string, m: Marks): string | null {
  let best: [string, Action] | undefined
  for (const [list, act] of IT_STANDARD) {
    const s = longestSuffix(w, list)
    if (s !== undefined && (best === undefined || s.length > best[0].length)) best = [s, act]
  }
  return best === undefined ? null : best[1](w.slice(0, -best[0].length), m)
}

/** Step 2: verb suffixes, tried only when step 1 did not apply. */
const IT_VERBS = [
  'ammo', 'ando', 'ano', 'are', 'arono', 'asse', 'assero', 'assi', 'assimo', 'ata', 'ate', 'ati',
  'ato', 'ava', 'avamo', 'avano', 'avate', 'avi', 'avo', 'emmo', 'enda', 'ende', 'endi', 'endo',
  'erà', 'erai', 'eranno', 'ere', 'erebbe', 'erebbero', 'erei', 'eremmo', 'eremo', 'ereste',
  'eresti', 'erete', 'erò', 'erono', 'essero', 'ete', 'eva', 'evamo', 'evano', 'evate', 'evi',
  'evo', 'Yamo', 'iamo', 'immo', 'irà', 'irai', 'iranno', 'ire', 'irebbe', 'irebbero', 'irei',
  'iremmo', 'iremo', 'ireste', 'iresti', 'irete', 'irò', 'irono', 'isca', 'iscano', 'isce',
  'isci', 'isco', 'iscono', 'issero', 'ita', 'ite', 'iti', 'ito', 'iva', 'ivamo', 'ivano',
  'ivate', 'ivi', 'ivo', 'ono', 'uta', 'ute', 'uti', 'uto', 'ar', 'ir',
]

function itVerb(w: string, m: Marks): string | null {
  const e = longestSuffix(w, IT_VERBS, m.rv)
  return e === undefined ? null : w.slice(0, -e.length)
}

/** Steps 3a/3b: final vowel (a e i o and accented forms) inside RV, then final h after c/g. */
function itVowel(w: string, m: Marks): string {
  let t = w
  const last = t.slice(-1)
  if (last !== '' && 'aeioàèìò'.includes(last) && t.length - 1 >= m.rv) {
    t = t.slice(0, -1)
    if (t.endsWith('i') && t.length - 1 >= m.rv) t = t.slice(0, -1)
  }
  if (t.endsWith('h') && t.length >= 2 && 'cg'.includes(t[t.length - 2]) && t.length - 2 >= m.rv) {
    t = t.slice(0, -1)
  }
  return t
}

/** Italian stem of one lowercase word. Elisions (d', l', ...) are not handled: input has no apostrophes. */
export function italian(word: string): string {
  const w = itPrelude(word)
  const m = itMarks(w)
  let s = itAttached(w, m) ?? w
  s = itStandard(s, m) ?? itVerb(s, m) ?? s
  s = itVowel(s, m)
  return s.replace(/I/g, 'i').replace(/U/g, 'u')
}

/** Derivational variant: -zion <-> -tt (eruzione -> erutt, eruttato -> erutt). */
// shortcut: only the -zione ↔ -tto family (Latin -ptio/-ctio); other derivations (nascita/nato) need a lexicon or the model rewrite. Revisit if recall falls short.
function zionVariants(it: string): string[] {
  const out: string[] = []
  if (/[aeiouàèìòù]zion$/.test(it)) out.push(it.slice(0, -4) + 'tt')
  if (/[aeiouàèìòù]tt$/.test(it)) out.push(it.slice(0, -2) + 'zion')
  return out.filter((v) => v.length >= 4)
}

// ---- English (Porter2) ----

const EN_V = 'aeiouy'
const enV = (c: string) => EN_V.includes(c)

const EN_EXCEPTIONS = new Map<string, string>([
  ['skis', 'ski'], ['skies', 'sky'], ['idly', 'idl'], ['gently', 'gentl'], ['ugly', 'ugli'],
  ['early', 'earli'], ['only', 'onli'], ['singly', 'singl'],
  ['sky', 'sky'], ['news', 'news'], ['howe', 'howe'], ['atlas', 'atlas'], ['cosmos', 'cosmos'],
  ['bias', 'bias'], ['andes', 'andes'],
])

const EN_PREFIXES = ['gener', 'commun', 'arsen', 'past', 'univers', 'later', 'emerg', 'organ', 'inter']

/** Prelude: initial y, and y after a vowel, become Y (a consonant). */
function enPrelude(word: string): string {
  const c = word.split('')
  if (c[0] === 'y') c[0] = 'Y'
  for (let i = 1; i < c.length; i++) if (c[i] === 'y' && enV(c[i - 1])) c[i] = 'Y'
  return c.join('')
}

/** R1 and R2 of the English stemmer (mark_regions). */
function enMarks(w: string): { r1: number; r2: number } {
  const n = w.length
  const pre = EN_PREFIXES.find((p) => w.startsWith(p))
  const a = pre === undefined ? afterVC(w, 0, enV) : pre.length
  const r1 = a < 0 ? n : a
  const b = afterVC(w, r1, enV)
  return { r1, r2: b < 0 ? n : b }
}

/** Porter2 "short syllable" test on the current stem (shortv). */
function shortv(s: string): boolean {
  const n = s.length
  return (
    (n >= 3 && !enV(s[n - 1]) && !'wxY'.includes(s[n - 1]) && enV(s[n - 2]) && !enV(s[n - 3])) ||
    (n === 2 && enV(s[0]) && !enV(s[1])) ||
    s.endsWith('past')
  )
}

function enStep1a(w: string): string {
  const e = longestSuffix(w, ['sses', 'ied', 'ies', 's', 'us', 'ss'])
  if (e === undefined) return w
  const stem = w.slice(0, -e.length)
  switch (e) {
    case 'sses':
      return stem + 'ss'
    case 'ied':
    case 'ies':
      return stem + (stem.length >= 2 ? 'i' : 'ie')
    case 's':
      return /[aeiouy]/.test(stem.slice(0, -1)) ? stem : w
    default:
      return w
  }
}

function enStep1b(w: string, r1: number): string {
  const e = longestSuffix(w, ['eed', 'eedly', 'ed', 'edly', 'ingly', 'ing'])
  if (e === undefined) return w
  const stem = w.slice(0, -e.length)
  if (e.startsWith('eed')) {
    if (stem.length < r1) return w
    return ['proc', 'exc', 'succ'].includes(stem) ? w : stem + 'ee'
  }
  if (e === 'ing') {
    const x = longestSuffix(stem, ['y', 'inn', 'out', 'cann', 'herr', 'earr', 'even'])
    // dying, lying, tying, vying -> die, lie, tie, vie
    if (x === 'y' && stem.length === 2 && !enV(stem[0])) return stem.slice(0, -1) + 'ie'
    // inning, outing, ... are left alone
    if (x !== undefined && x !== 'y' && stem === x) return w
  }
  // ed, edly, ingly, and ing not handled above: delete when the stem has a vowel, then tidy up
  if (!/[aeiouy]/.test(stem)) return w
  if (/(at|bl|iz)$/.test(stem)) return stem + 'e'
  if (/(bb|dd|ff|gg|mm|nn|pp|rr|tt)$/.test(stem)) {
    const aeoAtLimit = stem.length === 3 && 'aeo'.includes(stem[0])
    return aeoAtLimit ? stem : stem.slice(0, -1)
  }
  return stem.length === r1 && shortv(stem) ? stem + 'e' : stem
}

function enStep1c(w: string): string {
  const n = w.length
  return n >= 3 && /[yY]$/.test(w) && !enV(w[n - 2]) ? w.slice(0, -1) + 'i' : w
}

const EN_STEP2 = new Map<string, string>([
  ['tional', 'tion'], ['enci', 'ence'], ['anci', 'ance'], ['abli', 'able'], ['entli', 'ent'],
  ['izer', 'ize'], ['ization', 'ize'], ['ational', 'ate'], ['ation', 'ate'], ['ator', 'ate'],
  ['alism', 'al'], ['aliti', 'al'], ['alli', 'al'], ['fulness', 'ful'], ['ousli', 'ous'],
  ['ousness', 'ous'], ['iveness', 'ive'], ['iviti', 'ive'], ['biliti', 'ble'], ['bli', 'ble'],
  ['ogist', 'og'], ['ogi', 'og'], ['fulli', 'ful'], ['lessli', 'less'], ['li', ''],
])

function enStep2(w: string, r1: number): string {
  const e = longestSuffix(w, [...EN_STEP2.keys()])
  if (e === undefined) return w
  const stem = w.slice(0, -e.length)
  if (stem.length < r1) return w
  if (e === 'ogi') return stem.endsWith('l') ? stem + 'og' : w
  if (e === 'li') return /[cdeghkmnrt]$/.test(stem) ? stem : w
  return stem + (EN_STEP2.get(e) ?? '')
}

function enStep3(w: string, r1: number, r2: number): string {
  const e = longestSuffix(w, ['tional', 'ational', 'alize', 'icate', 'iciti', 'ical', 'ful', 'ness', 'ative'])
  if (e === undefined) return w
  const stem = w.slice(0, -e.length)
  if (stem.length < r1) return w
  switch (e) {
    case 'tional':
      return stem + 'tion'
    case 'ational':
      return stem + 'ate'
    case 'alize':
      return stem + 'al'
    case 'icate':
    case 'iciti':
    case 'ical':
      return stem + 'ic'
    case 'ful':
    case 'ness':
      return stem
    default: // ative
      return stem.length >= r2 ? stem : w
  }
}

const EN_STEP4 = [
  'al', 'ance', 'ence', 'er', 'ic', 'able', 'ible', 'ant', 'ement', 'ment', 'ent', 'ism', 'ate',
  'iti', 'ous', 'ive', 'ize', 'ion',
]

function enStep4(w: string, r2: number): string {
  const e = longestSuffix(w, EN_STEP4)
  if (e === undefined) return w
  const stem = w.slice(0, -e.length)
  if (stem.length < r2) return w
  return e === 'ion' && !/[st]$/.test(stem) ? w : stem
}

function enStep5(w: string, r1: number, r2: number): string {
  if (w.endsWith('e')) {
    const stem = w.slice(0, -1)
    return stem.length >= r2 || (stem.length >= r1 && !shortv(stem)) ? stem : w
  }
  return w.endsWith('ll') && w.length - 1 >= r2 ? w.slice(0, -1) : w
}

/** English (Porter2) stem of one lowercase word. */
export function english(word: string): string {
  const exc = EN_EXCEPTIONS.get(word)
  if (exc !== undefined) return exc
  if (word.length < 3) return word
  const w0 = enPrelude(word)
  const { r1, r2 } = enMarks(w0)
  let w = enStep1a(w0)
  w = enStep1b(w, r1)
  w = enStep1c(w)
  w = enStep2(w, r1)
  w = enStep3(w, r1, r2)
  w = enStep4(w, r2)
  w = enStep5(w, r1, r2)
  return w.replace(/Y/g, 'y')
}

/** Search stems for one lowercase word (letters/digits only): Italian and English Snowball stems, plus derivational variants. Deduplicated, never shorter than 3 chars, never empty (falls back to the word itself). */
export function stems(word: string): string[] {
  if (/\d/.test(word)) return [word]
  const it = italian(word)
  const found = new Set([it, english(word), ...zionVariants(it)])
  const kept = [...found].filter((s) => s.length >= 3)
  return kept.length > 0 ? kept : [word]
}
