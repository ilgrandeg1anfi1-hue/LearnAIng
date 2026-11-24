// Pieces shared by the chat (App.tsx) and the course view (Course.tsx).
import { memo, useEffect, useId, useMemo, useRef, useState, type PointerEvent } from 'react'
import type { Citation, ExerciseAnswer } from '../../preload'
import type { Key } from '../../shared/i18n'
import { stripThinking } from '../../shared/reply'
import { breakJumps, sample, segments, ticks, tickFormat, yRange, type Chart as ChartSpec, type Exercise as ExerciseSpec } from '../../shared/blocks'
import { renderMarkdown } from './markdown'

export type T = (key: Key, vars?: Record<string, string>) => string

type ProseProps = {
  content: string
  /** Stable across renders (App's useCallback): Prose is memoized. */
  t: T
  citations?: Citation[]
  /** Name of the [n] buttons, with "{n}" left in for renderMarkdown to fill. */
  citeLabel?: string
  /** Saved answers to the exercises of this answer, and where to save a new one (stable, like `t`); without it answers are not kept. */
  messageId?: number
  answers?: ExerciseAnswer[]
  onAnswer?: (messageId: number, block: number, choice: number) => void
  /** Still streaming: an unfinished chart or exercise shows a placeholder, exercises cannot be answered yet. */
  live?: boolean
}

// Memoized: every streamed delta or keystroke re-renders App, and re-parsing the whole thread each time made long chats lag.
// An answer is Markdown with optional ```chart and ```exercise blocks (ADR 016), drawn by the components below.
/** A model's name, with its provider only when another enabled model has the same name. */
export const modelLabel = (m: { name: string; provider: string }, enabled: { name: string }[]) =>
  enabled.filter((o) => o.name === m.name).length > 1 ? `${m.name} · ${m.provider}` : m.name

export const Prose = memo(function Prose({ content, t, citations = [], citeLabel, messageId, answers = [], onAnswer, live = false }: ProseProps) {
  const parts = useMemo(() => segments(stripThinking(content), live), [content, live])
  const cited = citations.map((c) => ({ n: c.n, source: c.document }))
  const markdown = (text: string, key?: number) => <div key={key} className="prose" dangerouslySetInnerHTML={{ __html: renderMarkdown(text, cited, citeLabel) }} />
  if (parts.every((p) => p.kind === 'markdown')) return markdown(parts.map((p) => p.kind === 'markdown' && p.text).join('\n'))
  return (
    <div className="rich">
      {parts.map((p, i) =>
        p.kind === 'markdown' ? (
          markdown(p.text, i)
        ) : p.kind === 'chart' ? (
          <Chart key={i} chart={p.chart} t={t} />
        ) : p.kind === 'exercise' ? (
          <Exercise
            key={i}
            exercise={p.exercise}
            index={p.index}
            saved={answers.find((a) => a.block === p.index)?.choice}
            onAnswer={messageId !== undefined && onAnswer ? (block, choice) => onAnswer(messageId, block, choice) : undefined}
            disabled={live}
            t={t}
          />
        ) : (
          <p key={i} className="progress" role="status">
            {t(p.block === 'chart' ? 'chart.pending' : 'exercise.pending')}
          </p>
        )
      )}
    </div>
  )
})

/** An id usable inside url(#…) and aria attributes (React's contain colons). */
const useSafeId = () => `x${useId().replace(/[^\w-]/g, '')}`

/**
 * One exercise: the question, the options (if multiple choice), a hint and the solution on request. Answering or showing
 * the solution is saved (`onAnswer`), so the exercise reopens as it was left.
 * shortcut: one attempt, no "try again"; add it (and keep every attempt) if students ask to retry.
 */
export function Exercise({
  exercise,
  index,
  saved,
  onAnswer,
  disabled,
  t,
  label
}: {
  exercise: ExerciseSpec
  index: number
  saved?: number
  onAnswer?: (block: number, choice: number) => void
  disabled: boolean
  t: T
  /** Heading, instead of "Exercise n" (a lesson's quiz step). */
  label?: string
}) {
  const [picked, setPicked] = useState<number | null>(saved !== undefined && saved >= 0 ? saved : null)
  /** The option checked, or -1 = solution shown without answering; undefined = still open. */
  const [done, setDone] = useState(saved)
  const [hint, setHint] = useState(false)
  const id = useSafeId()
  const right = exercise.choices.findIndex((c) => c.correct)
  const finish = (choice: number) => {
    setDone(choice)
    onAnswer?.(index, choice)
  }
  const html = (text: string, inline = false) => ({ __html: renderMarkdown(text, [], '{n}', inline) })
  return (
    <section className="exercise" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>{label ?? t('exercise.label', { n: String(index + 1) })}</h3>
      <div id={`${id}-question`} className="prose" dangerouslySetInnerHTML={html(exercise.question)} />
      {exercise.choices.length > 0 && (
        <div className="choices" role="radiogroup" aria-labelledby={`${id}-question`}>
          {exercise.choices.map((c, i) => (
            <label key={i} className={done === undefined ? undefined : i === right ? 'right' : i === done ? 'wrong' : undefined}>
              <input type="radio" name={id} checked={picked === i} onChange={() => setPicked(i)} disabled={disabled || done !== undefined} />
              <span dangerouslySetInnerHTML={html(c.text, true)} />
            </label>
          ))}
        </div>
      )}
      {done === undefined ? (
        <div className="exercise-actions">
          {exercise.choices.length > 0 && (
            <button type="button" className="primary" disabled={disabled || picked === null} onClick={() => picked !== null && finish(picked)}>
              {t('exercise.check')}
            </button>
          )}
          {exercise.hint && (
            <button type="button" aria-expanded={hint} onClick={() => setHint(!hint)}>
              {t('exercise.hint')}
            </button>
          )}
          <button type="button" disabled={disabled} onClick={() => finish(-1)}>
            {t('exercise.showSolution')}
          </button>
        </div>
      ) : (
        done >= 0 && (
          <>
            <p className={done === right ? 'verdict ok' : 'verdict wrong'} role="status">
              {t(done === right ? 'exercise.correct' : 'exercise.wrong')}
            </p>
            {/* Feedback on the error: why the option picked is wrong, the misconception behind it. */}
            {done !== right && exercise.choices[done]?.feedback && (
              <div className="exercise-why prose" dangerouslySetInnerHTML={html(t('exercise.why', { feedback: exercise.choices[done].feedback }))} />
            )}
          </>
        )
      )}
      {hint && done === undefined && <div className="exercise-hint prose" dangerouslySetInnerHTML={html(exercise.hint)} />}
      {done !== undefined && exercise.solution && (
        <div className="exercise-solution">
          <h4>{t('exercise.solution')}</h4>
          <div className="prose" dangerouslySetInnerHTML={html(exercise.solution)} />
        </div>
      )}
    </section>
  )
}

const HEIGHT = 260
const MARGIN = { top: 24, right: 16, bottom: 44, left: 52 }
/** Very steep curves are clamped before drawing: the clip path hides the rest, huge coordinates would only cost. */
const clampPx = (v: number) => Math.max(-1e4, Math.min(1e4, v))
const path = (points: [number, number][]) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${clampPx(y).toFixed(1)}`).join('')

/** A bar from the baseline `y0` to `y1` (pixels), its data end rounded by 4px. */
function bar(x: number, w: number, y0: number, y1: number) {
  const r = Math.min(4, w / 2, Math.abs(y1 - y0))
  const d = y1 < y0 ? r : -r
  return `M${x},${y0}V${y1 + d}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 + d}V${y0}Z`
}

/**
 * A chart drawn in SVG by the app (no library, no HTML from the model): function plots with optional sliders, line,
 * scatter and bar charts. Series take the categorical palette in fixed order (styles.css); with two or more a legend
 * names them, hovering reads values out, and the data is always available as a table.
 */
export function Chart({ chart, t }: { chart: ChartSpec; t: T }) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(640)
  // shortcut: slider positions are not saved (a reopened chart starts from the model's values), save them if asked for.
  const [params, setParams] = useState(() => Object.fromEntries(chart.type === 'function' ? chart.params.map((p) => [p.name, p.value]) : []))
  const [hover, setHover] = useState<number | null>(null)
  const id = useSafeId()
  // The y axis of a function chart stays put while a slider moves (else the curve would barely seem to change):
  // it covers the curves at the start values and at each slider's two ends.
  const functionRange = useMemo(() => {
    if (chart.type !== 'function') return undefined
    if (chart.range) return chart.range
    const start = Object.fromEntries(chart.params.map((p) => [p.name, p.value]))
    const cases = [start, ...chart.params.flatMap((p) => [{ ...start, [p.name]: p.min }, { ...start, [p.name]: p.max }])]
    return yRange(cases.flatMap((vars) => chart.functions.flatMap((f) => sample(f.f, chart.domain, vars, 200).flat().map((p) => p[1]))))
  }, [chart])
  useEffect(() => {
    const el = box.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.round(entry.contentRect.width))))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const locale = document.documentElement.lang || undefined
  const number = new Intl.NumberFormat(locale, { maximumSignificantDigits: 4 })
  const plot = { x0: MARGIN.left, x1: width - MARGIN.right, y0: MARGIN.top, y1: HEIGHT - MARGIN.bottom }

  // Data → series of points, in the chart's units.
  let xDomain: [number, number]
  let series: { label: string; runs: [number, number][][] }[] = []
  let bars: { labels: string[]; series: { label: string; values: number[] }[] } | null = null
  if (chart.type === 'function') {
    xDomain = chart.domain
    series = chart.functions.map((f) => ({ label: f.label, runs: sample(f.f, chart.domain, params) }))
  } else if (chart.type === 'bar') {
    xDomain = [0, chart.labels.length]
    bars = chart
  } else {
    series = chart.series.map((s) => ({ label: s.label, runs: [[...s.points].sort((a, b) => a[0] - b[0])] }))
    const xs = series.flatMap((s) => s.runs[0].map((p) => p[0]))
    xDomain = Math.min(...xs) === Math.max(...xs) ? [xs[0] - 1, xs[0] + 1] : [Math.min(...xs), Math.max(...xs)]
  }
  const ys = bars ? [0, ...bars.series.flatMap((s) => s.values)] : series.flatMap((s) => s.runs.flat().map((p) => p[1]))
  let range: [number, number] =
    functionRange ?? (bars ? [Math.min(...ys), Math.max(...ys)] : yRange([Math.min(...ys), Math.max(...ys)]))
  const yTicks = ticks(range[0], range[1])
  // Bars start at a round baseline and end on a round tick.
  if (bars) range = [Math.min(range[0], yTicks.values[0]), Math.max(range[1], yTicks.values.at(-1)!)]
  if (range[0] === range[1]) range = [range[0] - 1, range[1] + 1]
  const sx = (x: number) => plot.x0 + ((x - xDomain[0]) / (xDomain[1] - xDomain[0])) * (plot.x1 - plot.x0)
  const sy = (y: number) => plot.y1 - ((y - range[0]) / (range[1] - range[0])) * (plot.y1 - plot.y0)
  const yLabel = tickFormat(yTicks.values, yTicks.step, locale ?? 'en')
  const xTicks = bars ? null : ticks(xDomain[0], xDomain[1], Math.max(2, Math.floor((plot.x1 - plot.x0) / 90)))
  const xLabel = xTicks && tickFormat(xTicks.values, xTicks.step, locale ?? 'en')
  const runs = series.map((s) => breakJumps(s.runs, range))

  // Hover: the x under the pointer, and each series' value there (the nearest point for data).
  const readout =
    hover === null || bars
      ? null
      : chart.type === 'function'
        ? chart.functions.map((f) => ({ label: f.label, x: hover, y: f.f({ ...params, x: hover }) }))
        : series.map((s) => {
            const nearest = s.runs[0].reduce((a, b) => (Math.abs(b[0] - hover) < Math.abs(a[0] - hover) ? b : a))
            return { label: s.label, x: nearest[0], y: nearest[1] }
          })
  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const left = e.currentTarget.getBoundingClientRect().left
    const x = xDomain[0] + ((e.clientX - left) / (plot.x1 - plot.x0)) * (xDomain[1] - xDomain[0])
    setHover(Math.min(xDomain[1], Math.max(xDomain[0], x)))
  }
  const names = bars ? bars.series.map((s) => s.label) : series.map((s) => s.label)
  const band = bars ? (plot.x1 - plot.x0) / bars.labels.length : 0
  const barWidth = bars ? Math.max(2, Math.min(24, (band * 0.72 - (bars.series.length - 1) * 2) / bars.series.length)) : 0
  const short = (label: string) => {
    const max = Math.max(3, Math.floor(band / 7))
    return label.length > max ? `${label.slice(0, max - 1)}…` : label
  }

  return (
    <figure className="chart">
      {chart.title && <figcaption>{chart.title}</figcaption>}
      {names.length > 1 && (
        <ul className="chart-legend">
          {names.map((n, i) => (
            <li key={i}>
              <span className={`swatch s${i + 1}`} aria-hidden="true" />
              {n || `${i + 1}`}
            </li>
          ))}
        </ul>
      )}
      <div ref={box}>
        <svg viewBox={`0 0 ${width} ${HEIGHT}`} width={width} height={HEIGHT} role="img" aria-label={chart.title || t('chart.label')}>
          <defs>
            <clipPath id={`${id}-clip`}>
              <rect x={plot.x0} y={plot.y0} width={plot.x1 - plot.x0} height={plot.y1 - plot.y0} />
            </clipPath>
          </defs>
          <g className="grid">
            {yTicks.values.map((v) => (
              <line key={v} x1={plot.x0} x2={plot.x1} y1={sy(v)} y2={sy(v)} className={v === 0 ? 'zero' : undefined} />
            ))}
            {chart.type === 'function' && xDomain[0] < 0 && xDomain[1] > 0 && <line className="zero" x1={sx(0)} x2={sx(0)} y1={plot.y0} y2={plot.y1} />}
          </g>
          <g className="ticks">
            {yTicks.values.map((v) => (
              <text key={v} x={plot.x0 - 8} y={sy(v)} textAnchor="end" dominantBaseline="middle">
                {yLabel(v)}
              </text>
            ))}
            {xTicks?.values.map((v) => (
              <text key={v} x={sx(v)} y={plot.y1 + 18} textAnchor="middle">
                {xLabel!(v)}
              </text>
            ))}
            {bars?.labels.map((l, i) => (
              <text key={i} x={plot.x0 + band * (i + 0.5)} y={plot.y1 + 18} textAnchor="middle">
                <title>{l}</title>
                {short(l)}
              </text>
            ))}
            {chart.y && (
              <text className="axis-title" x={plot.x0} y={12}>
                {chart.y}
              </text>
            )}
            {chart.x && (
              <text className="axis-title" x={plot.x1} y={HEIGHT - 6} textAnchor="end">
                {chart.x}
              </text>
            )}
          </g>
          <g clipPath={`url(#${id}-clip)`}>
            {bars?.series.map((s, j) => (
              <g key={j} className={`series s${j + 1}`}>
                {s.values.map((v, i) => {
                  const x = plot.x0 + band * i + (band - (barWidth + 2) * bars!.series.length + 2) / 2 + (barWidth + 2) * j
                  return (
                    <path key={i} d={bar(x, barWidth, sy(0), sy(v))}>
                      <title>{`${bars!.labels[i]}${s.label ? ` · ${s.label}` : ''}: ${number.format(v)}`}</title>
                    </path>
                  )
                })}
              </g>
            ))}
            {runs.map((r, i) => (
              <g key={i} className={`series s${i + 1}`}>
                {chart.type === 'scatter'
                  ? r.flat().map(([x, y], k) => (
                      <circle key={k} cx={sx(x)} cy={sy(y)} r={4}>
                        <title>{`${series[i].label ? `${series[i].label}: ` : ''}(${number.format(x)}, ${number.format(y)})`}</title>
                      </circle>
                    ))
                  : r.map((run, k) => <path key={k} className="line" d={path(run.map(([x, y]) => [sx(x), sy(y)]))} />)}
              </g>
            ))}
            {readout && (
              <g className="crosshair">
                <line x1={sx(readout[0].x)} x2={sx(readout[0].x)} y1={plot.y0} y2={plot.y1} />
                {readout.map(
                  (p, i) =>
                    Number.isFinite(p.y) && (
                      <g key={i} className={`series s${i + 1}`}>
                        <circle cx={sx(p.x)} cy={clampPx(sy(p.y))} r={4} />
                      </g>
                    )
                )}
              </g>
            )}
          </g>
          {!bars && (
            <rect className="hit" x={plot.x0} y={plot.y0} width={plot.x1 - plot.x0} height={plot.y1 - plot.y0} onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
          )}
        </svg>
      </div>
      {!bars && (
        // Visual only: the same values are in the data table below.
        <p className="chart-readout" aria-hidden="true">
          {readout
            ? readout.map((p, i) => (
                <span key={i}>
                  {names.length > 1 && <span className={`swatch s${i + 1}`} />}
                  {p.label ? `${p.label}: ` : ''}
                  {chart.x || 'x'} = {number.format(p.x)}, {chart.y || 'y'} = {Number.isFinite(p.y) ? number.format(p.y) : '—'}
                </span>
              ))
            : ' '}
        </p>
      )}
      {chart.type === 'function' && chart.params.length > 0 && (
        <div className="chart-params">
          {chart.params.map((p) => (
            <label key={p.name}>
              <span>{p.name}</span>
              <input type="range" min={p.min} max={p.max} step={p.step} value={params[p.name]} onChange={(e) => setParams({ ...params, [p.name]: Number(e.target.value) })} />
              <output>{number.format(params[p.name])}</output>
            </label>
          ))}
        </div>
      )}
      <ChartTable chart={chart} params={params} t={t} format={number.format} />
    </figure>
  )
}

/** The chart's data as a table: the accessible view, and the exact numbers behind the picture. */
function ChartTable({ chart, params, t, format }: { chart: ChartSpec; params: Record<string, number>; t: T; format: (v: number) => string }) {
  const x = chart.x || 'x'
  const y = chart.y || 'y'
  let head: string[]
  let rows: string[][]
  if (chart.type === 'function') {
    const step = (chart.domain[1] - chart.domain[0]) / 10
    const xs = Array.from({ length: 11 }, (_, i) => chart.domain[0] + step * i)
    head = [x, ...chart.functions.map((f) => f.label)]
    rows = xs.map((v) => [format(v), ...chart.functions.map((f) => {
      const value = f.f({ ...params, x: v })
      return Number.isFinite(value) ? format(value) : '—'
    })])
  } else if (chart.type === 'bar') {
    head = ['', ...chart.series.map((s, i) => s.label || (chart.series.length > 1 ? String(i + 1) : y))]
    rows = chart.labels.map((l, i) => [l, ...chart.series.map((s) => format(s.values[i]))])
  } else {
    const many = chart.series.length > 1
    head = [...(many ? [''] : []), x, y]
    rows = chart.series.flatMap((s) => s.points.map(([a, b]) => [...(many ? [s.label] : []), format(a), format(b)]))
  }
  return (
    <details className="chart-data">
      <summary>{t('chart.data')}</summary>
      <table>
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (j === 0 ? <th key={j} scope="row">{c}</th> : <td key={j}>{c}</td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}

export function PlusIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 3v10M3 8h10" />
    </svg>
  )
}

export function PencilIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M10.5 2.5l3 3L6 13H3v-3z" />
    </svg>
  )
}

export function TrashIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5" />
    </svg>
  )
}

/** An open book: the study courses. */
export function BookIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 4.2C6.6 3 4.6 2.6 2 2.8v9.4c2.6-.2 4.6.2 6 1.4 1.4-1.2 3.4-1.6 6-1.4V2.8c-2.6-.2-4.6.2-6 1.4zM8 4.2v9.4" />
    </svg>
  )
}

export function CloseIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  )
}
