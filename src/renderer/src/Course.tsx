// Study courses (ADR 015): creating one, and its page (progress, resume, outline with states and gaps, notes).
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import type { CourseDetail, Note, Unit } from '../../preload'
import { nextUnit, topicsInOrder } from '../../shared/study'
import { PencilIcon, PlusIcon, Prose, TrashIcon, type T } from './ui'

const TITLE_MAX = 200
const GOAL_MAX = 20_000

/** Subject and goal; the model writes the outline (can take a while: the form stays, busy, until it is done). */
export function NewCourse({ t, onCreated, onError }: { t: T; onCreated: (course: CourseDetail) => void; onError: (e: unknown) => void }) {
  const [title, setTitle] = useState('')
  const [goal, setGoal] = useState('')
  const [busy, setBusy] = useState(false)

  async function create(e: FormEvent) {
    e.preventDefault()
    if (!title.trim() || busy) return
    setBusy(true)
    try {
      onCreated(await window.api.createCourse(title.trim(), goal))
    } catch (err) {
      onError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="course-page" aria-label={t('course.new')}>
      <form className="column new-course" onSubmit={create} aria-busy={busy}>
        <h1>{t('course.new')}</h1>
        <label>
          {t('course.titleLabel')}
          <input value={title} maxLength={TITLE_MAX} autoFocus placeholder={t('course.titlePlaceholder')} onChange={(e) => setTitle(e.target.value)} disabled={busy} />
        </label>
        <label>
          {t('course.goalLabel')}
          <textarea value={goal} maxLength={GOAL_MAX} rows={8} onChange={(e) => setGoal(e.target.value)} disabled={busy} aria-describedby="goal-hint" />
        </label>
        <p id="goal-hint" className="hint">
          {t('course.goalHint')}
        </p>
        <div className="actions">
          <button type="submit" className="primary" disabled={!title.trim() || busy}>
            {t('course.create')}
          </button>
          {busy && (
            <p className="progress" role="status">
              {t('course.creating')}
            </p>
          )}
        </div>
      </form>
    </section>
  )
}

type Props = {
  courseId: number
  t: T
  /** Opens a topic's chat. */
  onOpenTopic: (unit: Unit, detail: CourseDetail) => void
  onDeleted: () => void
  /** Something the sidebar shows changed (title list, progress). */
  onChanged: () => void
  onError: (e: unknown) => void
}

type NoteDraft = { id: number | null; title: string; content: string; unitId: number | null }

export function CourseView({ courseId, t, onOpenTopic, onDeleted, onChanged, onError }: Props) {
  const [detail, setDetail] = useState<CourseDetail | null>(null)
  /** Unit being renamed, unit (or 'course') whose deletion is being confirmed, chapter (or 'chapter') getting a new unit. */
  const [renaming, setRenaming] = useState<{ id: number; title: string } | null>(null)
  const [confirming, setConfirming] = useState<number | 'course' | null>(null)
  const [adding, setAdding] = useState<{ parent: number | null; title: string } | null>(null)
  const [note, setNote] = useState<NoteDraft | null>(null)
  const [confirmingNote, setConfirmingNote] = useState<number | null>(null)
  const ignoreBlur = useRef(false)
  // The button that opened an inline form or confirmation (data-opener) gets focus back when it closes, as in App.tsx.
  const opener = useRef<string | null>(null)
  useEffect(() => {
    if (confirming !== null || adding || note || confirmingNote !== null || !opener.current) return
    const key = opener.current
    opener.current = null
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-opener="${key}"]`)?.focus())
  }, [confirming, adding, note, confirmingNote])

  async function load() {
    try {
      setDetail(await window.api.getCourse(courseId))
    } catch (e) {
      onError(e)
    }
  }

  // Mounted once per course (key in App.tsx): another course starts from a clean state.
  useEffect(() => {
    window.api.getCourse(courseId).then(setDetail, onError)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loaded once per mount
  }, [])

  /** Runs a change, then reloads the course and tells the sidebar. */
  async function change(fn: () => Promise<unknown>) {
    try {
      await fn()
    } catch (e) {
      onError(e)
    }
    await load()
    onChanged()
  }

  if (!detail) return <section className="course-page" aria-busy="true" />
  const { course, units, notes } = detail
  const chapters = units.filter((u) => u.parent_id === null)
  const topics = topicsInOrder(units)
  const next = nextUnit(units)
  const titleOf = (id: number | null) => units.find((u) => u.id === id)?.title

  function onRenameKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter' && e.key !== 'Escape') return
    e.preventDefault()
    ignoreBlur.current = true
    if (e.key === 'Enter') void saveRename()
    else setRenaming(null)
  }

  async function saveRename() {
    if (!renaming) return
    const { id, title } = renaming
    setRenaming(null)
    if (title.trim() && title.trim() !== titleOf(id)) await change(() => window.api.renameUnit(id, title.trim()))
  }

  async function saveAdd(e: FormEvent) {
    e.preventDefault()
    if (!adding?.title.trim()) return setAdding(null)
    const { parent, title } = adding
    setAdding(null)
    await change(() => window.api.addUnit(course.id, parent, title.trim()))
  }

  async function saveNote(e: FormEvent) {
    e.preventDefault()
    if (!note || !note.title.trim() || !note.content.trim()) return
    const { id, title, content, unitId } = note
    setNote(null)
    await change(() => (id === null ? window.api.addNote(course.id, unitId, title.trim(), content) : window.api.updateNote(id, title.trim(), content)))
  }

  /** Title, or its rename field; then rename and delete (asks first). */
  const unitControls = (u: Unit, label: 'course.deleteUnitAsk') =>
    confirming === u.id ? (
      <div className="confirm-delete" role="group" aria-label={`${t(label)} ${u.title}`} onKeyDown={(e) => e.key === 'Escape' && setConfirming(null)}>
        <p>{t(label)}</p>
        <button autoFocus onClick={() => setConfirming(null)}>
          {t('common.cancel')}
        </button>
        <button className="destructive" onClick={() => (setConfirming(null), change(() => window.api.deleteUnit(u.id)))}>
          {t('course.delete')}
        </button>
      </div>
    ) : (
      <span className="row-actions">
        <button
          className="icon"
          aria-label={`${t('course.rename')}: ${u.title}`}
          title={t('course.rename')}
          onClick={() => {
            ignoreBlur.current = false
            setRenaming({ id: u.id, title: u.title })
          }}
        >
          <PencilIcon />
        </button>
        <button className="icon" aria-label={`${t('course.delete')}: ${u.title}`} title={t('course.delete')} data-opener={`unit-${u.id}`} onClick={() => setConfirming(u.id)}>
          <TrashIcon />
        </button>
      </span>
    )

  const renameField = (u: Unit) => (
    <input
      aria-label={t('course.renameLabel')}
      value={renaming?.title ?? ''}
      maxLength={TITLE_MAX}
      autoFocus
      onChange={(e) => setRenaming({ id: u.id, title: e.target.value })}
      onKeyDown={onRenameKey}
      onBlur={() => {
        if (!ignoreBlur.current) void saveRename()
      }}
    />
  )

  const addForm = (parent: number | null, label: string) => (
    <form className="add-unit" onSubmit={saveAdd}>
      <input
        aria-label={label}
        value={adding?.title ?? ''}
        maxLength={TITLE_MAX}
        autoFocus
        onChange={(e) => setAdding({ parent, title: e.target.value })}
        onKeyDown={(e) => e.key === 'Escape' && setAdding(null)}
      />
      <button type="submit" disabled={!adding?.title.trim()}>
        {t('course.save')}
      </button>
      <button type="button" onClick={() => setAdding(null)}>
        {t('common.cancel')}
      </button>
    </form>
  )

  const noteForm = (
    <form className="note-editor" onSubmit={saveNote} onKeyDown={(e) => e.key === 'Escape' && setNote(null)}>
      <label>
        {t('course.noteTitle')}
        <input value={note?.title ?? ''} maxLength={TITLE_MAX} autoFocus onChange={(e) => setNote((n) => n && { ...n, title: e.target.value })} />
      </label>
      <label>
        {t('course.noteContent')}
        <textarea value={note?.content ?? ''} rows={8} onChange={(e) => setNote((n) => n && { ...n, content: e.target.value })} />
      </label>
      <div className="actions">
        <button type="submit" className="primary" disabled={!note?.title.trim() || !note?.content.trim()}>
          {t('course.save')}
        </button>
        <button type="button" onClick={() => setNote(null)}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  )

  return (
    <section
      className="course-page"
      aria-label={course.title}
      onClickCapture={(e) => (opener.current = (e.target as Element).closest('[data-opener]')?.getAttribute('data-opener') ?? opener.current)}
    >
      <div className="column">
        <header className="course-head">
          <h1>{course.title}</h1>
          <p className="course-progress">
            {t('course.progress', { understood: String(course.understood), topics: String(course.topics) })}
            {course.review > 0 && <span className="review-count"> · {t('course.toReview', { count: String(course.review) })}</span>}
          </p>
          <progress value={course.understood} max={Math.max(course.topics, 1)} aria-label={t('course.progress', { understood: String(course.understood), topics: String(course.topics) })} />
          <div className="actions">
            {next ? (
              <button className="primary" onClick={() => onOpenTopic(next, detail)}>
                {t('course.resume', { title: next.title })}
              </button>
            ) : (
              topics.length > 0 && <p>{t('course.allDone')}</p>
            )}
            {confirming === 'course' ? (
              <div className="confirm-delete" role="group" aria-label={t('course.deleteCourseAsk')} onKeyDown={(e) => e.key === 'Escape' && setConfirming(null)}>
                <p>{t('course.deleteCourseAsk')}</p>
                <button autoFocus onClick={() => setConfirming(null)}>
                  {t('common.cancel')}
                </button>
                <button
                  className="destructive"
                  onClick={async () => {
                    setConfirming(null)
                    try {
                      await window.api.deleteCourse(course.id)
                      onDeleted()
                    } catch (e) {
                      onError(e)
                    }
                  }}
                >
                  {t('course.deleteCourse')}
                </button>
              </div>
            ) : (
              <button className="quiet" data-opener="course" onClick={() => setConfirming('course')}>
                {t('course.deleteCourse')}
              </button>
            )}
          </div>
          {course.goal && (
            <details className="goal">
              <summary>{t('course.goal')}</summary>
              <p>{course.goal}</p>
            </details>
          )}
        </header>

        <h2>{t('course.outline')}</h2>
        <ol className="outline">
          {chapters.map((c) => (
            <li key={c.id} className="chapter">
              <div className="unit-row">
                {renaming?.id === c.id ? renameField(c) : <h3>{c.title}</h3>}
                {renaming?.id !== c.id && unitControls(c, 'course.deleteUnitAsk')}
              </div>
              {c.summary && <p className="summary">{c.summary}</p>}
              <ol>
                {topics
                  .filter((u) => u.parent_id === c.id)
                  .map((u) => (
                    <li key={u.id} className={`topic ${u.status}`}>
                      <div className="unit-row">
                        {renaming?.id === u.id ? (
                          renameField(u)
                        ) : (
                          <button className="open-topic" onClick={() => onOpenTopic(u, detail)}>
                            <span className="title">{u.title}</span>
                            <span className={`status ${u.status}`}>{t(`course.status.${u.status}`)}</span>
                          </button>
                        )}
                        {renaming?.id !== u.id && unitControls(u, 'course.deleteUnitAsk')}
                      </div>
                      {u.summary && <p className="summary">{u.summary}</p>}
                      {u.status === 'review' && u.gaps.trim() && (
                        <ul className="gaps" aria-label={t('course.gaps')}>
                          {u.gaps.split('\n').filter(Boolean).map((g) => (
                            <li key={g}>{g}</li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                <li className="add">
                  {adding?.parent === c.id ? (
                    addForm(c.id, t('course.newTopicLabel', { chapter: c.title }))
                  ) : (
                    <button className="quiet" data-opener={`add-${c.id}`} onClick={() => setAdding({ parent: c.id, title: '' })}>
                      <PlusIcon />
                      {t('course.addTopic')}
                    </button>
                  )}
                </li>
              </ol>
            </li>
          ))}
          <li className="add">
            {adding && adding.parent === null ? (
              addForm(null, t('course.newChapterLabel'))
            ) : (
              <button className="quiet" data-opener="add" onClick={() => setAdding({ parent: null, title: '' })}>
                <PlusIcon />
                {t('course.addChapter')}
              </button>
            )}
          </li>
        </ol>

        <h2>{t('course.notes')}</h2>
        {note?.id === null ? (
          noteForm
        ) : (
          <button className="quiet" data-opener="note" onClick={() => setNote({ id: null, title: '', content: '', unitId: null })}>
            <PlusIcon />
            {t('course.newNote')}
          </button>
        )}
        {notes.length === 0 && note?.id !== null && <p className="muted">{t('course.noNotes')}</p>}
        <ul className="notes">
          {notes.map((n: Note) => (
            <li key={n.id}>
              {note?.id === n.id ? (
                noteForm
              ) : (
                <article className="note">
                  <header>
                    <h3>{n.title}</h3>
                    <span className="muted">{titleOf(n.unit_id) ?? t('course.wholeCourse')}</span>
                    {confirmingNote === n.id ? (
                      <span className="confirm-delete" role="group" aria-label={`${t('course.delete')}: ${n.title}`}>
                        <button autoFocus onClick={() => setConfirmingNote(null)} onKeyDown={(e) => e.key === 'Escape' && setConfirmingNote(null)}>
                          {t('common.cancel')}
                        </button>
                        <button className="destructive" onClick={() => (setConfirmingNote(null), change(() => window.api.deleteNote(n.id)))}>
                          {t('course.delete')}
                        </button>
                      </span>
                    ) : (
                      <span className="row-actions">
                        <button
                          className="icon"
                          aria-label={`${t('course.edit')}: ${n.title}`}
                          title={t('course.edit')}
                          onClick={() => setNote({ id: n.id, title: n.title, content: n.content, unitId: n.unit_id })}
                        >
                          <PencilIcon />
                        </button>
                        <button className="icon" aria-label={`${t('course.delete')}: ${n.title}`} title={t('course.delete')} data-opener={`note-delete-${n.id}`} onClick={() => setConfirmingNote(n.id)}>
                          <TrashIcon />
                        </button>
                      </span>
                    )}
                  </header>
                  <Prose content={n.content} t={t} />
                </article>
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
