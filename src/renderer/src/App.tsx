import { memo, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { Chat, Message, Model, Settings } from '../../preload'
import { translate, type Key } from '../../shared/i18n'
import { route } from '../../shared/router'
import { renderMarkdown } from './markdown'
import SettingsView from './Settings'
import icon from '../../../build/icon.svg'

// Memoized: every streamed delta or keystroke re-renders App, and re-parsing the whole thread each time made long chats lag.
const Prose = memo(function Prose({ content }: { content: string }) {
  return <div className="prose" dangerouslySetInnerHTML={{ __html: renderMarkdown(content) }} />
})

type Prefs = Required<Settings>
const themes = ['system', 'light', 'dark'] as const
// Language names stay in their own language whatever the UI language is.
const languages = { it: 'Italiano', en: 'English' } as const

/** Sidebar title for a new chat: first line of the first message, cut on code points. */
const titleOf = (text: string) => [...text.split('\n')[0].trim()].slice(0, 80).join('')
// Electron wraps errors from main as "Error invoking remote method '<channel>': Error: <message>".
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, '')

export default function App() {
  const [version, setVersion] = useState('')
  const [prefs, setPrefs] = useState<Prefs | null>(null)
  const [chats, setChats] = useState<Chat[]>([])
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
  /** Exchange being generated, shown live until both messages are saved. */
  const [pending, setPending] = useState<{ chatId: number; question: string; answer: string } | null>(null)
  /** Announced to screen readers when a reply completes (not the streaming text, which would be too chatty). */
  const [announcement, setAnnouncement] = useState('')
  const composer = useRef<HTMLTextAreaElement>(null)
  const end = useRef<HTMLDivElement>(null)
  /** Deltas received since the last frame, flushed to `pending` at most once per frame. */
  const deltas = useRef<{ chatId: number; text: string } | null>(null)
  const frame = useRef(0)
  /** Sequence of the latest openChat call: a slower earlier load must not overwrite the thread. */
  const openSeq = useRef(0)
  /** Set when Enter/Escape already closed the rename input, so the blur that follows does not save again. */
  const ignoreBlur = useRef(false)

  const fail = (e: unknown) => setError(errorText(e))

  useEffect(() => {
    const onError = (e: unknown) => setError(errorText(e))
    window.api.getVersion().then(setVersion, onError)
    window.api.getSettings().then(setPrefs, onError)
    window.api.listChats().then(setChats, onError)
  }, [])

  // Settings may have changed the registry: reload it whenever the chat view comes back (and at startup).
  useEffect(() => {
    if (!settingsOpen) window.api.listModels().then(setModels, (e: unknown) => setError(errorText(e)))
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
    return () => {
      off()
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
    end.current?.scrollIntoView({ block: 'end' })
  }, [messages, pending])

  if (!prefs) return null
  const t = (key: Key, vars?: Record<string, string>) => translate(prefs.language, key, vars)
  const enabled = models.filter((m) => m.enabled)
  const auto = route(enabled, 'chat')
  /** The model the next message goes to: the one picked by hand, else the automatic choice. */
  const ready = enabled.find((m) => m.id === modelId) ?? auto
  const live = pending?.chatId === currentId ? pending : null

  /** Puts focus back on a row button once its inline control has closed (after the rerender, hence rAF). */
  function focusRowButton(id: number, action: 'rename' | 'delete') {
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`[data-chat="${id}"][data-action="${action}"]`)?.focus())
  }

  function cancelDelete(id: number) {
    setDeleting(null)
    focusRowButton(id, 'delete')
  }

  async function openChat(id: number | null) {
    const seq = ++openSeq.current
    setEditing(null)
    setDeleting(null)
    setSettingsOpen(false)
    setCurrentId(id)
    setModelId(chats.find((c) => c.id === id)?.model_id ?? null)
    try {
      const list = id === null ? [] : await window.api.listMessages(id)
      if (seq === openSeq.current) setMessages(list)
    } catch (e) {
      if (seq === openSeq.current) fail(e)
    }
    composer.current?.focus()
  }

  async function send() {
    const text = draft.trim()
    if (!text || sending || !ready) return
    setSending(true)
    setDraft('')
    try {
      let id = currentId
      if (id === null) {
        id = (await window.api.createChat(titleOf(text))).id
        setCurrentId(id)
        if (modelId !== null) await window.api.setChatModel(id, modelId)
      }
      setPending({ chatId: id, question: text, answer: '' })
      const pair = await window.api.sendMessage(id, text)
      if (pair) {
        setMessages((m) => [...m, ...pair])
        setAnnouncement(t('chat.replyDone'))
        setTimeout(() => setAnnouncement(''), 2000) // cleared so the next completion is announced again
      } else setDraft((d) => d || text) // stopped before any text: nothing was saved
      setPending(null)
    } catch (e) {
      setPending(null)
      setDraft((d) => d || text) // a failed send keeps the text
      fail(e)
    } finally {
      setSending(false)
      // The submit button was swapped for the stop button, which took the focus with it.
      if (document.activeElement === document.body) composer.current?.focus()
      window.api.listChats().then(setChats, fail)
      window.api.listModels().then(setModels, fail) // the reply updated the model's check
    }
  }

  function stop() {
    if (pending) window.api.cancelMessage(pending.chatId).catch(fail)
  }

  async function chooseModel(value: string) {
    const id = value === '' ? null : Number(value)
    setModelId(id)
    if (currentId === null) return
    try {
      await window.api.setChatModel(currentId, id)
      setChats(await window.api.listChats())
    } catch (e) {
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

  async function updatePref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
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

        <nav className="history" aria-label={t('chat.history')}>
          {chats.length === 0 && <p className="muted">{t('chat.none')}</p>}
          <ul>
            {chats.map((c) => (
              <li key={c.id} className={deleting === c.id ? 'confirming' : c.id === currentId ? 'active' : undefined}>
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
                      aria-current={c.id === currentId ? 'page' : undefined}
                      onClick={() => openChat(c.id)}
                      disabled={sending}
                    >
                      <span>{c.title}</span>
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
            <button onClick={() => setError('')}>{t('error.dismiss')}</button>
          </div>
        )}

        {settingsOpen ? (
          <SettingsView t={t} onClose={() => setSettingsOpen(false)} onError={fail} />
        ) : (
          <>
            <p className="sr-only" aria-live="polite">
              {announcement}
            </p>
            <section className="thread" aria-label={t('chat.messages')}>
              <div className="column">
                {messages.length === 0 && !live ? (
                  <Welcome key={currentId ?? 'new'} titles={t('welcome.title')} subtitle={t('welcome.subtitle')} />
                ) : (
                  messages.map((m) =>
                    m.role === 'user' ? (
                      <article key={m.id} className="message user">
                        <h2 className="sr-only">{t('role.user')}</h2>
                        <p className="bubble">{m.content}</p>
                      </article>
                    ) : (
                      <article key={m.id} className="message assistant">
                        <h2 className="sr-only">{t('role.assistant')}</h2>
                        <Prose content={m.content} />
                      </article>
                    )
                  )
                )}
                {live && (
                  <>
                    <article className="message user">
                      <h2 className="sr-only">{t('role.user')}</h2>
                      <p className="bubble">{live.question}</p>
                    </article>
                    <article className="message assistant" aria-busy="true">
                      <h2 className="sr-only">{t('role.assistant')}</h2>
                      {live.answer ? (
                        <Prose content={live.answer} />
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

            <form
              className="composer"
              onSubmit={(e) => {
                e.preventDefault()
                void send()
              }}
            >
              <div className="field">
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
                    {enabled.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} · {m.provider}
                        {m.check_error !== null && ` (${t('models.failed')})`}
                      </option>
                    ))}
                  </select>
                )}
                {ready ? (
                  <p className="hint">{t('composer.hint')}</p>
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

function PlusIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 3v10M3 8h10" />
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

function PencilIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M10.5 2.5l3 3L6 13H3v-3z" />
    </svg>
  )
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5" />
    </svg>
  )
}
