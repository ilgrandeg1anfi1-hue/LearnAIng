// The only messages a mini-app and the app exchange (ADR 019). A mini-app is model-written HTML/JS in an
// <iframe sandbox="allow-scripts"> with an opaque origin: it can only postMessage to its parent. Every message is checked
// here, in the renderer when it arrives and again in main before anything is stored: exact keys, exact types, bounded
// sizes. Anything else is dropped. No DOM here, so Vitest runs it.

/** Saved state of one mini-app, as JSON text: kept small, it goes to the database on every save. */
export const STATE_MAX = 16_000
/** Height a mini-app may ask for, in CSS pixels. */
export const HEIGHT_MIN = 120
export const HEIGHT_MAX = 1_200

/** Mini-app → app. `result`: one exercise inside the app was checked (right or wrong); `state`: what to restore next time. */
export type AppMessage =
  | { v: 1; type: 'ready' }
  | { v: 1; type: 'resize'; height: number }
  | { v: 1; type: 'result'; correct: boolean }
  | { v: 1; type: 'state'; state: string }

/** App → mini-app, once it is ready: its saved state (null the first time), the lesson's level and language. */
export type InitMessage = { v: 1; type: 'init'; state: string | null; level: 1 | 2 | 3; lang: 'it' | 'en' }

const KEYS: Record<AppMessage['type'], string[]> = {
  ready: ['type', 'v'],
  resize: ['height', 'type', 'v'],
  result: ['correct', 'type', 'v'],
  state: ['state', 'type', 'v']
}

/** A message from a mini-app, or null if it is not exactly one of the allowed shapes. */
export function toAppMessage(data: unknown): AppMessage | null {
  // Plain objects only: no arrays, no class instances or prototypes carrying extra behaviour.
  if (typeof data !== 'object' || data === null || Object.getPrototypeOf(data) !== Object.prototype) return null
  const m = data as Record<string, unknown>
  if (m.v !== 1 || typeof m.type !== 'string' || !Object.hasOwn(KEYS, m.type)) return null
  const type = m.type as AppMessage['type']
  if (Object.keys(m).sort().join() !== KEYS[type].join()) return null
  switch (type) {
    case 'ready':
      return { v: 1, type }
    case 'resize':
      return Number.isFinite(m.height) ? { v: 1, type, height: Math.round(Math.min(HEIGHT_MAX, Math.max(HEIGHT_MIN, m.height as number))) } : null
    case 'result':
      return typeof m.correct === 'boolean' ? { v: 1, type, correct: m.correct } : null
    case 'state':
      return typeof m.state === 'string' && m.state.length <= STATE_MAX && isJson(m.state) ? { v: 1, type, state: m.state } : null
  }
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

/** What is kept of one mini-app of a lesson: its last saved state and how many of its exercises were right or wrong. */
export type AppProgress = { step: number; state: string | null; right: number; wrong: number }
/** Counts stop here: enough for the adaptive level, and a looping app cannot grow them forever. */
export const RESULTS_MAX = 1_000
