import { Fragment, memo, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type FormEvent } from 'react'
import type { Model, ModelMeta, Prefs, Provider, SearchEngine, SearchInput } from '../../preload'
import type { Key } from '../../shared/i18n'
import { isOldSearxngDefault, presets, searchPresets } from '../../shared/presets'
import { route, rules, type Phase } from '../../shared/router'
import { modelLabel } from './ui'

type T = (key: Key, vars?: Record<string, string>) => string
/** Runs a change, then reloads providers and models; errors go to the app's error bar. */
type Run = (action: () => Promise<unknown>) => Promise<void>
type Save = (m: Model, change: Partial<ModelMeta>) => Promise<void>
type Check = (ids: number[]) => Promise<void>

/** Checks run side by side, a few at a time: a gateway with hundreds of models must not get them all at once. */
const CHECK_PARALLEL = 4

/** Providers, keys and the model registry. Keys only go in: the list shows whether one is set, never its value. */
export default function Settings({ t, onClose, onError, onImported }: { t: T; onClose: () => void; onError: (e: unknown) => void; onImported: () => void }) {
  const [providers, setProviders] = useState<Provider[]>([])
  const [models, setModels] = useState<Model[]>([])
  const [engine, setEngine] = useState<SearchEngine | null | undefined>(undefined) // undefined = not loaded yet
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const pending = useRef(0) // actions in flight: busy stays on until the last one ends

  const reload = useCallback(
    () =>
      Promise.all([window.api.listProviders(), window.api.listModels(), window.api.getSearchEngine()]).then(([p, m, e]) => {
        setProviders(p)
        setModels(m)
        setEngine(e)
      }),
    []
  )

  const load = useEffectEvent(() => {
    reload().catch(onError)
  })
  // Block body: an effect must not return the promise (React would call it as cleanup).
  useEffect(() => {
    load()
  }, [])

  // Stable identity: model rows are memoized and must not re-render on every check result.
  const run: Run = useCallback(
    async (action) => {
      pending.current++
      setBusy(true)
      try {
        await action()
      } catch (e) {
        onError(e)
      } finally {
        await reload().catch(onError) // also after a failure: e.g. the provider was created but its models could not be listed
        if (--pending.current === 0) setBusy(false)
      }
    },
    [onError, reload]
  )

  const onModel = useCallback((m: Model) => setModels((all) => all.map((x) => (x.id === m.id ? m : x))), [])

  return (
    <section className="settings" aria-labelledby="settings-title">
      <div className="settings-column">
        <header className="settings-head">
          <h1 id="settings-title" tabIndex={-1}>
            {t('settings.title')}
          </h1>
          <button onClick={onClose}>{t('settings.back')}</button>
        </header>
        <p className="muted">{t('settings.keysNote')}</p>

        <div className="settings-bar">
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                const found = await window.api.discoverLocal()
                setNotice(found.length ? t('provider.discovered', { names: found.join(', ') }) : t('provider.noneFound'))
              })
            }
          >
            {t('provider.discover')}
          </button>
          <p role="status">{notice}</p>
        </div>

        {providers.length === 0 && <p className="muted">{t('provider.none')}</p>}
        {providers.map((p) => (
          <ProviderCard
            key={p.id}
            p={p}
            models={models.filter((m) => m.provider_id === p.id)}
            t={t}
            run={run}
            busy={busy}
            onModel={onModel}
            onError={onError}
          />
        ))}

        <AddProvider t={t} run={run} busy={busy} />

        {/* Remounted when the saved engine changes, so the form starts from it. */}
        {engine !== undefined && <SearchSettings key={`${engine?.kind}|${engine?.base_url}`} engine={engine} t={t} run={run} busy={busy} />}

        <RouteSettings models={models} t={t} run={run} busy={busy} />
        <DataSettings t={t} run={run} busy={busy} onImported={onImported} />
      </div>
    </section>
  )
}

function ProviderCard({
  p,
  models,
  t,
  run,
  busy,
  onModel,
  onError
}: {
  p: Provider
  models: Model[]
  t: T
  run: Run
  busy: boolean
  onModel: (m: Model) => void
  onError: (e: unknown) => void
}) {
  const [key, setKey] = useState('')
  const [filter, setFilter] = useState('')
  const [checking, setChecking] = useState<ReadonlySet<number>>(() => new Set())
  const inFlight = useRef(new Set<number>()) // same ids as `checking`, updated at once: a second click does not queue twice
  const alive = useRef(false) // false once the provider is gone: no more checks, no state updates
  const [confirmDelete, setConfirmDelete] = useState(false)
  const deleteButton = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return models.filter((m) => m.name.toLowerCase().includes(q))
  }, [models, filter])
  const enabled = models.filter((m) => m.enabled)
  const allChecking = enabled.length > 0 && enabled.every((m) => checking.has(m.id))

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  // Cancelling the confirmation gives focus back to the button that opened it (it is re-mounted only now).
  useEffect(() => {
    if (!confirmDelete && returnFocus.current) {
      returnFocus.current = false
      deleteButton.current?.focus()
    }
  }, [confirmDelete])

  // Not through run(): a check can take seconds and must not lock the rest of the page.
  const check: Check = useCallback(
    async (ids) => {
      const queue = ids.filter((id) => !inFlight.current.has(id))
      if (queue.length === 0) return
      queue.forEach((id) => inFlight.current.add(id))
      setChecking((c) => new Set([...c, ...queue]))
      const worker = async () => {
        for (let next = queue.shift(); next !== undefined && alive.current; next = queue.shift()) {
          const id = next
          try {
            const m = await window.api.checkModel(id)
            if (alive.current) onModel(m)
          } catch (e) {
            if (alive.current) onError(e)
          } finally {
            inFlight.current.delete(id)
            if (alive.current)
              setChecking((c) => {
                const rest = new Set(c)
                rest.delete(id)
                return rest
              })
          }
        }
      }
      await Promise.all(Array.from({ length: CHECK_PARALLEL }, worker))
    },
    [onModel, onError]
  )

  function saveKey(e: FormEvent) {
    e.preventDefault()
    const value = key.trim()
    if (value)
      void run(async () => {
        await window.api.setProviderKey(p.id, value)
        setKey('')
      })
  }

  const save: Save = useCallback(
    (m, change) =>
      run(() =>
        window.api.updateModel(m.id, { enabled: m.enabled, context: m.context, cost_in: m.cost_in, cost_out: m.cost_out, json: m.json, ...change })
      ),
    [run]
  )

  function cancelDelete() {
    returnFocus.current = true
    setConfirmDelete(false)
  }

  function remove() {
    // The card disappears with the provider: move focus to the page title first.
    document.getElementById('settings-title')?.focus()
    void run(() => window.api.deleteProvider(p.id))
  }

  return (
    <article className="provider" aria-label={p.name}>
      <header>
        <h2>{p.name}</h2>
        <span className="badge">{t(p.local ? 'provider.local' : 'provider.cloud')}</span>
        <code>{p.base_url}</code>
      </header>

      <form className="key" onSubmit={saveKey}>
        <span className={p.has_key ? 'key-state set' : 'key-state'}>
          {p.has_key && <span aria-hidden="true">● </span>}
          {t(p.has_key ? 'provider.keySet' : 'provider.keyMissing')}
        </span>
        <input
          type="password"
          aria-label={t('provider.keyLabel', { name: p.name })}
          placeholder={t('provider.keyPlaceholder')}
          autoComplete="off"
          spellCheck={false}
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <button type="submit" disabled={busy || !key.trim()}>
          {t('provider.saveKey')}
        </button>
        {p.has_key && (
          <button type="button" disabled={busy} onClick={() => run(() => window.api.setProviderKey(p.id, null))}>
            {t('provider.removeKey')}
          </button>
        )}
      </form>

      {confirmDelete ? (
        <div
          className="provider-actions confirm"
          role="group"
          aria-label={t('provider.delete')}
          aria-describedby={`confirm-${p.id}`}
          onKeyDown={(e) => {
            if (e.key === 'Escape') cancelDelete()
          }}
        >
          <p id={`confirm-${p.id}`}>{t('provider.deleteConfirm', { name: p.name })}</p>
          <button autoFocus onClick={cancelDelete}>
            {t('common.cancel')}
          </button>
          <button className="destructive" disabled={busy} onClick={remove}>
            {t('provider.delete')}
          </button>
        </div>
      ) : (
        <div className="provider-actions">
          <button disabled={busy} onClick={() => run(() => window.api.refreshModels(p.id))}>
            {t('provider.refresh')}
          </button>
          {/* aria-disabled, not disabled: a disabled button drops focus right after the click that started the checks. */}
          <button disabled={enabled.length === 0} aria-disabled={allChecking || undefined} onClick={() => void check(enabled.map((m) => m.id))}>
            {t('models.checkAll')} ({enabled.length})
          </button>
          <button ref={deleteButton} className="danger" disabled={busy} onClick={() => setConfirmDelete(true)}>
            {t('provider.delete')}
          </button>
        </div>
      )}

      {models.length === 0 ? (
        <p className="muted">{t('models.empty')}</p>
      ) : (
        <>
          {models.length > 8 && (
            <input
              type="search"
              className="filter"
              aria-label={t('models.filter', { name: p.name })}
              placeholder={t('models.filter', { name: p.name })}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          )}
          <div className="models">
            <table>
              <thead>
                <tr>
                  <th>{t('models.enabled')}</th>
                  <th>{t('models.name')}</th>
                  <th>{t('models.context')}</th>
                  <th>{t('models.costIn')}</th>
                  <th>{t('models.costOut')}</th>
                  <th>{t('models.json')}</th>
                  <th>{t('models.status')}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((m) => (
                  <ModelRow key={m.id} m={m} checking={checking.has(m.id)} busy={busy} t={t} save={save} check={check} />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </article>
  )
}

/** Memoized: during "check all" only the rows whose status changed re-render. */
const ModelRow = memo(function ModelRow({
  m,
  checking,
  busy,
  t,
  save,
  check
}: {
  m: Model
  checking: boolean
  busy: boolean
  t: T
  save: Save
  check: Check
}) {
  const ok = !checking && m.checked_at !== null && m.check_error === null
  const fail = !checking && m.checked_at !== null && m.check_error !== null
  const label = checking
    ? t('models.checking')
    : m.checked_at === null
      ? t('models.unchecked')
      : ok
        ? t('models.ok')
        : t('models.failed')
  const errorId = `check-error-${m.id}`
  const showError = !checking && m.check_error !== null

  return (
    <Fragment>
      <tr>
        <td>
          <input
            type="checkbox"
            aria-label={`${t('models.enabled')}: ${m.name}`}
            checked={m.enabled}
            disabled={busy}
            onChange={(e) => {
              const on = e.target.checked
              // Checked as soon as it is enabled: no first question wasted on a dead model.
              void save(m, { enabled: on }).then(() => (on ? check([m.id]) : undefined))
            }}
          />
        </td>
        <th scope="row" title={m.name}>{m.name}</th>
        <NumberCell t={t} heading={t('models.context')} model={m.name} value={m.context} step={1} integer onSave={(v) => save(m, { context: v })} />
        <NumberCell t={t} heading={t('models.costIn')} model={m.name} value={m.cost_in} step={0.01} onSave={(v) => save(m, { cost_in: v })} />
        <NumberCell t={t} heading={t('models.costOut')} model={m.name} value={m.cost_out} step={0.01} onSave={(v) => save(m, { cost_out: v })} />
        <td data-label={t('models.json')}>
          <input
            type="checkbox"
            aria-label={`${t('models.json')}: ${m.name}`}
            checked={m.json}
            disabled={busy}
            onChange={(e) => save(m, { json: e.target.checked })}
          />
        </td>
        <td className="status">
          <div>
            <span className={ok ? 'state ok' : fail ? 'state fail' : 'state'}>
              {(ok || fail) && <span aria-hidden="true">{ok ? '✓ ' : '✕ '}</span>}
              <span>{label}</span>
            </span>
            <button
              type="button"
              className="icon"
              aria-label={t('models.checkLabel', { name: m.name })}
              title={t('models.check')}
              aria-disabled={checking || undefined}
              aria-describedby={showError ? errorId : undefined}
              onClick={() => void check([m.id])}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v2.5h-2.5" />
              </svg>
            </button>
          </div>
        </td>
      </tr>
      {showError && (
        <tr className="check-error">
          <td id={errorId} colSpan={7}>
            {m.check_error}
          </td>
        </tr>
      )}
    </Fragment>
  )
})

/**
 * Edited freely, saved on blur; empty = unknown. Keyed by value so a reload resets it.
 * An invalid value (negative, not a number, not an integer for context) is never sent: the saved one comes back.
 * data-label: the column heading, shown next to the field when the table turns into cards.
 */
function NumberCell({
  t,
  heading,
  model,
  value,
  step,
  integer = false,
  onSave
}: {
  t: T
  heading: string
  model: string
  value: number | null
  step: number
  integer?: boolean
  onSave: (v: number | null) => void
}) {
  return (
    <td data-label={heading}>
      <input
        key={String(value)}
        type="number"
        min={0}
        step={step}
        aria-label={`${heading}: ${model}`}
        placeholder={t('models.unknown')}
        defaultValue={value ?? ''}
        onBlur={(e) => {
          const text = e.target.value.trim()
          const next = text === '' ? null : Number(text)
          if (next !== null && (!Number.isFinite(next) || next < 0 || (integer && !Number.isInteger(next)))) {
            e.target.value = value === null ? '' : String(value)
            return
          }
          if (next !== value) onSave(next)
        }}
      />
    </td>
  )
}

function AddProvider({ t, run, busy }: { t: T; run: Run; busy: boolean }) {
  const [preset, setPreset] = useState(0) // presets.length = custom endpoint
  const [name, setName] = useState(presets[0].name)
  const [url, setUrl] = useState(presets[0].base_url)
  const [key, setKey] = useState('')

  function choose(i: number) {
    setPreset(i)
    setName(presets[i]?.name ?? '')
    setUrl(presets[i]?.base_url ?? '')
  }

  function add(e: FormEvent) {
    e.preventDefault()
    const kind = presets[preset]?.kind ?? 'openai-compatible'
    void run(async () => {
      const p = await window.api.createProvider({ name: name.trim(), kind, base_url: url.trim() })
      if (key.trim()) await window.api.setProviderKey(p.id, key.trim())
      setKey('')
      await window.api.refreshModels(p.id)
    })
  }

  return (
    <form className="provider add" onSubmit={add} aria-labelledby="add-provider">
      <h2 id="add-provider">{t('provider.add')}</h2>
      <label>
        {t('provider.preset')}
        <select value={preset} onChange={(e) => choose(Number(e.target.value))}>
          {presets.map((p, i) => (
            <option key={p.name} value={i}>
              {p.name}
            </option>
          ))}
          <option value={presets.length}>{t('provider.custom')}</option>
        </select>
      </label>
      <label>
        {t('provider.name')}
        <input value={name} maxLength={100} required onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        {t('provider.endpoint')}
        <input value={url} required spellCheck={false} placeholder="https://…/v1" onChange={(e) => setUrl(e.target.value)} />
      </label>
      <label>
        {t('provider.keyOptional')}
        <input type="password" value={key} autoComplete="off" spellCheck={false} onChange={(e) => setKey(e.target.value)} />
      </label>
      <button type="submit" className="primary" disabled={busy || !name.trim() || !url.trim()}>
        {t('provider.add')}
      </button>
    </form>
  )
}

/**
 * The web search engine used by research: the built-in SearXNG (no engine saved, ADR 021) or one of the user's.
 * Changing engine or endpoint drops the saved key (main does it too).
 */
function SearchSettings({ engine, t, run, busy }: { engine: SearchEngine | null; t: T; run: Run; busy: boolean }) {
  const [kind, setKind] = useState<SearchInput['kind'] | 'bundled'>(engine?.kind ?? 'bundled')
  const [url, setUrl] = useState(engine?.base_url ?? searchPresets.searxng.base_url)
  const [key, setKey] = useState('')
  const changed = kind === 'bundled' ? engine !== null : !engine || engine.kind !== kind || engine.base_url !== url.trim()

  function save(e: FormEvent) {
    e.preventDefault()
    void run(async () => {
      if (changed) await window.api.setSearchEngine(kind === 'bundled' ? null : { kind, base_url: url.trim() })
      if (kind === 'brave' && key.trim()) await window.api.setSearchKey(key.trim())
      setKey('')
    })
  }

  return (
    <form className="provider add" onSubmit={save} aria-labelledby="search-engine">
      <h2 id="search-engine">{t('search.title')}</h2>
      <p className="muted">{t('search.note')}</p>
      <label>
        {t('search.engine')}
        <select
          value={kind}
          onChange={(e) => {
            const next = e.target.value as SearchInput['kind'] | 'bundled'
            setKind(next)
            if (next !== 'bundled') setUrl(engine?.kind === next ? engine.base_url : searchPresets[next].base_url)
          }}
        >
          <option value="bundled">{t('search.bundled')}</option>
          {Object.entries(searchPresets).map(([k, p]) => (
            <option key={k} value={k}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      {kind !== 'bundled' && (
        <label>
          {t('provider.endpoint')}
          <input value={url} required spellCheck={false} onChange={(e) => setUrl(e.target.value)} />
        </label>
      )}
      {kind === 'brave' && (
        <label>
          {t('search.key')}
          {!changed && engine?.has_key && <span className="key-state set"> <span aria-hidden="true">● </span>{t('provider.keySet')}</span>}
          <input type="password" value={key} autoComplete="off" spellCheck={false} placeholder={t('provider.keyPlaceholder')} onChange={(e) => setKey(e.target.value)} />
        </label>
      )}
      <p role="status" className="muted">
        {engine ? t('search.current', { name: searchPresets[engine.kind].name, url: engine.base_url }) : t('search.bundledCurrent')}
      </p>
      {isOldSearxngDefault(engine) && <p className="muted">{t('search.oldDefaultNote')}</p>}
      <button type="submit" className="primary" disabled={busy || (kind !== 'bundled' && !url.trim()) || (!changed && !key.trim())}>
        {t('search.save')}
      </button>
    </form>
  )
}

/** A model chosen by hand per phase of the router (Settings `route.<phase>`), or Automatic. */
function RouteSettings({ models, t, run, busy }: { models: Model[]; t: T; run: Run; busy: boolean }) {
  const [prefs, setPrefs] = useState<Prefs | null>(null)
  useEffect(() => {
    void run(async () => setPrefs(await window.api.getSettings()))
  }, [run])
  const enabled = models.filter((m) => m.enabled)
  const label = (m: Model) => modelLabel(m, enabled)

  return (
    <section className="provider add" aria-labelledby="route-title">
      <h2 id="route-title">{t('route.title')}</h2>
      <p className="muted">{t('route.note')}</p>
      {prefs &&
        (Object.keys(rules) as Phase[]).map((phase) => {
          const pinned = enabled.find((m) => String(m.id) === prefs[`route.${phase}`])
          const auto = route(enabled, phase)
          return (
            <label key={phase}>
              {t(`route.${phase}`)}
              <select
                value={pinned ? String(pinned.id) : ''}
                disabled={busy}
                onChange={(e) =>
                  void run(async () => {
                    await window.api.setSetting(`route.${phase}`, e.target.value)
                    setPrefs(await window.api.getSettings())
                  })
                }
              >
                <option value="">{auto ? t('route.auto', { model: label(auto) }) : t('route.autoNone')}</option>
                {enabled.map((m) => (
                  <option key={m.id} value={m.id}>
                    {label(m)}
                  </option>
                ))}
              </select>
            </label>
          )
        })}
    </section>
  )
}

/** Export to a .learnaing file and import from one (ADR 004); the files are picked in the system dialogs. */
function DataSettings({ t, run, busy, onImported }: { t: T; run: Run; busy: boolean; onImported: () => void }) {
  const [notice, setNotice] = useState('')
  return (
    <section className="provider add" aria-labelledby="data-title">
      <h2 id="data-title">{t('data.title')}</h2>
      <p className="muted">{t('data.note')}</p>
      <div className="settings-bar">
        <button
          disabled={busy}
          onClick={() =>
            run(async () => {
              const name = await window.api.exportData()
              if (name) setNotice(t('data.exported', { name }))
            })
          }
        >
          {t('data.export')}
        </button>
        <button
          disabled={busy}
          onClick={() =>
            run(async () => {
              const done = await window.api.importData()
              if (!done) return
              setNotice(t('data.imported', { chats: String(done.chats), courses: String(done.courses) }))
              onImported()
            })
          }
        >
          {t('data.import')}
        </button>
        <p role="status">{notice}</p>
      </div>
    </section>
  )
}
