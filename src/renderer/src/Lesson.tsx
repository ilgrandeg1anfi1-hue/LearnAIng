// Interactive lessons (ADR 019): the steps the model chose, drawn by the app (text, charts, quizzes), and the mini-apps,
// each in its own sandboxed frame. A mini-app talks only through postMessage, checked against the fixed schema of
// src/shared/miniapp.ts here and again in main; what it reports (state, right/wrong) is saved with the lesson.
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import type { Message } from '../../preload'
import { toChart } from '../../shared/blocks'
import { isAppStep, nextLevel, outcomes, type Level, type QuizAnswer } from '../../shared/lesson'
import { toAppMessage, type AppMessage, type AppProgress, type InitMessage } from '../../shared/miniapp'
import { Chart, Exercise, Prose, type T } from './ui'

/** A person cannot check answers faster than this: quicker results from a mini-app are not saved (a looping app). */
const RESULT_GAP_MS = 300
/** Saved state is written at most this often; the last one always is. */
const STATE_GAP_MS = 500

type LessonProps = {
  message: Message
  t: T
  lang: 'it' | 'en'
  /** Stable (App's useCallback), like Prose's. */
  onAnswer: (messageId: number, block: number, choice: number) => void
  onReport: (messageId: number, step: number, report: AppMessage) => void
  /** The "next lesson" button, only under the chat's last answer. */
  onNext?: () => void
  disabled: boolean
}

export const LessonView = memo(function LessonView({ message, t, lang, onAnswer, onReport, onNext, disabled }: LessonProps) {
  const lesson = message.lesson!
  // Kept here as well as saved, so the score and the next level follow every answer at once.
  const [answers, setAnswers] = useState<QuizAnswer[]>(message.answers)
  const [progress, setProgress] = useState<AppProgress[]>(message.progress)
  const checks = outcomes(lesson, answers, progress)
  const next = nextLevel(lesson.level, checks)

  const answer = (block: number, choice: number) => {
    setAnswers((a) => [...a.filter((x) => x.block !== block), { block, choice }])
    onAnswer(message.id, block, choice)
  }
  // Stable: a mini-app's message listener is set up again only if this changes.
  const report = useCallback(
    (step: number, m: AppMessage) => {
      if (m.type === 'result') {
        setProgress((list) => {
          const p = list.find((x) => x.step === step) ?? { step, state: null, right: 0, wrong: 0 }
          return [...list.filter((x) => x.step !== step), { ...p, right: p.right + Number(m.correct), wrong: p.wrong + Number(!m.correct) }]
        })
      }
      onReport(message.id, step, m)
    },
    [message.id, onReport]
  )

  return (
    <section className="lesson" aria-labelledby={`lesson-${message.id}`}>
      <header>
        <p className="lesson-meta">
          {t('lesson.label')} · {t(`lesson.level.${lesson.level}`)}
        </p>
        <h3 id={`lesson-${message.id}`}>{lesson.title}</h3>
        {lesson.goal && (
          <p className="lesson-goal">
            <strong>{t('lesson.goal')}:</strong> {lesson.goal}
          </p>
        )}
      </header>
      <ol className="lesson-steps">
        {lesson.steps.map((s, i) => (
          <li key={i} className={`lesson-step ${s.kind}`}>
            <p className="lesson-kind">{t(`lesson.kind.${s.kind}`)}</p>
            {s.kind === 'quiz' ? (
              <Exercise
                exercise={{ question: s.question, choices: s.choices, hint: s.hint, solution: s.solution }}
                index={i}
                saved={answers.find((a) => a.block === i)?.choice}
                onAnswer={answer}
                disabled={false}
                t={t}
                label={s.title || t('lesson.kind.quiz')}
              />
            ) : isAppStep(s) ? (
              <AppStep
                title={s.title}
                text={s.text}
                messageId={message.id}
                step={i}
                level={lesson.level}
                lang={lang}
                state={message.progress.find((p) => p.step === i)?.state ?? null}
                onReport={report}
                t={t}
              />
            ) : (
              <>
                {s.title && <h3>{s.title}</h3>}
                {s.text && <Prose content={s.text} t={t} />}
                {s.kind === 'chart' && <LessonChart chart={s.chart} t={t} />}
              </>
            )}
          </li>
        ))}
      </ol>
      {lesson.missing > 0 && <p className="warning">{t('lesson.missing', { n: String(lesson.missing) })}</p>}
      <footer className="lesson-score" role="status">
        <p>{checks.length ? t('lesson.score', { right: String(checks.filter(Boolean).length), total: String(checks.length) }) : t('lesson.noScore')}</p>
        <p>{t('lesson.nextLevel', { level: t(`lesson.level.${next}`) })}</p>
        {onNext && (
          <button type="button" className="primary" disabled={disabled} onClick={onNext}>
            {t('lesson.next')}
          </button>
        )}
      </footer>
    </section>
  )
})

/** A chart step: validated again like a ```chart block (it was in main too); a broken one is just not drawn. */
function LessonChart({ chart, t }: { chart: unknown; t: T }) {
  const spec = toChart(JSON.stringify(chart))
  return spec ? <Chart chart={spec} t={t} /> : null
}

/** An interactive step: its theory and its mini-app, each of which can be hidden to switch between them. */
function AppStep({ title, text, messageId, step, level, lang, state, onReport, t }: {
  title: string
  text: string
  messageId: number
  step: number
  level: Level
  lang: 'it' | 'en'
  state: string | null
  onReport: (step: number, m: AppMessage) => void
  t: T
}) {
  const [theory, setTheory] = useState(true)
  const [activity, setActivity] = useState(true)
  return (
    <>
      <h3>{title}</h3>
      {text && (
        <div className="lesson-toggle" role="group" aria-label={t('lesson.view')}>
          <button type="button" aria-pressed={theory} onClick={() => setTheory(!theory || !activity)}>
            {t('lesson.theory')}
          </button>
          <button type="button" aria-pressed={activity} onClick={() => setActivity(!activity || !theory)}>
            {t('lesson.activity')}
          </button>
        </div>
      )}
      {text && (
        <div hidden={!theory}>
          <Prose content={text} t={t} />
        </div>
      )}
      {/* Hidden, not removed: the mini-app keeps what the student was doing. */}
      <div hidden={!activity}>
        <MiniApp messageId={messageId} step={step} title={title} level={level} lang={lang} state={state} onReport={onReport} t={t} />
      </div>
    </>
  )
}

/**
 * One mini-app: <iframe sandbox="allow-scripts"> without allow-same-origin (opaque origin: no parent DOM, no storage,
 * no cookies), served by learnaing-app:// with a CSP that blocks every connection. Messages count only from this
 * frame's own window and only in the fixed shapes; the app answers "ready" with its saved state.
 */
function MiniApp({ messageId, step, title, level, lang, state, onReport, t }: {
  messageId: number
  step: number
  title: string
  level: Level
  lang: 'it' | 'en'
  state: string | null
  onReport: (step: number, m: AppMessage) => void
  t: T
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(360)
  /** The latest state, given back if the app reloads; the latest report times, to throttle a runaway app. */
  const latest = useRef<{ state: string | null; result: number; saved: number; timer: number; unsaved: AppMessage | null }>({ state, result: 0, saved: 0, timer: 0, unsaved: null })
  useEffect(() => {
    const own = latest.current
    const save = () => {
      if (!own.unsaved) return
      own.saved = Date.now()
      onReport(step, own.unsaved)
      own.unsaved = null
    }
    const onMessage = (e: MessageEvent) => {
      const win = frame.current?.contentWindow
      // Only this frame's window, which has an opaque origin ("null") since the sandbox has no allow-same-origin.
      if (!win || e.source !== win || e.origin !== 'null') return
      const m = toAppMessage(e.data)
      if (!m) return
      if (m.type === 'ready') {
        const init: InitMessage = { v: 1, type: 'init', state: own.state, level, lang }
        win.postMessage(init, '*') // an opaque origin can only be addressed as '*'
      } else if (m.type === 'resize') setHeight(m.height)
      else if (m.type === 'result') {
        const now = Date.now()
        if (now - own.result < RESULT_GAP_MS) return
        own.result = now
        onReport(step, m)
      } else {
        own.state = m.state
        own.unsaved = m
        // Trailing throttle: the last state of a burst is always saved.
        window.clearTimeout(own.timer)
        own.timer = window.setTimeout(save, Math.max(0, STATE_GAP_MS - (Date.now() - own.saved)))
      }
    }
    window.addEventListener('message', onMessage)
    return () => {
      window.removeEventListener('message', onMessage)
      window.clearTimeout(own.timer)
      save() // leaving the chat right after a change still keeps it
    }
  }, [step, level, lang, onReport])
  return (
    <iframe
      ref={frame}
      className="miniapp"
      title={t('lesson.frame', { title })}
      src={`learnaing-app://lesson/${messageId}/${step}`}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      height={height}
    />
  )
}
