import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import type { Chat, Citation, Course, CourseDetail, Document, Message, Model, Progress, Source, UltraLimits, UltraView, Unit, UnitStatus } from '../../preload'
import { translate, type Key } from '../../shared/i18n'
import { ANALYSIS_MARK, looksSmall, stripThinking } from '../../shared/reply'
import { candidates, pinsOf, ranked } from '../../shared/router'
import { priceOf, ULTRA_DEFAULTS } from '../../shared/ultra'
import { unitStatuses } from '../../shared/study'
import type { AppMessage } from '../../shared/miniapp'
import { CourseView, NewCourse } from './Course'
import { EvidencePanel, EvidenceSummary } from './Evidence'
import { LessonView } from './Lesson'
import SettingsView from './Settings'
import { UltraConfirm, UltraPanel } from './Ultra'
import { BookIcon, CloseIcon, modelLabel, PencilIcon, PlusIcon, Prose, TrashIcon, type T } from './ui'
import icon from '../../../build/icon.svg'

type Prefs = Awaited<ReturnType<typeof window.api.getSettings>>
// 'ultra' (Conoscenza Ultra, ADR 018) is not sent as a message: it asks for its limits first, then runs on its own channel.
const sendModes = ['auto', 'chat', 'normal', 'deep', 'ultra'] as const
type Mode = (typeof sendModes)[number]
// Follow-ups on the last answer (ADR 016): plain requests the task engine recognizes, sent in mode auto.
const studyActions = ['deeper', 'simplify', 'examples', 'exercises', 'chart', 'lesson', 'review'] as const
/** Subjects where a chart can make the last answer clearer: only then is "Chart" offered. */
const CHARTABLE = ['math', 'science', 'compare']
const CHART_BLOCK = /^ {0,3}(?:`{3,}|~{3,}) *chart\s*$/m
/** Subjects an interactive lesson (ADR 019) can teach: only then is "Interactive lesson" offered. */
const TEACHABLE = ['explain', 'math', 'science', 'learn']
/** Models offered by the chat's model picker besides "Automatic". */
const PICKER_SIZE = 8
const themes = ['system', 'light', 'dark'] as const
// Language names stay in their own language whatever the UI language is.
const languages = { it: 'Italiano', en: 'English' } as const

/** Sidebar title for a new chat: first line of the first message, cut on code points. */
const titleOf = (text: string) => [...text.split('\n')[0].trim()].slice(0, 80).join('')
// Electron wraps errors from main as "Error invoking remote method '<channel>': Error: <message>".
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, '')
/**
 * Where users report inappropriate generated content (Microsoft Store policy 11.16): a new GitHub issue, opened in the
 * browser after the usual link confirmation. Only the version and the model go in the link: the user pastes the content.
 */
const reportHref = (t: T, version: string, model: string | null) =>
  `https://github.com/ilgrandeg1anfi1-hue/LearnAIng/issues/new?${new URLSearchParams({ title: t('report.title'), body: t('report.body', { version, model: model ?? '?' }) })}`

export default function App() {
  const [version, setVersion] = useState('')
  const [prefs, setPrefs] = useState<Prefs | null>(null)
  const [chats, setChats] = useState<Chat[]>([])
  const [courses, setCourses] = useState<Course[]>([])
  /** The course page shown in place of the chat ('new': the form to create one), or null for the chat. */
  const [courseView, setCourseView] = useState<number | 'new' | null>(null)
  /** The open chat is this topic of this course (ADR 015): the bar above the thread and the topic actions. */
  const [topic, setTopic] = useState<{ unit: Unit; course: Course } | null>(null)
  /** Assessment of the topic running (the thread shows it, Stop cancels it). */
  const [assessing, setAssessing] = useState(false)
  /** Answer just saved to the notes: its button says so. */
  const [savedNote, setSavedNote] = useState<number | null>(null)
  const [currentId, setCurrentId] = useState<number | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [editing, setEditing] = useState<{ id: number; title: string } | null>(null)
  /** Chat whose deletion is being confirmed. */
  const [deleting, setDeleting] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [models, setModels] = useState<Model[]>([])
  const [settingsOpen, setSettingsOpen] = useState(false)
  /** Model picked by hand for the open chat (or the next new one); null = automatic. */
  const [modelId, setModelId] = useState<number | null>(null)
  /** Documents of the open chat. */
  const [documents, setDocuments] = useState<Document[]>([])
  /** Citation shown in the evidence panel, and the [n] button that opened it (focus goes back there). */
  const [evidence, setEvidence] = useState<(Citation & { url?: string }) | null>(null)
  const evidenceOpener = useRef<HTMLButtonElement | null>(null)
  /** The answer whose claim check is open in the same place (one panel at a time). */
  const [checks, setChecks] = useState<number | null>(null)
  /** Exchange being generated, shown live until both messages are saved. */
  const [pending, setPending] = useState<{ chatId: number; question: string; answer: string; progress?: Progress; ultra?: UltraView } | null>(null)
  /** How the next message is answered: auto (the task engine decides), chat, web research (normal / deep), or Conoscenza Ultra. */
  const [mode, setMode] = useState<Mode>('auto')
  /** Conoscenza Ultra: the question waiting for its limits to be confirmed. */
  const [confirming, setConfirming] = useState<string | null>(null)
  /** The limits last confirmed, offered again for the next run. */
  const [ultraLimits, setUltraLimits] = useState<UltraLimits>(ULTRA_DEFAULTS)
  /** The open chat's interrupted run, offered to resume. */
  const [ultra, setUltra] = useState<UltraView | null>(null)
  /** Announced to screen readers when a reply completes (not the streaming text, which would be too chatty). */
  const [announcement, setAnnouncement] = useState('')
  const composer = useRef<HTMLTextAreaElement>(null)
  const end = useRef<HTMLDivElement>(null)
  /** Deltas received since the last frame, flushed to `pending` at most once per frame. */
  const deltas = useRef<{ chatId: number; text: string } | null>(null)
  const frame = useRef(0)
  /** Sequence of the latest openChat call: a slower earlier load must not overwrite the thread. */
  const openSeq = useRef(0)
  /** The thread follows new text only while the user is at its bottom: scrolling up to read stops it. */
  const stick = useRef(true)
  /** Set when Enter/Escape already closed the rename input, so the blur that follows does not save again. */
  const ignoreBlur = useRef(false)

  const fail = (e: unknown) => setError(errorText(e))

  useEffect(() => {
    const onError = (e: unknown) => setError(errorText(e))
    window.api.getVersion().then(setVersion, onError)
    window.api.getSettings().then(setPrefs, onError)
    window.api.listChats().then(setChats, onError)
    window.api.listCourses().then(setCourses, onError)
  }, [])

  // Settings may have changed the registry or the phase models: reload them whenever the chat view comes back (and at startup).
  useEffect(() => {
    if (settingsOpen) return
    window.api.listModels().then(setModels, (e: unknown) => setError(errorText(e)))
    window.api.getSettings().then(setPrefs, (e: unknown) => setError(errorText(e))) // models chosen per phase
  }, [settingsOpen])

  // Buffered per frame: one state update per token made long replies lag. Pending text left when a send ends is dropped with the pending state.
  useEffect(() => {
    const flush = () => {
      frame.current = 0
      const d = deltas.current
      deltas.current = null
      if (d) setPending((p) => (p?.chatId === d.chatId ? { ...p, answer: p.answer + d.text } : p))
    }
    const off = window.api.onDelta((chatId, text) => {
      const d = deltas.current
      deltas.current = d?.chatId === chatId ? { chatId, text: d.text + text } : { chatId, text }
      if (!frame.current) frame.current = requestAnimationFrame(flush)
    })
    const offProgress = window.api.onProgress((chatId, progress) => setPending((p) => (p?.chatId === chatId ? { ...p, progress } : p)))
    const offUltra = window.api.onUltraProgress((chatId, progress) => setPending((p) => (p?.chatId === chatId && p.ultra ? { ...p, ultra: { ...p.ultra, ...progress } } : p)))
    return () => {
      off()
      offProgress()
      offUltra()
      cancelAnimationFrame(frame.current)
      frame.current = 0
      deltas.current = null
    }
  }, [])

  useEffect(() => {
    if (prefs) document.documentElement.lang = prefs.language
  }, [prefs])

  // Block body: in recent Chromium scrollIntoView returns a Promise, which React would call as cleanup.
  useEffect(() => {
    if (stick.current) end.current?.scrollIntoView({ block: 'end' })
  }, [messages, pending])

  // Stable while the language stays: the memoized answers (Prose) re-render only when their own content changes.
  const language = prefs?.language ?? 'it'
  const t = useCallback((key: Key, vars?: Record<string, string>) => translate(language, key, vars), [language])
  const answerExercise = useCallback(
    (messageId: number, block: number, choice: number) => void window.api.answerExercise(messageId, block, choice).catch((e: unknown) => setError(errorText(e))),
    []
  )
  const saveAppProgress = useCallback(
    (messageId: number, step: number, report: AppMessage) => void window.api.saveAppProgress(messageId, step, report).catch((e: unknown) => setError(errorText(e))),
    []
  )

  // Settings failed to load: say so instead of an empty window (the rest of the UI needs them).
  if (!prefs) return error ? <div className="error" role="alert"><p>{t('error.generic', { message: error })}</p></div> : null
  const enabled = models.filter((m) => m.enabled)
  // What Automatic stands for here: the chat model chosen in Settings, else the router's choice.
  const auto = candidates(enabled, 'chat', null, pinsOf(prefs), documents.length > 0)[0]
  /** The model the next message goes to: the one picked by hand, else the automatic choice. */
  const ready = enabled.find((m) => m.id === modelId) ?? auto
  // The picker offers a short list, the router's order (models that answered their check first), never failed ones.
  // The model pinned to this chat stays listed whatever its state. Every enabled model remains in Settings.
  const picks = ranked(enabled, 'chat').slice(0, PICKER_SIZE)
  const pinned = enabled.find((m) => m.id === modelId)
  if (pinned && !picks.includes(pinned)) picks.push(pinned)
  // Same name from two providers: only then is the provider shown.
  const shortName = (m: Model) => modelLabel(m, enabled)
  const live = pending?.chatId === currentId ? pending : null
  /** What Conoscenza Ultra charges per token for this chat (null: unknown, only the token limit applies). */
  const ultraPrice = priceOf(models, modelId, pinsOf(prefs))

  /** Puts focus back on a row button once its inline control has closed (after the rerender, hence rAF). */
  function focusRowButton(id: number, action: 'rename' | 'delete') {
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`[data-chat="${id}"][data-action="${action}"]`)?.focus())
  }

  function cancelDelete(id: number) {
    setDeleting(null)
    focusRowButton(id, 'delete')
  }

  /** `of`: the topic this chat belongs to; plain chats have none. */
  async function openChat(id: number | null, of: { unit: Unit; course: Course } | null = null) {
    const seq = ++openSeq.current
    setEditing(null)
    setDeleting(null)
    setSettingsOpen(false)
    setCourseView(null)
    setTopic(of)
    setSavedNote(null)
    setCurrentId(id)
    setModelId(chats.find((c) => c.id === id)?.model_id ?? null)
    setEvidence(null)
    setChecks(null)
    setConfirming(null)
    setUltra(null)
    try {
      const [list, docs, run] = id === null ? [[], [], null] : await Promise.all([window.api.listMessages(id), window.api.listDocuments(id), window.api.getUltra(id)])
      if (seq === openSeq.current) {
        setMessages(list)
        setDocuments(docs)
        setUltra(run)
      }
    } catch (e) {
      if (seq === openSeq.current) {
        // Never the previous chat's messages under this chat's title.
        setMessages([])
        setDocuments([])
        fail(e)
      }
    }
    composer.current?.focus()
  }

  /** `preset`: a study action's request, sent in mode auto (never a new web search); the draft is left as it is. */
  async function send(preset?: string) {
    const text = preset ?? draft.trim()
    if (!text || sending || !ready) return
    if (!preset && mode === 'ultra') {
      // Nothing runs before the user has seen the limits and the estimate.
      setConfirming(text)
      setDraft('')
      stick.current = true
      return
    }
    setSending(true)
    if (!preset) setDraft('')
    try {
      let id = currentId
      if (id === null) {
        id = (await window.api.createChat(titleOf(text))).id
        setCurrentId(id)
        if (modelId !== null) await window.api.setChatModel(id, modelId)
      }
      stick.current = true // sending jumps to the new exchange
      setPending({ chatId: id, question: text, answer: '' })
      const pair = await window.api.sendMessage(id, text, preset || mode === 'ultra' ? 'auto' : mode)
      if (pair) {
        setMessages((m) => [...m, ...pair])
        setAnnouncement(t('chat.replyDone'))
        setTimeout(() => setAnnouncement(''), 2000) // cleared so the next completion is announced again
      } else if (!preset) setDraft((d) => d || text) // stopped before any text: nothing was saved
      setPending(null)
    } catch (e) {
      setPending(null)
      if (!preset) setDraft((d) => d || text) // a failed send keeps the text
      fail(e)
    } finally {
      setSending(false)
      // The submit button was swapped for the stop button, which took the focus with it.
      if (document.activeElement === document.body) composer.current?.focus()
      window.api.listChats().then(setChats, fail)
      window.api.listModels().then(setModels, fail) // the reply updated the model's check
      if (topic) void refreshTopic().catch(fail)
    }
  }

  /** Starts (`limits`) or resumes (`run`) a Conoscenza Ultra run; its panel shows in the thread until the report is saved. */
  async function runUltra(question: string, limits: UltraLimits, run?: UltraView) {
    if (sending || !ready) return
    setSending(true)
    setConfirming(null)
    setUltra(null)
    let id = currentId
    try {
      if (id === null) {
        id = (await window.api.createChat(titleOf(question))).id
        setCurrentId(id)
        if (modelId !== null) await window.api.setChatModel(id, modelId)
      }
      stick.current = true
      const view: UltraView = run
        ? { ...run, status: 'running', error: null }
        : { id: 0, chat_id: id, question, status: 'running', limits, used: { tokens: 0, micros: 0, ms: 0, calls: 0 }, iteration: 1, stage: null, sources: [], gaps: [], error: null }
      setPending({ chatId: id, question, answer: '', ultra: view })
      const pair = await (run ? window.api.resumeUltra(run.id) : window.api.startUltra(id, question, limits))
      if (pair) {
        setMessages((m) => [...m, ...pair])
        setAnnouncement(t('chat.replyDone'))
        setTimeout(() => setAnnouncement(''), 2000)
      }
    } catch (e) {
      fail(e)
    } finally {
      setPending(null)
      setSending(false)
      // Stopped or failed: the run stays, to resume or discard.
      if (id !== null) window.api.getUltra(id).then((r) => setUltra((u) => (r?.chat_id === id ? r : u)), fail)
      if (document.activeElement === document.body) composer.current?.focus()
      window.api.listChats().then(setChats, fail)
      window.api.listModels().then(setModels, fail)
    }
  }

  async function discardUltra(run: UltraView) {
    try {
      await window.api.discardUltra(run.id)
      setUltra(null)
    } catch (e) {
      fail(e)
    }
    composer.current?.focus()
  }

  const refreshCourses = () => window.api.listCourses().then(setCourses, fail)

  function showCourse(view: number | 'new') {
    setSettingsOpen(false)
    setEditing(null)
    setDeleting(null)
    setCourseView(view)
  }

  async function openTopic(unit: Unit, detail: CourseDetail) {
    try {
      const chatId = await window.api.openUnit(unit.id)
      await openChat(chatId, { unit, course: detail.course })
    } catch (e) {
      fail(e)
    }
  }

  /** The topic's status and gaps after a change (first question, assessment, status set by hand). */
  async function refreshTopic() {
    if (!topic) return
    const detail = await window.api.getCourse(topic.course.id)
    const unit = detail?.units.find((u) => u.id === topic.unit.id)
    if (detail && unit) setTopic({ unit, course: detail.course })
    await refreshCourses()
  }

  async function setTopicStatus(status: UnitStatus) {
    if (!topic) return
    try {
      await window.api.setUnitStatus(topic.unit.id, status)
      await refreshTopic()
    } catch (e) {
      fail(e)
    }
  }

  async function assess() {
    if (!topic || currentId === null || sending) return
    setSending(true)
    setAssessing(true)
    stick.current = true
    try {
      const message = await window.api.assessUnit(topic.unit.id)
      if (message) setMessages((m) => [...m, message])
      await refreshTopic()
    } catch (e) {
      fail(e)
    } finally {
      setAssessing(false)
      setSending(false)
    }
  }

  /** An answer of a topic's chat kept among the course notes, titled after the topic and its first line. */
  async function saveToNotes(m: Message) {
    if (!topic) return
    // The first line without Markdown marks: "## **Atomi**" → "Atomi".
    const first = m.content.split('\n').find((l) => l.trim())?.replace(/[#>*_`]/g, '').replace(/^[-+\s]+/, '').trim() ?? ''
    const title = [...`${topic.unit.title}${first ? ` — ${first}` : ''}`].slice(0, 200).join('')
    try {
      await window.api.addNote(topic.course.id, topic.unit.id, title, m.content)
      setSavedNote(m.id)
      setAnnouncement(t('course.noteSaved'))
      setTimeout(() => setAnnouncement(''), 2000)
    } catch (e) {
      fail(e)
    }
  }

  async function attach() {
    try {
      const result = await window.api.addDocuments(currentId)
      if (!result) return // dialog cancelled
      if (result.errors.length) setError(result.errors.join('\n'))
      const id = result.chatId
      if (id !== null) {
        // A new chat was created for these files: open it, keeping the model picked by hand.
        if (id !== currentId) {
          openSeq.current++ // a slower openChat must not overwrite this chat
          setCurrentId(id)
          setMessages([])
          if (modelId !== null) await window.api.setChatModel(id, modelId)
        }
        setDocuments(await window.api.listDocuments(id))
      }
      setChats(await window.api.listChats())
    } catch (e) {
      fail(e)
    } finally {
      composer.current?.focus()
    }
  }

  async function removeDocument(doc: Document) {
    try {
      await window.api.deleteDocument(doc.id)
      setDocuments(await window.api.listDocuments(doc.chat_id))
    } catch (e) {
      fail(e)
    }
    composer.current?.focus() // the removed chip's button is gone
  }

  // [n] buttons are plain HTML inside the rendered markdown: one listener on the thread handles them all.
  function openCitation(e: MouseEvent<HTMLElement>) {
    const button = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-cite]')
    const id = Number(button?.closest<HTMLElement>('[data-message]')?.dataset.message)
    const message = messages.find((m) => m.id === id)
    const citation = message?.citations.find((c) => c.n === Number(button?.dataset.cite))
    if (!button || !citation) return
    evidenceOpener.current = button
    setChecks(null)
    setEvidence({ ...citation, url: message?.sources.find((s) => s.n === citation.n)?.url })
  }

  function openChecks(id: number, button: HTMLButtonElement) {
    evidenceOpener.current = button
    setEvidence(null)
    setChecks(id)
  }

  function closeEvidence() {
    setEvidence(null)
    setChecks(null)
    evidenceOpener.current?.focus()
  }

  function stop() {
    const chatId = pending?.chatId ?? (assessing ? currentId : null)
    if (chatId !== null) window.api.cancelMessage(chatId).catch(fail)
  }

  async function chooseModel(value: string) {
    const id = value === '' ? null : Number(value)
    const before = modelId
    setModelId(id)
    if (currentId === null) return
    try {
      await window.api.setChatModel(currentId, id)
      setChats(await window.api.listChats())
    } catch (e) {
      setModelId(before) // not saved: the menu must keep showing the model the chat really uses
      fail(e)
    }
  }

  async function saveRename() {
    if (!editing) return
    setEditing(null)
    const title = editing.title.trim()
    if (!title) return
    try {
      await window.api.renameChat(editing.id, title)
      setChats(await window.api.listChats())
    } catch (e) {
      fail(e)
    }
  }

  // Confirmed inline (see the history list): a native confirm() leaves Electron's text fields unfocusable.
  async function remove(chat: Chat) {
    setDeleting(null)
    try {
      await window.api.deleteChat(chat.id)
      if (chat.id === currentId) await openChat(null)
      else document.querySelector<HTMLButtonElement>('.new-chat')?.focus() // the deleted row's button is gone
      setChats(await window.api.listChats())
    } catch (e) {
      fail(e)
    }
  }

  async function updatePref<K extends keyof Prefs>(key: K, value: NonNullable<Prefs[K]>) {
    try {
      await window.api.setSetting(key, value)
      setPrefs(await window.api.getSettings())
    } catch (e) {
      fail(e)
    }
  }

  function onComposerKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void send()
    }
  }

  function onRenameKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter' && e.key !== 'Escape') return
    const id = editing?.id
    ignoreBlur.current = true
    if (e.key === 'Enter') void saveRename()
    else setEditing(null) // Escape cancels: the title is not saved
    if (id !== undefined) focusRowButton(id, 'rename')
  }

  return (
    <>
      <aside className="sidebar">
        <p className="brand">
          <img src={icon} alt="" />
          LearnAIng
        </p>
        <button className="new-chat" onClick={() => openChat(null)} disabled={sending}>
          <PlusIcon />
          {t('chat.new')}
        </button>

        <nav className="courses" aria-label={t('course.list')}>
          <div className="section-head">
            <h2>
              <BookIcon />
              {t('course.list')}
            </h2>
            <button
              className="icon"
              aria-label={t('course.new')}
              title={t('course.new')}
              aria-current={courseView === 'new' ? 'page' : undefined}
              onClick={() => showCourse('new')}
              disabled={sending}
            >
              <PlusIcon />
            </button>
          </div>
          {courses.length === 0 ? (
            <p className="muted">{t('course.none')}</p>
          ) : (
            <ul>
              {courses.map((c) => {
                const current = !settingsOpen && (courseView === c.id || (courseView === null && topic?.course.id === c.id))
                return (
                  <li key={c.id} className={current ? 'active' : undefined}>
                    <button className="open" aria-current={current ? 'page' : undefined} onClick={() => showCourse(c.id)} disabled={sending}>
                      <span title={c.title}>{c.title}</span>
                      <span className="count" role="img" aria-label={t('course.progress', { understood: String(c.understood), topics: String(c.topics) })}>
                        {c.understood}/{c.topics}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </nav>

        <nav className="history" aria-label={t('chat.history')}>
          {chats.length === 0 && <p className="muted">{t('chat.none')}</p>}
          <ul>
            {chats.map((c) => (
              <li key={c.id} className={deleting === c.id ? 'confirming' : c.id === currentId && courseView === null && !settingsOpen ? 'active' : undefined}>
                {deleting === c.id ? (
                  <div
                    className="confirm-delete"
                    role="group"
                    aria-label={`${t('chat.deleteAsk')} ${c.title}`}
                    onKeyDown={(e) => e.key === 'Escape' && cancelDelete(c.id)}
                  >
                    <p className="title">{c.title}</p>
                    <p>{t('chat.deleteAsk')}</p>
                    <div>
                      <button autoFocus onClick={() => cancelDelete(c.id)}>
                        {t('common.cancel')}
                      </button>
                      <button className="destructive" onClick={() => remove(c)} disabled={sending}>
                        {t('chat.deleteYes')}
                      </button>
                    </div>
                  </div>
                ) : editing?.id === c.id ? (
                  <input
                    aria-label={t('chat.titleLabel')}
                    value={editing.title}
                    maxLength={200}
                    autoFocus
                    onChange={(e) => setEditing({ id: c.id, title: e.target.value })}
                    onKeyDown={onRenameKey}
                    onBlur={() => {
                      if (!ignoreBlur.current) void saveRename()
                    }}
                  />
                ) : (
                  <>
                    <button
                      className="open"
                      aria-current={c.id === currentId && courseView === null && !settingsOpen ? 'page' : undefined}
                      onClick={() => openChat(c.id)}
                      disabled={sending}
                    >
                      <span title={c.title}>{c.title}</span>
                    </button>
                    <button
                      className="icon"
                      data-chat={c.id}
                      data-action="rename"
                      aria-label={t('chat.rename')}
                      title={t('chat.rename')}
                      onClick={() => {
                        ignoreBlur.current = false
                        setEditing({ id: c.id, title: c.title })
                      }}
                    >
                      <PencilIcon />
                    </button>
                    <button
                      className="icon"
                      data-chat={c.id}
                      data-action="delete"
                      aria-label={t('chat.delete')}
                      title={t('chat.delete')}
                      onClick={() => {
                        setEditing(null)
                        setDeleting(c.id)
                      }}
                      disabled={sending}
                    >
                      <TrashIcon />
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </nav>

        <div className="prefs">
          <button
            className="open-settings"
            aria-current={settingsOpen ? 'page' : undefined}
            onClick={() => setSettingsOpen(true)}
            disabled={sending}
          >
            <GearIcon />
            {t('settings.open')}
          </button>
          <label>
            {t('settings.theme')}
            <select value={prefs.theme} onChange={(e) => updatePref('theme', e.target.value as Prefs['theme'])}>
              {themes.map((v) => (
                <option key={v} value={v}>
                  {t(`theme.${v}`)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('settings.language')}
            <select value={prefs.language} onChange={(e) => updatePref('language', e.target.value as Prefs['language'])}>
              {Object.entries(languages).map(([v, name]) => (
                <option key={v} value={v}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <p className="version">{version && `v${version}`}</p>
        </div>
      </aside>

      <main className="conversation">
        {error && (
          <div className="error" role="alert">
            <p>{t('error.generic', { message: error })}</p>
            <button
              onClick={() => {
                setError('')
                composer.current?.focus() // the button goes away with the message: focus must not fall to the page
              }}
            >
              {t('error.dismiss')}
            </button>
          </div>
        )}

        {settingsOpen ? (
          <SettingsView
            t={t}
            onClose={() => setSettingsOpen(false)}
            onError={fail}
            onImported={() => {
              window.api.getSettings().then(setPrefs, fail)
              window.api.listChats().then(setChats, fail)
              window.api.listCourses().then(setCourses, fail)
            }}
          />
        ) : courseView === 'new' ? (
          <NewCourse
            t={t}
            onError={fail}
            onCreated={(detail) => {
              void refreshCourses()
              // Only if the user is still waiting on the form: one who went elsewhere meanwhile stays there.
              setCourseView((v) => (v === 'new' ? detail.course.id : v))
            }}
          />
        ) : courseView !== null ? (
          <CourseView
            key={courseView}
            courseId={courseView}
            t={t}
            onOpenTopic={(unit, detail) => void openTopic(unit, detail)}
            onDeleted={() => {
              void refreshCourses()
              if (topic) setTopic(null)
              void openChat(null)
            }}
            onChanged={() => void refreshCourses()}
            onError={fail}
          />
        ) : (
          <>
            <p className="sr-only" aria-live="polite">
              {announcement}
            </p>
            {topic && (
              <header className="topic-bar">
                <button className="back" onClick={() => showCourse(topic.course.id)} disabled={sending}>
                  {t('course.back', { title: topic.course.title })}
                </button>
                <h1>{topic.unit.title}</h1>
                <label>
                  {t('course.statusLabel')}
                  <select value={topic.unit.status} onChange={(e) => void setTopicStatus(e.target.value as UnitStatus)} disabled={sending}>
                    {unitStatuses.map((s) => (
                      <option key={s} value={s}>
                        {t(`course.status.${s}`)}
                      </option>
                    ))}
                  </select>
                </label>
              </header>
            )}
            {/* The evidence panel covers the thread only, never the composer. */}
            <div className="stage">
              <section
                className="thread"
                aria-label={t('chat.messages')}
                onClick={openCitation}
                onScroll={(e) => {
                  const el = e.currentTarget
                  stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
                }}
              >
                <div className="column">
                  {messages.length === 0 && !live && topic ? (
                    <div className="welcome topic-intro">
                      <h2>{topic.unit.title}</h2>
                      {topic.unit.summary && <p>{topic.unit.summary}</p>}
                      <div className="study" role="group" aria-label={t('study.label')}>
                        <button type="button" disabled={sending || !ready} onClick={() => void send(t('course.startPrompt'))}>
                          {t('course.start')}
                        </button>
                      </div>
                    </div>
                  ) : messages.length === 0 && !live && confirming === null && ultra?.status !== 'interrupted' ? (
                    // Not under a question already asked (Ultra's confirmation, or its interrupted run): it would overlap it.
                    <Welcome key={currentId ?? 'new'} titles={t('welcome.title')} subtitle={t('welcome.subtitle')} />
                  ) : (
                    messages.map((m) =>
                      m.role === 'user' ? (
                        <article key={m.id} className="message user">
                          <h2 className="sr-only">{t('role.user')}</h2>
                          <p className="bubble">{m.content}</p>
                        </article>
                      ) : (
                        <article key={m.id} className="message assistant" data-message={m.id}>
                          <h2 className="sr-only">{t('role.assistant')}</h2>
                          {m.lesson ? (
                            <LessonView
                              message={m}
                              t={t}
                              lang={language}
                              onAnswer={answerExercise}
                              onReport={saveAppProgress}
                              onNext={!live && m.id === messages.at(-1)?.id ? () => void send(t('lesson.nextPrompt')) : undefined}
                              disabled={sending || !ready}
                            />
                          ) : (
                            <Prose
                              content={m.content}
                              t={t}
                              citations={m.citations}
                              citeLabel={t('cite.open')}
                              messageId={m.id}
                              answers={m.answers}
                              onAnswer={answerExercise}
                            />
                          )}
                          {m.sources.length > 0 && <Sources sources={m.sources} label={t('research.sources', { count: String(m.sources.length) })} />}
                          <EvidenceSummary message={m} t={t} onOpen={(b) => openChecks(m.id, b)} />
                          <ReplyNotes message={m} t={t} />
                          <a className="report-content" href={reportHref(t, version, m.model)} target="_blank" rel="noreferrer">
                            {t('report.content')}
                          </a>
                          {topic && (
                            <button type="button" className="save-note quiet" onClick={() => void saveToNotes(m)} disabled={savedNote === m.id}>
                              {t(savedNote === m.id ? 'course.noteSaved' : 'course.saveNote')}
                            </button>
                          )}
                        </article>
                      )
                    )
                  )}
                  {!live && messages.at(-1)?.role === 'assistant' && (
                    // Study actions: follow-ups in chat mode that keep the conversation's context.
                    <div className="study" role="group" aria-label={t('study.label')}>
                      {studyFor(messages.at(-1)!).map((k) => (
                        <button key={k} type="button" disabled={sending || !ready} onClick={() => void send(t(`study.${k}Prompt`))}>
                          {t(`study.${k}`)}
                        </button>
                      ))}
                      {topic && (
                        <>
                          <button type="button" disabled={sending || !ready} onClick={() => void send(t('course.quizPrompt'))}>
                            {t('course.quiz')}
                          </button>
                          <button type="button" disabled={sending || !ready} onClick={() => void assess()}>
                            {t('course.assess')}
                          </button>
                        </>
                      )}
                    </div>
                  )}
                  {!live && ultra?.chat_id === currentId && ultra.status === 'interrupted' && (
                    <>
                      <article className="message user">
                        <h2 className="sr-only">{t('role.user')}</h2>
                        <p className="bubble">{ultra.question}</p>
                      </article>
                      <UltraPanel
                        view={ultra}
                        costKnown={ultraPrice !== null}
                        lang={language}
                        t={t}
                        actions={
                          <>
                            <button type="button" disabled={sending || !ready} onClick={() => void runUltra(ultra.question, ultra.limits, ultra)}>
                              {t('ultra.resume')}
                            </button>
                            <button type="button" disabled={sending} onClick={() => void discardUltra(ultra)}>
                              {t('ultra.discard')}
                            </button>
                          </>
                        }
                      />
                    </>
                  )}
                  {!live && confirming !== null && (
                    <>
                      <article className="message user">
                        <h2 className="sr-only">{t('role.user')}</h2>
                        <p className="bubble">{confirming}</p>
                      </article>
                      <UltraConfirm
                        initial={ultraLimits}
                        price={ultraPrice}
                        lang={language}
                        t={t}
                        onStart={(limits) => {
                          setUltraLimits(limits)
                          void runUltra(confirming, limits)
                        }}
                        onCancel={() => {
                          setDraft((d) => d || confirming)
                          setConfirming(null)
                          composer.current?.focus()
                        }}
                      />
                    </>
                  )}
                  {assessing && (
                    <article className="message assistant" aria-busy="true">
                      <h2 className="sr-only">{t('role.assistant')}</h2>
                      <p className="progress" role="status">
                        {t('course.assessing')}
                      </p>
                    </article>
                  )}
                  {live && (
                    <>
                      <article className="message user">
                        <h2 className="sr-only">{t('role.user')}</h2>
                        <p className="bubble">{live.question}</p>
                      </article>
                      <article className="message assistant" aria-busy="true">
                        <h2 className="sr-only">{t('role.assistant')}</h2>
                        {live.ultra ? (
                          <UltraPanel view={live.ultra} costKnown={ultraPrice !== null} lang={language} t={t} />
                        ) : stripThinking(live.answer) ? (
                          <>
                            <Prose content={live.answer.split(ANALYSIS_MARK)[0]} t={t} live />
                            {live.progress?.stage === 'verify' && (
                              <p className="progress" role="status">
                                {t('research.verify')}
                              </p>
                            )}
                          </>
                        ) : live.progress ? (
                          <p className="progress" role="status">
                            {t(`research.${live.progress.stage}`, { done: String(live.progress.done + 1), total: String(live.progress.total) })}
                            {live.progress.round > 0 && ` · ${t('research.round', { round: String(live.progress.round + 1) })}`}
                          </p>
                        ) : (
                          <p className="typing" aria-hidden="true">
                            <span />
                            <span />
                            <span />
                          </p>
                        )}
                      </article>
                    </>
                  )}
                  <div ref={end} />
                </div>
              </section>
              {evidence && (
                <aside className="evidence" aria-label={t('evidence.label')} onKeyDown={(e) => e.key === 'Escape' && closeEvidence()}>
                  <header>
                    <h2>{t('evidence.title', { n: String(evidence.n) })}</h2>
                    <button className="icon" autoFocus aria-label={t('evidence.close')} title={t('evidence.close')} onClick={closeEvidence}>
                      <CloseIcon />
                    </button>
                  </header>
                  <p className="source">
                    {evidence.document}
                    {evidence.page !== null && ` · ${t('evidence.page', { page: String(evidence.page) })}`}
                  </p>
                  {evidence.url && (
                    <p className="source-url">
                      <a href={evidence.url} target="_blank" rel="noreferrer">
                        {evidence.url}
                      </a>
                    </p>
                  )}
                  <blockquote className="passage">{evidence.text}</blockquote>
                </aside>
              )}
              {checks !== null && messages.some((m) => m.id === checks) && (
                <EvidencePanel key={checks} message={messages.find((m) => m.id === checks)!} t={t} onClose={closeEvidence} />
              )}
            </div>

            <form
              className="composer"
              onSubmit={(e) => {
                e.preventDefault()
                void send()
              }}
            >
              {documents.length > 0 && (
                <ul className="documents" aria-label={t('docs.list')}>
                  {documents.map((d) => (
                    <li key={d.id}>
                      <DocumentIcon />
                      <span className="name" title={d.name}>
                        {d.name}
                      </span>
                      {d.pages !== null && <span className="pages">{t('docs.pages', { pages: String(d.pages) })}</span>}
                      <button
                        type="button"
                        className="icon"
                        aria-label={t('docs.remove', { name: d.name })}
                        title={t('docs.remove', { name: d.name })}
                        onClick={() => removeDocument(d)}
                      >
                        <CloseIcon />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="field">
                <button type="button" className="attach" aria-label={t('docs.attach')} title={t('docs.attach')} onClick={attach} disabled={sending}>
                  <PaperclipIcon />
                </button>
                <textarea
                  ref={composer}
                  aria-label={t('composer.label')}
                  placeholder={t('composer.placeholder')}
                  value={draft}
                  rows={1}
                  autoFocus
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={onComposerKey}
                />
                {sending ? (
                  <button type="button" className="send stop" aria-label={t('composer.stop')} title={t('composer.stop')} onClick={stop}>
                    <StopIcon />
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="send"
                    aria-label={t('composer.send')}
                    title={t('composer.send')}
                    disabled={!draft.trim() || !ready}
                  >
                    <ArrowUpIcon />
                  </button>
                )}
              </div>
              <div className="composer-meta">
                {enabled.length > 0 && (
                  <select
                    className="model-picker"
                    aria-label={t('chat.model')}
                    value={enabled.some((m) => m.id === modelId) ? String(modelId) : ''}
                    onChange={(e) => chooseModel(e.target.value)}
                    disabled={sending}
                  >
                    <option value="">{t('chat.auto', { model: auto?.name ?? '—' })}</option>
                    {picks.map((m) => (
                      <option key={m.id} value={m.id}>
                        {shortName(m)}
                        {m.check_error !== null && ` (${t('models.failed')})`}
                      </option>
                    ))}
                  </select>
                )}
                {/* Native radios: one Tab stop, arrow keys move between modes. */}
                <div className="modes" role="radiogroup" aria-label={t('mode.label')}>
                  {sendModes.map((m) => (
                    <label key={m} title={t(`mode.${m}Hint`)}>
                      <input type="radio" name="mode" value={m} checked={mode === m} onChange={() => setMode(m)} disabled={sending} />
                      {m === 'normal' && <GlobeIcon />}
                      {m === 'deep' && <DeepIcon />}
                      {m === 'ultra' && <UltraIcon />}
                      <span>{t(`mode.${m}`)}</span>
                    </label>
                  ))}
                </div>
                {ready && looksSmall(ready.name) ? (
                  <p className="hint warning">{t('reply.smallNext', { model: ready.name })}</p>
                ) : ready ? (
                  <p className="hint">{t(mode === 'normal' || mode === 'deep' || mode === 'ultra' ? `mode.${mode}Hint` : documents.length ? 'docs.hint' : 'composer.hint')}</p>
                ) : (
                  <button type="button" className="no-model" onClick={() => setSettingsOpen(true)}>
                    {t(enabled.length ? 'chat.noWorkingModel' : 'chat.noModel')}
                  </button>
                )}
              </div>
            </form>
          </>
        )}
      </main>
    </>
  )
}

/**
 * The study actions under an answer: "Continue" when it was cut off, "Chart" only where a chart can help and there is
 * none yet, "Interactive lesson" for a topic to learn that is not a lesson already (a lesson has its own "Next lesson").
 */
function studyFor(m: Message) {
  const chart = !m.lesson && m.task?.intents.some((i) => CHARTABLE.includes(i)) && !CHART_BLOCK.test(m.content)
  const lesson = !m.lesson && m.task?.intents.some((i) => TEACHABLE.includes(i))
  return [m.truncated ? ('continue' as const) : ('next' as const), ...studyActions.filter((k) => (k !== 'chart' || chart) && (k !== 'lesson' || lesson))]
}

/** What the task engine chose for an answer, in a few words: only when it chose (mode auto) something beyond a plain reply. */
function taskSummary(task: Message['task'], t: T): string {
  if (!task?.auto) return ''
  const parts = [
    task.web !== 'none' && t(`task.web.${task.web}`),
    task.lesson && t('task.lesson'),
    ...task.intents.filter((i) => i !== 'research').map((i) => t(`task.intent.${i}`)),
    task.depth !== 'standard' && t(`task.depth.${task.depth}`)
  ].filter((p): p is string => Boolean(p))
  return parts.length ? t('task.summary', { what: parts.join(', ') }) : ''
}

/** Who wrote an answer, and the warnings that change how far to trust it: a fallback model, no web search, a small model, a cut-off. */
function ReplyNotes({ message: m, t }: { message: Message; t: T }) {
  if (!m.model && !m.truncated) return null // answers saved before 0.5
  const model = m.model ?? ''
  const summary = taskSummary(m.task, t)
  const warnings = [
    m.task?.fallback && t(`task.${m.task.fallback}`),
    m.fallback_from && t('reply.fallback', { from: m.fallback_from, model }),
    model.split(', ').some(looksSmall) && t('reply.small', { model: model.split(', ').filter(looksSmall).join(', ') }),
    m.truncated && t('reply.truncated')
  ].filter((w): w is string => Boolean(w))
  return (
    <div className="reply-notes">
      {model && <p>{t('reply.model', { model })}</p>}
      {summary && <p>{summary}</p>}
      {warnings.map((w) => (
        <p key={w} className="warning">
          {w}
        </p>
      ))}
    </div>
  )
}

/** The pages a report was written from, numbered like its [n] citations. Links open in the system browser after a confirmation. */
function Sources({ sources, label }: { sources: Source[]; label: string }) {
  return (
    <details className="sources">
      <summary>{label}</summary>
      <ol>
        {sources.map((s) => (
          <li key={s.n} value={s.n}>
            <a href={s.url} target="_blank" rel="noreferrer">
              {s.title}
            </a>
            {/* A damaged address in the database must not take the whole view down. */}
            <span className="host">{URL.canParse(s.url) ? new URL(s.url).hostname : ''}</span>
          </li>
        ))}
      </ol>
    </details>
  )
}

/** A different greeting each time the empty chat appears; `titles` holds one per line. */
function Welcome({ titles, subtitle }: { titles: string; subtitle: string }) {
  // A position, not a string: switching language keeps the same greeting.
  const [pick] = useState(Math.random)
  const all = titles.split('\n')
  return (
    <div className="welcome">
      <img src={icon} alt="" />
      <h1>{all[Math.floor(pick * all.length)]}</h1>
      <p>{subtitle}</p>
    </div>
  )
}

function GlobeIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6" />
      <path d="M2 8h12M8 2c-2.2 2.4-2.2 9.6 0 12M8 2c2.2 2.4 2.2 9.6 0 12" />
    </svg>
  )
}

/** Magnifier over stacked lines: several searches. */
function DeepIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="7" cy="7" r="4.5" />
      <path d="M10.3 10.3 14 14M5 5.8h4M5 8.2h3" />
    </svg>
  )
}

/** Magnifier with a loop arrow: research that goes round until it is done. */
function UltraIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="7" cy="7" r="4.5" />
      <path d="M10.3 10.3 14 14M5.2 8.6a2 2 0 1 0 0-3.2M5.2 5.4V4M5.2 5.4h1.4" />
    </svg>
  )
}

function PaperclipIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M13 7.5 8 12.5a3 3 0 0 1-4.2-4.2l5.3-5.3a2 2 0 0 1 2.8 2.8L6.6 11a1 1 0 0 1-1.4-1.4L10 4.8" />
    </svg>
  )
}

function DocumentIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M4 1.5h5L12.5 5v9.5h-8.5zM9 1.5V5h3.5" />
    </svg>
  )
}


function ArrowUpIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" />
    </svg>
  )
}

function StopIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <rect x="4.5" y="4.5" width="7" height="7" rx="1.2" fill="currentColor" />
    </svg>
  )
}

function GearIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="2.2" />
      <path d="M8 1.8v1.6M8 12.6v1.6M14.2 8h-1.6M3.4 8H1.8M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1M12.4 12.4l-1.1-1.1M4.7 4.7 3.6 3.6" />
    </svg>
  )
}
