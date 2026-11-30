import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, protocol, safeStorage, session, shell, type WebContents } from 'electron'
import { existsSync, mkdirSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { citedNumbers } from '../shared/citations'
// Chart.js for the mini-apps, bundled as text: served only to them, by the learnaing-app:// protocol (ADR 019).
import CHART_JS from '../../node_modules/chart.js/dist/chart.umd.min.js?raw'
import { nextLevel, outcomes } from '../shared/lesson'
import { toAppMessage } from '../shared/miniapp'
import { APP_CSP, appDocument, appRoute, BRIDGE, lesson, mistakes, toMarkdown } from './learn'
import { translate, type Key } from '../shared/i18n'
import { isOldSearxngDefault, presets, searchPresets } from '../shared/presets'
import { stripThinking } from '../shared/reply'
import { candidates as choose, pinsOf, type Phase } from '../shared/router'
import { unitStatuses, type UnitStatus } from '../shared/study'
import { DOC_EXTENSIONS, DocError, excerptsPrompt, type Excerpt, MAX_FILE_BYTES, toChunks } from './docs'
import createParseWorker from './parse-worker?nodeWorker'
import { connect, idleTimeout, ProviderError, type ChatMessage, type Connection, type ErrorCode, type Kind } from './providers'
import { exportData, importData, ImportError } from './backup'
import { askJson, FORMAT, languageRule, research, ResearchError, type Mode, type Page, type Report, type Source } from './research'
import { retrieve } from './retrieval'
import { SearchError, searchProvider, type SearchProvider } from './search'
import { bundledProvider, bundleLaunch, localEngine } from './searxng'
import { assessMessages, outlineMessages, studyContext, toAssessment, toOutline } from './study'
import { plan, sendModes, taskPrompt, type SendMode, type Task } from './task'
import { freshState, ultra } from './ultra'
import { isUltraLimits, priceOf, usd, type UltraLimits } from '../shared/ultra'
import { fetchPage, readable } from './web'
import { runParse } from './worker-run'
import {
  isApiKey,
  isDevToolsOrReloadKey,
  isExternalUrl,
  isId,
  isLinkLocal,
  isModelMeta,
  isProviderInput,
  isPublicAddress,
  isSearchInput,
  isSetting,
  isText,
  isTrustedSender,
  keyAllowed,
  needsConfirmation,
  type ModelMeta,
  portableLauncherDir,
  rendererFile,
  type ProviderInput,
  type SearchInput,
  type Prefs
} from './security'
import {
  addDocument,
  addMessage,
  addNote,
  addUnit,
  createChat,
  createUltraRun,
  getUltraRun,
  interruptUltraRuns,
  openUltraRun,
  saveUltraState,
  setUltraStatus,
  setUltraUsed,
  ultraView,
  type Message,
  type UltraRun,
  createCourse,
  deleteCourse,
  deleteNote,
  deleteUnit,
  lessonApp,
  saveAppProgress,
  getCourse,
  getUnit,
  listCourses,
  renameUnit,
  setUnitStatus,
  touchCourse,
  unitChat,
  unitOfChat,
  updateNote,
  createProvider,
  deleteChat,
  deleteDocument,
  deleteProvider,
  getChat,
  getProviderKey,
  getSearchEngine,
  getSearchKey,
  getSettings,
  listChats,
  listDocuments,
  listMessages,
  listModels,
  listProviders,
  openDb,
  renameChat,
  setChatModel,
  setExerciseAnswer,
  setModelCheck,
  setProviderKey,
  setSearchEngine,
  setSearchKey,
  setSetting,
  syncModels,
  updateModel,
  type Reply
} from './store'

const TITLE_MAX = 200
const MESSAGE_MAX = 100_000
// A course's goal can be a whole exam program pasted in; a note can be a saved deep report.
const GOAL_MAX = 20_000
const NOTE_MAX = 300_000
// Exercise blocks per answer and options per exercise: generous bounds for the shared parser (src/shared/blocks.ts).
const EXERCISES_MAX = 100
const CHOICES_MAX = 8
// Outline and assessment: one JSON answer each, retried once, across up to AUTO_ATTEMPTS models.
const COURSE_TIMEOUT_S = 600
// shortcut: one output cap for every chat model; models whose max output is lower reject it with a clear error. Make it model metadata if that happens.
const CHAT_MAX_TOKENS = 16_384
const LOCAL_PROBE_TIMEOUT = 2_000
// Not 'request': a 400 for this request (a history past the context window) says nothing about the model, and flagging
// it would block every chat until checked again. The model check (models:check) still flags a model that rejects a fixed prompt.
const MODEL_FAILURES: ErrorCode[] = ['notFound', 'server', 'badResponse']
const CHECK_TIMEOUT_S = 30
// A local server loads the model from disk on first use: measured 46 s for a 0.5B model with Ollama.
// shortcut: one value for every loopback endpoint (local gateways to cloud models included), raise it if big local models time out.
const LOCAL_CHECK_TIMEOUT_S = 120
// Overall limit for one answer, all attempts included. Same value for every endpoint, local ones too.
// shortcut: one value for chat streams too, raise it if long local generations are cut off.
const CHAT_TIMEOUT_S = 600
// Room for reasoning models to think before their first word; the check stops at that word anyway.
const CHECK_MAX_TOKENS = 1_024
/** Files per upload, and chunks shown to the model per question (about 1.5k tokens). */
const MAX_FILES = 20
const PARSE_TIMEOUT_MS = 120_000
const EXCERPTS = 6
// The keyword rewrite for document search is a short extra call: its own cap and limit, so a slow model cannot stall the answer.
const REWRITE_MAX_TOKENS = 100
const REWRITE_TIMEOUT_S = 15
// Research: many model calls and page downloads. Deep research with a local model can take long.
// shortcut: one limit for both modes and every model, raise it if deep research on slow local models gets cut off.
const RESEARCH_TIMEOUT_S = 1800
const RESEARCH_MAX_TOKENS: Partial<Record<Phase, number>> = { plan: 2_048, extract: 4_096 }
// Per model request of a research, without any output (first token included): past it, the next candidate is tried. A
// request still writing is never cut by it (a long report from a slow local model); the overall limits still hold.
const ASK_TIMEOUT_S = 180
const LOCAL_ASK_TIMEOUT_S = 300
// An interactive lesson: its plan, then up to three mini-apps written in parallel (learn.ts).
const LESSON_TIMEOUT_S = 900
// Steps of a lesson (learn.ts keeps at most 12): bound for the step numbers coming from the renderer.
const LESSON_STEPS_MAX = 12
/** Chat mode: how the model teaches. Research answers carry their own rules (research.ts). */
const TUTOR = [
  'You are the tutor of a study app: help the user understand and remember, not just get an answer. Reply in the language of the user.',
  'Match the length to the request: a quick question gets a short, direct answer. For a topic: start from the core idea in plain words, then add detail step by step, defining each technical term the first time.',
  'Organize longer answers with short Markdown headings or lists, and link the topic to related concepts, including ones met earlier in this conversation.',
  'Keep apart what is well established, what is debated or uncertain, and what is your own inference, and say which is which. Never invent sources, quotes or figures; if you are not sure, say so.',
  'Give a concrete example when it helps. Exercises: graded, with worked solutions (in the exercise format when one is given). Review material: key points, links between them, and a few self-test questions.',
  'For current facts you cannot know, suggest the Research mode.'
].join('\n')

// ELECTRON_RENDERER_URL is set by electron-vite in dev only; never trust it in a packaged build.
const devUrl = !app.isPackaged ? process.env.ELECTRON_RENDERER_URL : undefined
// The UI comes from our own scheme, not file:// (SEC-03): file pages get extra privileges, and that fuse is now off.
const RENDERER_ROOT = join(__dirname, '../renderer')
const rendererUrl = devUrl ?? 'learnaing://app/index.html'

// Both schemes behave like https for the page (secure context, origin of their own); neither bypasses CSP. Mini-apps
// (ADR 019) get an opaque origin anyway from their sandbox, so learnaing-app:// only serves their documents and scripts.
protocol.registerSchemesAsPrivileged([
  { scheme: 'learnaing', privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: 'learnaing-app', privileges: { standard: true, secure: true } }
])

// Portable exe: all data next to it (only when the portable launcher started us). Unpackaged runs (dev, E2E) may use a scratch dir.
const portableDir = portableLauncherDir(process.env.PORTABLE_EXECUTABLE_DIR, process.env.PORTABLE_EXECUTABLE_FILE, existsSync)
const dataDir = portableDir ? join(portableDir, 'LearnAIng-data') : !app.isPackaged ? process.env.LEARNAING_DATA_DIR : undefined
let dataDirError: unknown // e.g. portable exe in a read-only folder; reported once ready (dialog + locale)
if (dataDir) {
  try {
    mkdirSync(dataDir, { recursive: true })
    app.setPath('userData', dataDir)
  } catch (e) {
    dataDirError = e
  }
}

// The lock is keyed by userData, so it comes after setPath: instances with different data folders (E2E) run side by side.
// A data folder that failed is reported and the app exits without opening a database: it must not take (or lose to) the
// lock of the default folder, or it would quit silently while another LearnAIng runs.
const gotLock = dataDirError !== undefined || app.requestSingleInstanceLock()
if (!gotLock) app.quit()
app.on('second-instance', () => {
  const win = BrowserWindow.getAllWindows()[0]
  if (win?.isMinimized()) win.restore()
  win?.focus()
})

let db: DatabaseSync

/** Stored settings that are still valid, over defaults (UI language follows the OS until chosen). */
function settings(): Prefs {
  const stored = Object.entries(getSettings(db)).filter(([key, value]) => isSetting(key, value))
  return { theme: 'system', language: app.getLocale().startsWith('it') ? 'it' : 'en', ...Object.fromEntries(stored) }
}

const t = (key: Key, vars?: Record<string, string>) => translate(settings().language, key, vars)

/** Every IPC handler goes through here: sender must be our top-level page, args must validate. */
function handle(channel: string, valid: (args: unknown[]) => boolean, fn: (...args: unknown[]) => unknown): void {
  ipcMain.handle(channel, (event, ...args) => {
    const frame = event.senderFrame
    if (!frame || frame !== event.sender.mainFrame || !isTrustedSender(frame.url, rendererUrl)) {
      throw new Error(`IPC ${channel}: untrusted sender`)
    }
    if (!valid(args)) throw new Error(`IPC ${channel}: invalid arguments`)
    return fn(...args, event.sender) // the sender comes after the validated args, for handlers that stream back
  })
}

/** Provider failures → a translated message the user can act on (details already have the key masked). */
function explain(e: unknown): unknown {
  if (e instanceof ProviderError) return new Error(t(`provider.${e.code}`, { detail: e.detail }))
  if (e instanceof SearchError) {
    // The address older versions pre-filled, kept as the user saved it (migration 14): say why it fails and the way out.
    const engine = getSearchEngine(db)
    if (e.code === 'network' && engine && isOldSearxngDefault(engine)) return new Error(t('search.oldDefault', { url: engine.base_url, detail: e.detail }))
    return new Error(t(`search.${e.code}`, { detail: e.detail }))
  }
  if (e instanceof ResearchError) return new Error(t(`research.${e.code}`))
  return e
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** The only place a key is decrypted: it goes into one request's headers and nowhere else. */
async function connection(p: { id: number; kind: Kind; base_url: string }): Promise<Connection> {
  const encrypted = getProviderKey(db, p.id)
  let apiKey: string | undefined
  if (encrypted) {
    let decrypted
    try {
      decrypted = await safeStorage.decryptStringAsync(Buffer.from(encrypted))
    } catch {
      // DPAPI binds keys to the Windows user: a data folder moved to another user or PC can't read them.
      throw new Error(t('provider.keyUnreadable'))
    }
    apiKey = decrypted.result
    if (decrypted.shouldReEncrypt) setProviderKey(db, p.id, await safeStorage.encryptStringAsync(apiKey))
  }
  return { kind: p.kind, baseUrl: p.base_url, apiKey }
}

/** The key of the search engine, decrypted for one research run (same rules as `connection`). */
async function searchKey(): Promise<string | undefined> {
  const encrypted = getSearchKey(db)
  if (!encrypted) return undefined
  try {
    return (await safeStorage.decryptStringAsync(Buffer.from(encrypted))).result
  } catch {
    throw new Error(t('provider.keyUnreadable'))
  }
}

// SearXNG shipped with the app (searxng.ts, ADR 021): the engine when none is configured. Unpackaged runs use
// vendor/searxng (npm run searxng) or LEARNAING_SEARXNG_DIR; the E2E config points it nowhere.
const searxngRoot = app.isPackaged ? join(process.resourcesPath, 'searxng') : (process.env.LEARNAING_SEARXNG_DIR ?? join(app.getAppPath(), 'vendor', 'searxng'))
const bundled =
  searxngRoot && existsSync(join(searxngRoot, 'python', 'python.exe'))
    ? localEngine(() => {
        const tmp = join(app.getPath('userData'), 'searxng')
        mkdirSync(tmp, { recursive: true })
        return bundleLaunch(searxngRoot, tmp)
      })
    : null

/** The engine for one research run: the configured one, else the built-in SearXNG. */
async function webSearch(): Promise<SearchProvider> {
  const engine = getSearchEngine(db)
  if (engine) return searchProvider({ kind: engine.kind, baseUrl: engine.base_url, apiKey: await searchKey() })
  // A packaged app always ships the bundle: missing means a damaged install or a file removed by an antivirus.
  if (!bundled) throw new Error(t(app.isPackaged ? 'research.bundleMissing' : 'research.noEngine'))
  return bundledProvider(bundled)
}

/**
 * Before an endpoint is saved: cloud metadata addresses are refused; any host that is not loopback or an exact preset
 * needs the user's OK in a native dialog (the renderer cannot click it). Cancel rejects the IPC call.
 */
async function checkEndpoint(endpoint: string, presetUrls: string[], sender: WebContents): Promise<void> {
  if (isLinkLocal(endpoint)) throw new Error(t('endpoint.linkLocal'))
  if (!needsConfirmation(endpoint, presetUrls)) return
  const url = new URL(endpoint)
  const win = BrowserWindow.fromWebContents(sender)
  const options = {
    type: 'question' as const,
    buttons: [t('common.cancel'), t('endpoint.allow')],
    defaultId: 0,
    cancelId: 0,
    message: t('endpoint.confirm', { host: url.host }),
    detail: t('endpoint.detail', { url: url.href })
  }
  const { response } = await (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options))
  if (response !== 1) throw new Error(t('endpoint.denied'))
}

// Unpackaged E2E runs serve their fake pages from 127.0.0.1; a packaged app reads only public addresses.
const testLoopback = !app.isPackaged && process.env.LEARNAING_TEST_LOOPBACK === '1'
const pageAllowed = (ip: string) => isPublicAddress(ip) || (testLoopback && ip === '127.0.0.1')

/**
 * Model requests outside the chat answer (research, course outline, assessment): each goes to the pinned model, else to
 * the router's choice for its phase (the next candidate if one fails). `onDelta` receives a streamed answer as it arrives.
 * `reply()`: what the result is labelled with (ADR 013): every model that answered, the first choice that failed, a cut-off answer.
 */
/**
 * `o` (Conoscenza Ultra, ultra.ts): `onAttempt` before each model tried charges the attempt to the run's budgets and
 * returns the most output it may write (it throws when a budget is gone); `onDelta` counts every delta;
 * `onOutputTokens` gets the output the provider billed, when it reports it; `signal` cuts the call off (budget or
 * deadline) and is never answered by trying the next candidate.
 */
type AskOptions = { signal?: AbortSignal; onAttempt?: () => number; onDelta?: (delta: string) => void; onOutputTokens?: (tokens: number) => void; json?: boolean }

function asker(pinnedId: number | null, signal: AbortSignal, onDelta?: (delta: string) => void) {
  const used = new Set<string>()
  const reply: Reply = { model: null, fallback_from: null, truncated: false, task: null, evidence: null }
  const ask = async (phase: Phase, messages: ChatMessage[], stream = false, o: AskOptions = {}) => {
    const enabled = listModels(db).filter((m) => m.enabled) // fresh: a model that just failed is skipped by the router
    const candidates = choose(enabled, phase, pinnedId, pinsOf(settings()))
    if (!candidates.length) throw new Error(t(enabled.length ? 'chat.noWorkingModel' : 'chat.noModel'))
    let last: unknown
    for (const [i, model] of candidates.entries()) {
      const cap = o.onAttempt?.() ?? Infinity
      let empty = false
      let text = ''
      // One stuck request (a gateway that never answers) must not hold the whole research until its overall limit.
      const seconds = model.local ? LOCAL_ASK_TIMEOUT_S : ASK_TIMEOUT_S
      const attempt = idleTimeout(seconds * 1000)
      try {
        const p = connect(await connection({ id: model.provider_id, kind: model.kind, base_url: model.base_url }))
        const maxTokens = Math.min(cap, RESEARCH_MAX_TOKENS[phase] ?? CHAT_MAX_TOKENS)
        // Only the streamed answer is shown: a cut-off plan or extract reply just fails validation and is retried.
        const onTruncated = () => (reply.truncated ||= stream)
        // JSON mode for structured replies, unless the caller wants text (a mini-app's HTML, learn.ts).
        const options = {
          model: model.name,
          json: model.json && !stream && o.json !== false,
          maxTokens,
          signal: AbortSignal.any([signal, attempt.signal, ...(o.signal ? [o.signal] : [])]),
          onTruncated,
          onOutputTokens: o.onOutputTokens
        }
        for await (const delta of p.stream(messages, options)) {
          attempt.touch()
          text += delta
          o.onDelta?.(delta)
          // A streamed answer is shown as it arrives: the renderer swaps the progress line for it.
          if (stream) onDelta?.(delta)
        }
        if (text) {
          used.add(model.name)
          if (i > 0) reply.fallback_from ??= candidates[0].name
          return text
        }
        empty = true
        throw new Error(t('provider.empty'))
      } catch (e) {
        if (signal.aborted || o.signal?.aborted) throw e
        last = attempt.signal.aborted ? new Error(t('models.checkTimeout', { seconds: String(seconds) })) : explain(e)
        // Only failures of the model itself flag it, as in chat.
        if (empty || (e instanceof ProviderError && MODEL_FAILURES.includes(e.code))) setModelCheck(db, model.id, messageOf(last))
        // Not retried once part of the answer was shown, as in chat: the next model's text would be appended to it.
        if (stream && text) throw last
      } finally {
        attempt.clear()
      }
    }
    throw last
  }
  return { ask, reply: (): Reply => ({ ...reply, model: [...used].join(', ') || null }) }
}

/** Downloads a page and extracts its main text (web.ts). */
async function readPage(url: string, signal: AbortSignal): Promise<Page> {
  const page = await fetchPage(url, { signal, allowed: pageAllowed })
  // Stop ends the reader's worker at once (web.ts), rather than waiting up to READABLE_TIMEOUT_MS.
  return { url: page.url, ...(await readable(page, signal)) }
}

/**
 * A research report saved with its question. `notes`: said right under the answer, not folded away (ADR 014);
 * `folded`: the check of its sources, folded until opened. Only numbers of sources it was given become citations.
 */
function saveReport(chatId: number, question: string, answer: string, sources: Source[], notes: string[], folded: string[], reply: Reply): [Message, Message] {
  const warnings = notes.map((n) => `\n\n> ⚠ ${n}`).join('')
  const inside = folded.filter(Boolean).join('\n\n')
  // marked keeps Markdown between the HTML lines.
  const details = inside ? `\n\n<details>\n<summary>${t('research.analysis')}</summary>\n\n${inside}\n\n</details>` : ''
  const report = `${answer}${warnings}${details}`
  const citations = citedNumbers(report)
    .filter((n) => n >= 1 && n <= sources.length)
    .map((n) => ({ n, document: sources[n - 1].title, page: null, text: sources[n - 1].text }))
  return [addMessage(db, chatId, 'user', question), addMessage(db, chatId, 'assistant', report, citations, sources, reply)]
}

/** One research run for a chat message (src/main/research.ts). Progress goes to the renderer as `research:progress`. */
async function runResearch(chatId: number, question: string, mode: Mode, pinnedId: number | null, signal: AbortSignal, wc: WebContents, guide: string) {
  const history = listMessages(db, chatId).map(({ role, content }) => ({ role, content }))
  const search = await webSearch()
  // A streamed answer is shown as it arrives: the renderer swaps the progress line for it.
  const { ask, reply } = asker(pinnedId, signal, (delta) => !wc.isDestroyed() && wc.send('messages:delta', chatId, delta))
  const result = await research(question, mode, {
    ask,
    search: (query, count) => search.search(query, count, signal),
    read: (url) => readPage(url, signal),
    progress: (p) => {
      if (!wc.isDestroyed()) wc.send('research:progress', chatId, p)
    },
    signal
  }, history, guide)
  return { ...result, reply: reply() }
}

function provider(id: number) {
  const p = listProviders(db).find((p) => p.id === id)
  if (!p) throw new Error(`Unknown provider ${id}`)
  return p
}

/** Generation in progress per chat, so the renderer can stop it. */
const running = new Map<number, AbortController>()

/** Before a Conoscenza Ultra run starts: the chat exists, is free, and research can run. */
function ultraReady(chatId: number) {
  const chat = getChat(db, chatId)
  if (!chat) throw new Error(`Unknown chat ${chatId}`)
  if (running.has(chatId)) throw new Error(t('chat.busy'))
  if (!getSearchEngine(db) && !bundled) throw new Error(t('research.noEngine'))
  return chat
}

/**
 * Runs or resumes a Conoscenza Ultra research (ultra.ts, ADR 018); progress goes to the renderer as `ultra:progress`.
 * Resolves to the question and its report, or null when stopped. Stopped, quit or crashed, and failed on a model or
 * network error, the run stays `interrupted`: resumable from its last iteration, with its budgets. A run that found
 * nothing usable, or whose budget did not allow even one report, is `failed`.
 */
async function runUltra(run: UltraRun, wc: WebContents): Promise<[Message, Message] | null> {
  const id = run.chat_id
  const chat = ultraReady(id)
  const controller = new AbortController()
  running.set(id, controller)
  try {
    setUltraStatus(db, run.id, 'running') // inside: if it throws, `finally` still frees the chat
    const history = listMessages(db, id).map(({ role, content }) => ({ role, content }))
    const search = await webSearch()
    const { ask, reply } = asker(chat.model_id, controller.signal)
    // No checkpoint yet (stopped in iteration 1): the iteration starts over, but what it spent still counts.
    const saved = { ...(run.state ?? freshState(run.question)), used: run.used }
    const result = await ultra(
      run.question,
      run.limits,
      {
        ask: (c) => ask(c.phase, c.messages, c.stream, c),
        search: (query, count, signal) => search.search(query, count, signal),
        read: readPage,
        spent: (used) => setUltraUsed(db, run.id, used),
        checkpoint: (state) => saveUltraState(db, run.id, state),
        progress: (p) => !wc.isDestroyed() && wc.send('ultra:progress', id, p),
        signal: controller.signal,
        price: priceOf(listModels(db), chat.model_id, pinsOf(settings()))
      },
      history,
      saved
    )
    setUltraUsed(db, run.id, result.used)
    setUltraStatus(db, run.id, 'done')
    if (!getChat(db, id)) return null
    const { answer, analysis, sources, unchecked, evidence, stop, state, used, truncated } = result
    const lang = settings().language
    const limits = run.limits
    const notes = [
      unchecked.length && t('research.unchecked', { numbers: unchecked.join(', ') }),
      stop !== 'complete' && t('ultra.stopped', { reason: t(`ultra.stop.${stop}`) })
    ].filter((n): n is string => Boolean(n))
    const summary = [
      `**${t('mode.ultra')}**`,
      '',
      `- ${t('ultra.iterations', { used: String(state.iteration), limit: String(limits.iterations) })}`,
      `- ${t('ultra.sources', { used: String(sources.length), limit: String(limits.sources) })}`,
      `- ${t('ultra.tokens', { used: used.tokens.toLocaleString(lang), limit: limits.tokens.toLocaleString(lang) })}`,
      `- ${t('ultra.cost', { used: usd(used.micros, lang), limit: usd(limits.cost * 1e6, lang) })}`,
      `- ${t('ultra.time', { used: String(Math.ceil(used.ms / 60_000)), limit: String(limits.minutes) })}`,
      `- ${t('ultra.stop', { reason: t(`ultra.stop.${stop}`) })}`
    ].join('\n')
    const open = stop !== 'complete' && state.gaps.length ? `**${t('ultra.gaps')}**\n\n${state.gaps.map((g) => `- ${g}`).join('\n')}` : ''
    return saveReport(id, run.question, answer, sources, notes, [analysis ?? '', summary, open], { ...reply(), truncated: truncated || reply().truncated, evidence })
  } catch (e) {
    if (controller.signal.aborted) {
      // Stop, quit, chat deleted: no new operation starts (ultra.ts); the run can be resumed or discarded.
      if (getUltraRun(db, run.id)) setUltraStatus(db, run.id, 'interrupted')
      return null
    }
    const error = explain(e)
    setUltraStatus(db, run.id, e instanceof ResearchError ? 'failed' : 'interrupted', messageOf(error))
    throw error
  } finally {
    running.delete(id)
  }
}

/**
 * An interactive lesson for a chat message (learn.ts, ADR 019); progress goes to the renderer as `research:progress`.
 * Adaptive: the level follows how the student did in the chat's last lesson (quiz answers and the mini-apps' own
 * checks), and its mistakes are revisited first. Resolves to the question and the lesson, or null if stopped.
 */
async function runLesson(chatId: number, question: string, pinnedId: number | null, saved: Message[], task: Task, context: string, wc: WebContents) {
  const controller = new AbortController()
  const timeout = AbortSignal.timeout(LESSON_TIMEOUT_S * 1000)
  running.set(chatId, controller)
  try {
    const signal = AbortSignal.any([controller.signal, timeout])
    const { ask, reply } = asker(pinnedId, signal)
    const last = saved.findLast((m) => m.lesson)
    const level = last?.lesson ? nextLevel(last.lesson.level, outcomes(last.lesson, last.answers, last.progress)) : task.simple ? 1 : 2
    const missed = last?.lesson ? mistakes(last.lesson, last.answers, last.progress) : []
    const history = saved.map(({ role, content }) => ({ role, content }))
    const result = await lesson(question, history, level, missed, {
      ask: (phase, messages, json) => ask(phase, messages, false, { json }),
      progress: (p) => !wc.isDestroyed() && wc.send('research:progress', chatId, p),
      signal,
      context
    })
    if (!result) throw new Error(t('lesson.bad'))
    if (!getChat(db, chatId)) return null // chat deleted meanwhile
    const content = toMarkdown(result, { goal: t('lesson.goal'), interactive: t('lesson.interactive'), quiz: t('lesson.kind.quiz') })
    return [addMessage(db, chatId, 'user', question), addMessage(db, chatId, 'assistant', content, [], [], { ...reply(), task, lesson: result })] as [Message, Message]
  } catch (e) {
    if (controller.signal.aborted) return null // stopped: a half-built lesson is not kept
    if (timeout.aborted) throw new Error(t('models.checkTimeout', { seconds: String(LESSON_TIMEOUT_S) }), { cause: e })
    throw explain(e)
  } finally {
    running.delete(chatId)
  }
}

async function confirmOpenExternal(url: string): Promise<void> {
  if (!isExternalUrl(url)) return
  // Show and open the same normalised form: punycode for IDN, control characters gone.
  const { hostname, href } = new URL(url)
  const { response } = await dialog.showMessageBox({
    type: 'question',
    buttons: [t('common.cancel'), t('link.open')],
    defaultId: 0,
    cancelId: 0,
    message: `${t('link.confirm')}\n${hostname}`,
    detail: href
  })
  if (response === 1) await shell.openExternal(href)
}

// Applies to every webContents, including any created later.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (e) => e.preventDefault())
  // will-frame-navigate also covers subframes. The only frames allowed: a lesson's mini-app (ADR 019), in a frame of our
  // own page. A mini-app cannot go anywhere else (web pages, data: or file: URLs), nor open frames of its own.
  // Nor can it turn its frame into another lesson's mini-app (that lesson's saved state would show up in it, audit B-11):
  // a frame already showing one may only reload it, unless our own page moves it.
  contents.on('will-frame-navigate', (e) => {
    const route = appRoute(e.url)
    const shown = e.frame ? appRoute(e.frame.url) : null
    const moved =
      shown !== null && 'message' in shown && route !== null && 'message' in route && (shown.message !== route.message || shown.step !== route.step)
    if (e.isMainFrame || !route || !('message' in route) || e.frame?.parent !== contents.mainFrame || (moved && e.initiator !== contents.mainFrame))
      e.preventDefault()
  })
  contents.on('will-attach-webview', (e) => e.preventDefault())
  contents.setWindowOpenHandler(({ url }) => {
    confirmOpenExternal(url).catch((e) => console.error(e))
    return { action: 'deny' }
  })
  // The default menu (removed in whenReady) had these; a packaged build must not offer them.
  if (app.isPackaged) {
    contents.on('devtools-opened', () => contents.closeDevTools())
    contents.on('before-input-event', (e, input) => {
      if (isDevToolsOrReloadKey(input.key, input.control, input.shift)) e.preventDefault()
    })
  }
})

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    // Outer size (frame included): below about 400x360 of content the layout cannot fit (e2e/layout.spec.ts).
    minWidth: 420,
    minHeight: 430,
    // Matches the renderer's --bg: no white flash before the first paint in dark mode.
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1c1e' : '#ffffff',
    // Packaged builds take the icon embedded in the exe; unpacked runs would show Electron's default one.
    icon: app.isPackaged ? undefined : join(__dirname, '../../build/icon.png'),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true
    }
  })
  // WebRTC opens UDP connections that no CSP or request filter sees: off, so a mini-app has no way out (ADR 019).
  win.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
  win.loadURL(rendererUrl).catch((e) => console.error(e))
}

// Quitting ends every reply in progress: nobody will read it and the provider would keep billing.
app.on('before-quit', () => {
  for (const controller of running.values()) controller.abort()
})
app.on('will-quit', () => bundled?.stop())

app.whenReady().then(() => {
  if (!gotLock) return // second instance: quitting, must not open the database
  // No File/Edit/View/Window menu bar: only the dev server keeps the default menu (for DevTools). E2E runs see the shipped UI.
  if (!devUrl) Menu.setApplicationMenu(null)
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  // HID, USB and serial devices: none, even one granted before (the permission handlers above do not cover them).
  session.defaultSession.setDevicePermissionHandler(() => false)
  // The app downloads nothing: a `download` link in model output must not save files behind the link confirmation.
  session.defaultSession.on('will-download', (e) => e.preventDefault())
  // No page of ours talks to the network: providers, search and pages are fetched by main (Node), never by Chromium.
  // Every web request from a page or frame is cancelled, so a mini-app (or a page CSP failed to stop) reaches nothing;
  // only the dev server is allowed, in dev.
  const devHost = devUrl ? new URL(devUrl).host : null
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, callback) =>
    callback({ cancel: !devHost || new URL(details.url).host !== devHost })
  )
  // WebRTC (TURN over TCP) gets past both CSP and the request filter. The window allows it only proxied connections
  // (createWindow), and the only proxy is one that does not exist: no way out (ADR 019, checked by e2e/lessons.spec.ts).
  // No window before it applies: if it fails, the app quits (the catch below) rather than run without it.
  const proxied = session.defaultSession.setProxy({ mode: 'fixed_servers', proxyRules: 'http://127.0.0.1:9', proxyBypassRules: devHost ?? '<-loopback>' })
  // The UI's files, read only from the renderer build folder.
  protocol.handle('learnaing', (request) => {
    const file = request.method === 'GET' ? rendererFile(RENDERER_ROOT, request.url) : null
    return file ? net.fetch(pathToFileURL(file).href) : new Response(null, { status: 404 })
  })
  // Mini-apps (ADR 019): a lesson step's HTML in our document (CSP first), Chart.js and the bridge. Nothing else.
  protocol.handle('learnaing-app', (request) => {
    const route = request.method === 'GET' ? appRoute(request.url) : null
    const headers = { 'content-security-policy': APP_CSP, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' }
    if (route && 'lib' in route) {
      return new Response(route.lib === 'chart.js' ? CHART_JS : BRIDGE, { headers: { ...headers, 'content-type': 'text/javascript; charset=utf-8' } })
    }
    const html = route && lessonApp(db, route.message, route.step)
    if (html === undefined || html === null) return new Response(null, { status: 404 })
    return new Response(appDocument(html, settings().language), { headers: { ...headers, 'content-type': 'text/html; charset=utf-8' } })
  })

  const file = join(dataDir ?? app.getPath('userData'), 'learnaing.db')
  try {
    if (dataDirError) throw dataDirError
    db = openDb(file)
    // Nothing runs before the window opens: a run still "running" was stopped by a crash or a forced quit.
    interruptUltraRuns(db)
  } catch (e) {
    // Never fall back to a fresh database elsewhere: the user's data must stay where they expect it.
    const lang = app.getLocale().startsWith('it') ? 'it' : 'en'
    const message = translate(lang, 'db.openError', { path: file, message: String(e) })
    console.error(message)
    dialog.showErrorBox('LearnAIng', message)
    app.exit(1)
    return
  }
  // Started now so the first search does not wait for it (2-5 s); a failure shows up, explained, at that search.
  if (!getSearchEngine(db)) bundled?.url().catch((e) => console.error(e))
  nativeTheme.themeSource = settings().theme
  // The window's own background shows while resizing and between paints: it follows the theme, not just the startup one.
  // 'updated' fires both when the user picks a theme and when Windows switches (theme "System").
  nativeTheme.on('updated', () => {
    for (const win of BrowserWindow.getAllWindows()) win.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#1c1c1e' : '#ffffff')
  })

  handle('app:version', (a) => a.length === 0, () => app.getVersion())
  handle('chats:list', (a) => a.length === 0, () => listChats(db))
  handle('chats:create', (a) => a.length === 1 && isText(a[0], TITLE_MAX), (title) => createChat(db, title as string))
  handle(
    'chats:rename',
    (a) => a.length === 2 && isId(a[0]) && isText(a[1], TITLE_MAX),
    (id, title) => renameChat(db, id as number, title as string)
  )
  handle('chats:delete', (a) => a.length === 1 && isId(a[0]), (id) => {
    // A reply still streaming would keep spending tokens for a chat that no longer exists.
    running.get(id as number)?.abort()
    deleteChat(db, id as number)
  })
  handle('messages:list', (a) => a.length === 1 && isId(a[0]), (chatId) => listMessages(db, chatId as number))
  handle(
    'chats:setModel',
    (a) => a.length === 2 && isId(a[0]) && (a[1] === null || isId(a[1])),
    (chatId, modelId) => setChatModel(db, chatId as number, modelId as number | null)
  )
  // Deltas stream to the renderer as `messages:delta` events; the reply resolves once the answer is saved.
  // Both messages are saved only at the end: a failed request leaves nothing behind to resend.
  // Stopped early → the partial answer is kept; stopped before any text → null, nothing saved.
  // Every answer or failure updates the model's check, so "Automatic" learns which models work.
  handle(
    'messages:send',
    (a) => a.length === 3 && isId(a[0]) && isText(a[1], MESSAGE_MAX) && sendModes.includes(a[2] as SendMode),
    async (chatId, content, mode, sender) => {
      const id = chatId as number
      const chat = getChat(db, id)
      if (!chat) throw new Error(`Unknown chat ${id}`)
      if (running.has(id)) throw new Error(t('chat.busy'))
      // A topic's chat: the first question starts the topic, and every reply knows the course (ADR 015).
      const unit = unitOfChat(db, id)
      if (unit) {
        if (unit.status === 'new') setUnitStatus(db, unit.id, 'studying')
        touchCourse(db, unit.course_id)
      }
      const course = unit && getCourse(db, unit.course_id)
      const context = unit && course ? studyContext(course.course, course.units, getUnit(db, unit.id) ?? unit) : ''
      const saved = listMessages(db, id)
      const hasDocuments = listDocuments(db, id).length > 0
      // What the request needs (ADR 016), decided in code before any model call: web search or not and how deep, the
      // tools and the shape of the answer. A follow-up builds on the task of the last answer.
      let task = plan(content as string, {
        mode: mode as SendMode,
        previous: saved.filter((m) => m.role === 'assistant').at(-1)?.task,
        followUp: saved.length > 0,
        documents: hasDocuments,
        engine: getSearchEngine(db) !== null || bundled !== null
      })
      // An interactive lesson instead of a chat answer (ADR 019): never with the web (task.ts).
      if (task.lesson) {
        try {
          return await runLesson(id, content as string, chat.model_id, saved, task, context, sender as WebContents)
        } catch (e) {
          // Automatica chose the lesson by itself: a plan the model could not write still gets an answer, flagged.
          if (!task.auto || !(e instanceof Error && e.message === t('lesson.bad'))) throw e
          task = { ...task, lesson: false, fallback: 'lessonFailed' }
        }
      }
      let result: (Report & { sources: Source[]; reply: Reply }) | undefined
      if (task.web !== 'none') {
        const controller = new AbortController()
        const timeout = AbortSignal.timeout(RESEARCH_TIMEOUT_S * 1000)
        running.set(id, controller)
        try {
          const signal = AbortSignal.any([controller.signal, timeout])
          result = await runResearch(id, content as string, task.web, chat.model_id, signal, sender as WebContents, taskPrompt(task))
        } catch (e) {
          if (controller.signal.aborted) return null // stopped: a half-done report is not kept
          if (timeout.aborted) throw new Error(t('models.checkTimeout', { seconds: String(RESEARCH_TIMEOUT_S) }), { cause: e })
          // Automatico: a search that found nothing usable (engine down, no results, no readable page) still gets an
          // answer, from the model alone, flagged under it. Model failures are not retried this way.
          if (!task.auto || !(e instanceof SearchError || (e instanceof ResearchError && e.code !== 'badReport'))) throw explain(e)
          task = { ...task, web: 'none', fallback: 'searchFailed' }
        } finally {
          running.delete(id)
        }
      }
      if (result) {
        if (!getChat(db, id)) return null // chat deleted meanwhile
        const { answer, analysis, sources, reply, unchecked, angles, evidence } = result
        // Numbers the code could not find in the cited sources.
        const notes = unchecked.length ? [t('research.unchecked', { numbers: unchecked.join(', ') })] : []
        const explored = angles.length ? `**${t('research.angles')}**\n\n${angles.map((a) => `- ${a}`).join('\n')}` : ''
        return saveReport(id, content as string, answer, sources, notes, [analysis ?? '', explored], { ...reply, task, evidence })
      }
      const enabled = listModels(db).filter((m) => m.enabled)
      // Chats with documents stay on local models while one is usable (the rewrite below uses the same first candidate).
      const candidates = choose(enabled, 'chat', chat.model_id, pinsOf(settings()), hasDocuments)
      if (!candidates.length) throw new Error(t(enabled.length ? 'chat.noWorkingModel' : 'chat.noModel'))

      // Stop (Interrompi, chat deleted) and the overall timeout both end the stream through one signal, retrieval included.
      const controller = new AbortController()
      const timeout = AbortSignal.timeout(CHAT_TIMEOUT_S * 1000)
      const signal = AbortSignal.any([controller.signal, timeout])
      const wc = sender as WebContents
      running.set(id, controller)
      let reply = ''
      let excerpts: Excerpt[] = []
      const meta: Reply = { model: null, fallback_from: null, truncated: false, task, evidence: null }
      try {
        const rewrite = async (messages: ChatMessage[]) => {
          const [model] = candidates
          const p = connect(await connection({ id: model.provider_id, kind: model.kind, base_url: model.base_url }))
          const rewriteSignal = AbortSignal.any([signal, AbortSignal.timeout(REWRITE_TIMEOUT_S * 1000)])
          let keywords = ''
          for await (const delta of p.stream(messages, { model: model.name, maxTokens: REWRITE_MAX_TOKENS, signal: rewriteSignal })) keywords += delta
          return keywords
        }
        // The chat's documents: the best chunks for this question go first as numbered, fenced excerpts.
        const hits = await retrieve(db, id, content as string, saved, rewrite, EXCERPTS)
        excerpts = hits.map(({ document, page, text }) => ({ document, page, text }))
        // One system message: the excerpts (if any) first, so the documents rule stays on top, then the tutor's way of teaching.
        const history = [
          { role: 'system' as const, content: [excerpts.length ? excerptsPrompt(excerpts) : '', TUTOR, context, FORMAT, taskPrompt(task), languageRule(content as string)].filter(Boolean).join('\n\n') },
          ...saved.map(({ role, content }) => ({ role, content })),
          { role: 'user' as const, content: content as string }
        ]
        for (const [i, model] of candidates.entries()) {
          let empty = false
          try {
            const p = connect(await connection({ id: model.provider_id, kind: model.kind, base_url: model.base_url }))
            const onTruncated = () => (meta.truncated = true)
            for await (const delta of p.stream(history, { model: model.name, maxTokens: CHAT_MAX_TOKENS, signal, onTruncated })) {
              reply += delta
              // Window gone: nobody can read the rest, so stop paying for it.
              if (wc.isDestroyed()) controller.abort()
              else wc.send('messages:delta', id, delta)
            }
            if (!reply && !signal.aborted) {
              empty = true
              throw new Error(t('provider.empty'))
            }
            if (reply) {
              setModelCheck(db, model.id, null)
              meta.model = model.name
              // Not when stopped before any text: a stop is not a failure. Pinned models never fall back (one candidate).
              if (i > 0) meta.fallback_from = candidates[0].name
            }
            break
          } catch (e) {
            if (signal.aborted) {
              // Timeout with no text is an error; with text, the partial answer is kept like on Interrompi.
              if (timeout.aborted && !controller.signal.aborted && !reply) {
                throw new Error(t('models.checkTimeout', { seconds: String(CHAT_TIMEOUT_S) }), { cause: e })
              }
              break
            }
            const error = explain(e)
            // Only failures of the model itself flag it; key, network and rate limits are the provider's state.
            if (empty || (e instanceof ProviderError && MODEL_FAILURES.includes(e.code))) setModelCheck(db, model.id, messageOf(error))
            // Not retried mid-answer: the user already saw part of this model's reply.
            if (reply || i === candidates.length - 1) throw error
          }
        }
      } finally {
        running.delete(id)
      }
      // Reasoning streamed inside the answer is neither kept nor sent back with the history.
      reply = stripThinking(reply)
      // Chat deleted while answering: nothing left to save it into.
      if (!reply || !getChat(db, id)) return null
      // Model output is checked: only numbers of excerpts it was actually given become citations.
      const citations = citedNumbers(reply)
        .filter((n) => n >= 1 && n <= excerpts.length)
        .map((n) => ({ n, ...excerpts[n - 1] }))
      return [addMessage(db, id, 'user', content as string), addMessage(db, id, 'assistant', reply, citations, [], meta)]
    }
  )
  // The student's answer to an exercise of an answer (ADR 016): kept, so a reopened chat shows it.
  handle(
    'messages:answer',
    (a) =>
      a.length === 3 &&
      isId(a[0]) &&
      Number.isInteger(a[1]) &&
      (a[1] as number) >= 0 &&
      (a[1] as number) < EXERCISES_MAX &&
      Number.isInteger(a[2]) &&
      (a[2] as number) >= -1 &&
      (a[2] as number) < CHOICES_MAX,
    (messageId, block, choice) => {
      if (!setExerciseAnswer(db, messageId as number, block as number, choice as number)) throw new Error(`Unknown answer ${messageId}`)
    }
  )
  handle('messages:cancel', (a) => a.length === 1 && isId(a[0]), (chatId) => running.get(chatId as number)?.abort())
  // What a lesson's mini-app reported (ADR 019): checked here again with the same fixed schema the renderer used.
  // Only its saved state and right/wrong checks are kept, and only for a mini-app step of a saved lesson.
  handle(
    'lessons:app',
    (a) => {
      const report = a.length === 3 && isId(a[0]) && Number.isInteger(a[1]) && (a[1] as number) >= 0 && (a[1] as number) < LESSON_STEPS_MAX ? toAppMessage(a[2]) : null
      return report?.type === 'state' || report?.type === 'result'
    },
    (messageId, step, data) => {
      const report = toAppMessage(data)!
      const saved = saveAppProgress(db, messageId as number, step as number, report.type === 'state' ? { state: report.state } : { correct: report.type === 'result' && report.correct })
      if (!saved) throw new Error(`Unknown mini-app ${messageId}/${step}`)
    }
  )

  // Conoscenza Ultra (ADR 018). Stop is messages:cancel, like every other answer.
  handle('ultra:get', (a) => a.length === 1 && isId(a[0]), (chatId) => {
    const run = openUltraRun(db, chatId as number)
    return run ? ultraView(run) : null
  })
  handle(
    'ultra:start',
    (a) => a.length === 3 && isId(a[0]) && isText(a[1], MESSAGE_MAX) && isUltraLimits(a[2]),
    (chatId, question, limits, sender) => {
      ultraReady(chatId as number) // checked before a run row exists
      return runUltra(createUltraRun(db, chatId as number, question as string, limits as UltraLimits), sender as WebContents)
    }
  )
  handle('ultra:resume', (a) => a.length === 1 && isId(a[0]), (runId, sender) => {
    const run = getUltraRun(db, runId as number)
    if (!run || run.status !== 'interrupted') throw new Error(`No interrupted run ${runId}`)
    return runUltra(run, sender as WebContents)
  })
  handle('ultra:discard', (a) => a.length === 1 && isId(a[0]), (runId) => {
    const run = getUltraRun(db, runId as number)
    if (run?.status === 'interrupted') setUltraStatus(db, run.id, 'cancelled')
  })

  // Study courses (ADR 015). The outline and the assessment are validated JSON from the model; the rest is plain data.
  handle('courses:list', (a) => a.length === 0, () => listCourses(db))
  handle('courses:get', (a) => a.length === 1 && isId(a[0]), (id) => getCourse(db, id as number) ?? null)
  handle(
    'courses:create',
    (a) => a.length === 2 && isText(a[0], TITLE_MAX) && typeof a[1] === 'string' && a[1].length <= GOAL_MAX,
    async (title, goal) => {
      const { ask } = asker(null, AbortSignal.timeout(COURSE_TIMEOUT_S * 1000))
      const outline = await askJson({ ask }, 'synthesize', outlineMessages(title as string, goal as string, settings().language), toOutline).catch((e: unknown) => {
        throw explain(e)
      })
      if (!outline) throw new Error(t('course.badOutline'))
      return getCourse(db, createCourse(db, (title as string).trim(), (goal as string).trim(), outline))
    }
  )
  handle('courses:delete', (a) => a.length === 1 && isId(a[0]), (id) => {
    // As for a chat: replies still streaming in the course's chats would keep spending tokens.
    for (const unit of getCourse(db, id as number)?.units ?? []) if (unit.chat_id !== null) running.get(unit.chat_id)?.abort()
    deleteCourse(db, id as number)
  })
  handle(
    'units:add',
    (a) => a.length === 3 && isId(a[0]) && (a[1] === null || isId(a[1])) && isText(a[2], TITLE_MAX),
    (courseId, parentId, title) => {
      const unit = addUnit(db, courseId as number, parentId as number | null, (title as string).trim())
      if (!unit) throw new Error(`Unknown course or chapter ${courseId}/${parentId}`)
      return unit
    }
  )
  handle('units:rename', (a) => a.length === 2 && isId(a[0]) && isText(a[1], TITLE_MAX), (id, title) => renameUnit(db, id as number, (title as string).trim()))
  handle('units:delete', (a) => a.length === 1 && isId(a[0]), (id) => {
    const course = getCourse(db, getUnit(db, id as number)?.course_id ?? 0)
    for (const unit of course?.units ?? []) {
      if ((unit.id === id || unit.parent_id === id) && unit.chat_id !== null) running.get(unit.chat_id)?.abort()
    }
    deleteUnit(db, id as number)
  })
  handle(
    'units:setStatus',
    (a) => a.length === 2 && isId(a[0]) && unitStatuses.includes(a[1] as UnitStatus),
    (id, status) => setUnitStatus(db, id as number, status as UnitStatus)
  )
  handle('units:open', (a) => a.length === 1 && isId(a[0]), (id) => {
    const chatId = unitChat(db, id as number)
    if (chatId === undefined) throw new Error(`Unknown topic ${id}`)
    return chatId
  })
  // The assessment becomes an answer in the topic's chat (so it stays in its history) and, unless the model could not
  // tell yet, the topic's status and gaps.
  handle('units:assess', (a) => a.length === 1 && isId(a[0]), async (id) => {
    const unit = getUnit(db, id as number)
    if (!unit || unit.chat_id === null) throw new Error(`Unknown topic ${id}`)
    const chatId = unit.chat_id
    if (running.has(chatId)) throw new Error(t('chat.busy'))
    const history = listMessages(db, chatId).map(({ role, content }) => ({ role, content }))
    if (!history.some((m) => m.role === 'user')) throw new Error(t('course.nothingToAssess'))
    const controller = new AbortController()
    running.set(chatId, controller)
    try {
      const { ask, reply } = asker(getChat(db, chatId)?.model_id ?? null, AbortSignal.any([controller.signal, AbortSignal.timeout(COURSE_TIMEOUT_S * 1000)]))
      const result = await askJson({ ask }, 'synthesize', assessMessages(unit, history, settings().language), toAssessment).catch((e: unknown) => {
        if (controller.signal.aborted) return null
        throw explain(e)
      })
      if (result === null || !getUnit(db, unit.id)) return null // stopped, or the topic was deleted meanwhile
      if (!result) throw new Error(t('course.badAssessment'))
      if (result.status !== 'unknown') setUnitStatus(db, unit.id, result.status, result.gaps.join('\n'))
      const gaps = result.gaps.length ? `\n\n**${t('course.gaps')}**\n\n${result.gaps.map((g) => `- ${g}`).join('\n')}` : ''
      const status = result.status === 'unknown' ? '' : `\n\n${t('course.assessed', { status: t(`course.status.${result.status}`) })}`
      return addMessage(db, chatId, 'assistant', `${result.feedback}${gaps}${status}`, [], [], reply())
    } finally {
      running.delete(chatId)
    }
  })
  handle(
    'notes:add',
    (a) => a.length === 4 && isId(a[0]) && (a[1] === null || isId(a[1])) && isText(a[2], TITLE_MAX) && isText(a[3], NOTE_MAX),
    (courseId, unitId, title, content) => {
      const note = addNote(db, courseId as number, unitId as number | null, (title as string).trim(), content as string)
      if (!note) throw new Error(`Unknown course or topic ${courseId}/${unitId}`)
      return note
    }
  )
  handle(
    'notes:update',
    (a) => a.length === 3 && isId(a[0]) && isText(a[1], TITLE_MAX) && isText(a[2], NOTE_MAX),
    (id, title, content) => updateNote(db, id as number, (title as string).trim(), content as string)
  )
  handle('notes:delete', (a) => a.length === 1 && isId(a[0]), (id) => deleteNote(db, id as number))

  handle('docs:list', (a) => a.length === 1 && isId(a[0]), (chatId) => listDocuments(db, chatId as number))
  handle('docs:delete', (a) => a.length === 1 && isId(a[0]), (id) => deleteDocument(db, id as number))
  // Files come only from the system dialog, never as paths or bytes from the renderer.
  // No chat yet → one is created, named after the first file that could be read. Cancelled → null.
  handle('docs:add', (a) => a.length === 1 && (a[0] === null || isId(a[0])), async (chatId, sender) => {
    let id = chatId as number | null
    if (id !== null && !getChat(db, id)) throw new Error(`Unknown chat ${id}`)
    const win = BrowserWindow.fromWebContents(sender as WebContents)
    const options = {
      properties: ['openFile', 'multiSelections'] as ('openFile' | 'multiSelections')[],
      filters: [{ name: t('docs.filter'), extensions: [...DOC_EXTENSIONS] }]
    }
    const { canceled, filePaths } = await (win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options))
    if (canceled || !filePaths.length) return null
    const errors: string[] = filePaths.length > MAX_FILES ? [t('docs.tooMany', { max: String(MAX_FILES) })] : []
    // Parsed one at a time, each in its own worker thread: a huge or hostile file cannot stall IPC or the UI.
    for (const path of filePaths.slice(0, MAX_FILES)) {
      const name = basename(path).slice(0, TITLE_MAX) // shown and stored (also as the new chat title)
      try {
        const worker = createParseWorker({
          workerData: { path, name: basename(path) }, // full name: a cut one could lose its extension
          resourceLimits: { maxOldGenerationSizeMb: 1536 }
        })
        const { parsed, size } = await runParse(worker, PARSE_TIMEOUT_MS)
        if (id !== null && !getChat(db, id)) return { chatId: null, errors } // chat deleted meanwhile
        id ??= createChat(db, name).id
        addDocument(db, id, { name, kind: parsed.kind, size, pages: parsed.pages }, toChunks(parsed))
      } catch (e) {
        const reason = e instanceof DocError ? t(`docs.${e.code}`, { mb: String(MAX_FILE_BYTES / 1024 / 1024) }) : messageOf(e)
        errors.push(t('docs.failed', { name, reason }))
      }
    }
    return { chatId: id, errors }
  })

  handle('search:get', (a) => a.length === 0, () => getSearchEngine(db))
  // Changing the engine drops its key (see setSearchEngine): a key never goes to an endpoint it was not entered for.
  handle('search:set', (a) => a.length === 1 && (a[0] === null || isSearchInput(a[0])), async (input, sender) => {
    const engine = input as SearchInput | null
    // Re-saving the confirmed endpoint (e.g. another setting changed) does not ask again.
    if (engine && engine.base_url !== getSearchEngine(db)?.base_url) await checkEndpoint(engine.base_url, Object.values(searchPresets).map((p) => p.base_url), sender as WebContents)
    setSearchEngine(db, engine)
    // null = the built-in SearXNG: started now, like at launch; it is not needed with another engine.
    if (engine) bundled?.stop()
    else bundled?.url().catch((e) => console.error(e))
  })
  // One-way, like the providers' keys.
  handle('search:setKey', (a) => a.length === 1 && (a[0] === null || isApiKey(a[0])), async (key) => {
    const engine = getSearchEngine(db)
    if (!engine) throw new Error(t('research.noEngine'))
    if (key === null) return setSearchKey(db, null)
    if (!keyAllowed(engine.base_url)) throw new Error(t('provider.keyHttp'))
    if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error(t('provider.noEncryption'))
    setSearchKey(db, await safeStorage.encryptStringAsync(key as string))
  })
  handle('providers:list', (a) => a.length === 0, () => listProviders(db))
  handle('providers:create', (a) => a.length === 1 && isProviderInput(a[0]), async (input, sender) => {
    await checkEndpoint((input as ProviderInput).base_url, presets.map((p) => p.base_url), sender as WebContents)
    return createProvider(db, input as ProviderInput)
  })
  handle('providers:delete', (a) => a.length === 1 && isId(a[0]), (id) => deleteProvider(db, id as number))
  // One-way: the key comes in here and is never sent back (the renderer only sees `has_key`).
  handle(
    'providers:setKey',
    (a) => a.length === 2 && isId(a[0]) && (a[1] === null || isApiKey(a[1])),
    async (id, key) => {
      const p = provider(id as number)
      if (key === null) return setProviderKey(db, p.id, null)
      if (!keyAllowed(p.base_url)) throw new Error(t('provider.keyHttp'))
      if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error(t('provider.noEncryption'))
      setProviderKey(db, p.id, await safeStorage.encryptStringAsync(key as string))
    }
  )
  handle('providers:refresh', (a) => a.length === 1 && isId(a[0]), async (id) => {
    const p = provider(id as number)
    let found
    try {
      found = await connect(await connection(p)).models()
    } catch (e) {
      throw explain(e)
    }
    // An empty list would delete every model and unpin the chats using them: keep what we have.
    if (!found.length) throw explain(new ProviderError('badResponse', 'no models listed'))
    syncModels(db, p.id, found)
  })
  // Probes the default ports of known local servers; adds the ones that answer, with their models.
  handle('providers:discover', (a) => a.length === 0, async () => {
    const probes = presets
      .filter((p) => p.local)
      .map(async (preset) => {
        try {
          return { preset, models: await connect({ kind: preset.kind, baseUrl: preset.base_url }).models(AbortSignal.timeout(LOCAL_PROBE_TIMEOUT)) }
        } catch {
          return undefined // not running
        }
      })
    const found: string[] = []
    for (const hit of await Promise.all(probes)) {
      if (!hit) continue
      const { name, kind, base_url } = hit.preset
      const p = listProviders(db).find((p) => p.base_url === base_url) ?? createProvider(db, { name, kind, base_url })
      // An empty list would delete every model and unpin the chats using them (as in providers:refresh): keep them.
      if (hit.models.length) syncModels(db, p.id, hit.models)
      found.push(name)
    }
    return found
  })
  handle('models:list', (a) => a.length === 0, () => listModels(db))
  // Asks for one word: the first token proves the model answers, so the stream is cut right there.
  handle('models:check', (a) => a.length === 1 && isId(a[0]), async (id) => {
    const model = listModels(db).find((m) => m.id === id)
    if (!model) throw new Error(`Unknown model ${id}`)
    const seconds = model.local ? LOCAL_CHECK_TIMEOUT_S : CHECK_TIMEOUT_S
    const signal = AbortSignal.timeout(seconds * 1000)
    let error: string | null = null
    try {
      const p = connect(await connection({ id: model.provider_id, kind: model.kind, base_url: model.base_url }))
      const stream = p.stream([{ role: 'user', content: 'Reply with the single word: OK' }], { model: model.name, maxTokens: CHECK_MAX_TOKENS, signal })
      const first = await stream.next()
      await stream.return(undefined) // closes the connection
      if (first.done) error = t('provider.empty')
    } catch (e) {
      error = signal.aborted ? t('models.checkTimeout', { seconds: String(seconds) }) : messageOf(explain(e))
    }
    setModelCheck(db, model.id, error)
    return listModels(db).find((m) => m.id === id)
  })
  handle(
    'models:update',
    (a) => a.length === 2 && isId(a[0]) && isModelMeta(a[1]),
    (id, meta) => updateModel(db, id as number, meta as ModelMeta)
  )
  handle('settings:get', (a) => a.length === 0, settings)
  handle(
    'settings:set',
    (a) => a.length === 2 && isSetting(a[0], a[1]),
    (key, value) => {
      setSetting(db, key as string, value as string)
      nativeTheme.themeSource = settings().theme
    }
  )

  // Export and import (ADR 004): files only through the system dialogs, never a path from the renderer.
  handle('data:export', (a) => a.length === 0, async (sender) => {
    const win = BrowserWindow.fromWebContents(sender as WebContents)
    const options = {
      defaultPath: join(app.getPath('documents'), `learnaing-${new Date().toISOString().slice(0, 10)}.learnaing`),
      filters: [{ name: t('data.filter'), extensions: ['learnaing'] }]
    }
    const { canceled, filePath } = await (win ? dialog.showSaveDialog(win, options) : dialog.showSaveDialog(options))
    if (canceled || !filePath) return null
    // shortcut: synchronous, the window waits while a big database is copied; move it to a worker if exports take seconds.
    exportData(db, filePath, app.getPath('userData'))
    return basename(filePath)
  })
  handle('data:import', (a) => a.length === 0, async (sender) => {
    const win = BrowserWindow.fromWebContents(sender as WebContents)
    // .airl: the export's name in the first plan of the app (ADR 004).
    const options = { properties: ['openFile'] as 'openFile'[], filters: [{ name: t('data.filter'), extensions: ['learnaing', 'airl'] }] }
    const { canceled, filePaths } = await (win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options))
    if (canceled || !filePaths.length) return null
    const trusted = { providers: presets.map((p) => p.base_url), search: Object.values(searchPresets).map((p) => p.base_url) }
    try {
      return importData(db, filePaths[0], app.getPath('userData'), trusted)
    } catch (e) {
      throw e instanceof ImportError ? new Error(t(`data.${e.code}`)) : e
    }
  })

  return proxied.then(() => {
    createWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
}).catch((e) => {
  console.error(e)
  app.exit(1)
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
