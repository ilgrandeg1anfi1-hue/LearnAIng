// Conoscenza Ultra (ADR 018): the limits and estimate confirmed before a run, and the panel of a run at work or
// interrupted (iteration, budgets spent, sources collected, gaps still open).
import { useState, type ReactNode } from 'react'
import type { UltraView } from '../../preload'
import { estimate, isUltraLimits, ULTRA_BOUNDS, usd, type Price, type UltraLimits } from '../../shared/ultra'
import type { T } from './ui'

const fields = Object.keys(ULTRA_BOUNDS) as (keyof UltraLimits)[]

/** The limits of the next run, editable, with what it is likely to spend. `onStart` gets valid limits only. */
export function UltraConfirm({ initial, price, lang, t, onStart, onCancel }: { initial: UltraLimits; price: Price | null; lang: string; t: T; onStart: (l: UltraLimits) => void; onCancel: () => void }) {
  // Kept as typed, so a field can be cleared while editing; the run starts only from valid numbers.
  const [raw, setRaw] = useState<Record<keyof UltraLimits, string>>(() => Object.fromEntries(fields.map((k) => [k, String(initial[k])])) as Record<keyof UltraLimits, string>)
  const limits = Object.fromEntries(fields.map((k) => [k, raw[k].trim() === '' ? Number.NaN : Number(raw[k])])) as UltraLimits
  const valid = isUltraLimits(limits)
  const e = valid ? estimate(limits, price) : null
  return (
    <form
      className="ultra"
      aria-label={t('ultra.confirm')}
      onSubmit={(ev) => {
        ev.preventDefault()
        if (valid) onStart(limits)
      }}
      onKeyDown={(ev) => ev.key === 'Escape' && onCancel()}
    >
      <h3>{t('ultra.confirm')}</h3>
      <div className="ultra-limits">
        {fields.map((k) => (
          <label key={k}>
            {t(`ultra.limit.${k}`)}
            <input
              type="number"
              inputMode={k === 'cost' ? 'decimal' : 'numeric'}
              min={ULTRA_BOUNDS[k].min}
              max={ULTRA_BOUNDS[k].max}
              step={k === 'cost' ? 0.01 : 1}
              value={raw[k]}
              autoFocus={k === 'iterations'}
              onChange={(ev) => setRaw((r) => ({ ...r, [k]: ev.target.value }))}
            />
          </label>
        ))}
      </div>
      {e && (
        <p role="status">
          {t('ultra.estimate', {
            tokens: e.tokens.toLocaleString(lang),
            cost: e.micros === null ? t('ultra.costUnknown') : usd(e.micros, lang),
            minutes: String(Math.max(1, Math.round(e.seconds / 60))),
            calls: String(e.calls)
          })}
        </p>
      )}
      <p className="hint">{t('ultra.estimateNote')}</p>
      <div className="study">
        <button type="submit" className="primary" disabled={!valid}>
          {t('ultra.start')}
        </button>
        <button type="button" onClick={onCancel}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  )
}

/** A run's progress: the stage of its current iteration, every budget against its limit, sources and open gaps. */
export function UltraPanel({ view, costKnown, lang, t, actions }: { view: UltraView; costKnown: boolean; lang: string; t: T; actions?: ReactNode }) {
  const { limits, used } = view
  const n = (v: number) => v.toLocaleString(lang)
  const minutes = (ms: number) => t('ultra.minutes', { n: String(Math.round(ms / 6_000) / 10) })
  const budgets = [
    { key: 'tokens', value: used.tokens, max: limits.tokens, text: `${n(used.tokens)} / ${n(limits.tokens)}` },
    { key: 'cost', value: used.micros, max: limits.cost * 1e6, text: costKnown ? `${usd(used.micros, lang)} / ${usd(limits.cost * 1e6, lang)}` : `— / ${usd(limits.cost * 1e6, lang)}` },
    { key: 'sources', value: view.sources.length, max: limits.sources, text: `${view.sources.length} / ${limits.sources}` },
    { key: 'time', value: used.ms, max: limits.minutes * 60_000, text: `${minutes(used.ms)} / ${minutes(limits.minutes * 60_000)}` }
  ] as const
  return (
    <section className="ultra" aria-label={t('ultra.panel')}>
      {view.status === 'interrupted' ? (
        <p>{t('ultra.interrupted', { n: String(view.iteration) })}</p>
      ) : (
        <p className="progress" role="status">
          {t('ultra.iteration', { n: String(Math.min(view.iteration, limits.iterations)), limit: String(limits.iterations) })}
          {view.stage && ` · ${t(`ultra.stage.${view.stage}`)}`}
        </p>
      )}
      {view.error && <p className="warning">{t('ultra.error', { error: view.error })}</p>}
      <dl className="ultra-budgets">
        {budgets.map((b) => (
          <div key={b.key}>
            <dt>{t(`ultra.budget.${b.key}`)}</dt>
            <dd>
              <meter min={0} max={b.max} value={Math.min(b.value, b.max)} aria-label={t(`ultra.budget.${b.key}`)} />
              <span>{b.text}</span>
            </dd>
          </div>
        ))}
      </dl>
      {view.gaps.length > 0 && (
        <>
          <h3>{t('ultra.openGaps')}</h3>
          <ul>
            {view.gaps.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        </>
      )}
      {view.sources.length > 0 && (
        <details>
          <summary>{t('ultra.collected', { count: String(view.sources.length) })}</summary>
          <ol>
            {view.sources.map((s) => (
              <li key={s.url}>
                <a href={s.url} target="_blank" rel="noreferrer">
                  {s.title || s.url}
                </a>
              </li>
            ))}
          </ol>
        </details>
      )}
      {actions && <div className="study">{actions}</div>}
    </section>
  )
}
