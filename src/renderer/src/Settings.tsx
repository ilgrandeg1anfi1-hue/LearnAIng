import { Fragment, useEffect, useEffectEvent, useState, type FormEvent } from 'react'
import type { Model, ModelMeta, Provider } from '../../preload'
import type { Key } from '../../shared/i18n'
import { presets } from '../../shared/presets'

type T = (key: Key, vars?: Record<string, string>) => string
/** Runs a change, then reloads providers and models; errors go to the app's error bar. */
type Run = (action: () => Promise<unknown>) => Promise<void>

/** Checks run side by side, a few at a time: a gateway with hundreds of models must not get them all at once. */
const CHECK_PARALLEL = 4

/** Providers, keys and the model registry. Keys only go in: the list shows whether one is set, never its value. */
export default function Settings({ t, onClose, onError }: { t: T; onClose: () => void; onError: (e: unknown) => void }) {
  const [providers, setProviders] = useState<Provider[]>([])
  const [models, setModels] = useState<Model[]>([])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  const reload = () =>
    Promise.all([window.api.listProviders(), window.api.listModels()]).then(([p, m]) => {
      setProviders(p)
      setModels(m)
    })

  const load = useEffectEvent(() => {
    reload().catch(onError)
  })
  // Block body: an effect must not return the promise (React would call it as cleanup).
  useEffect(() => {
    load()
  }, [])

  const run: Run = async (action) => {
    setBusy(true)
    try {
      await action()
    } catch (e) {
      onError(e)
    } finally {
      await reload().catch(onError) // also after a failure: e.g. the provider was created but its models could not be listed
      setBusy(false)
    }
  }

  return (
    <section className="settings" aria-labelledby="settings-title">
      <div className="settings-column">
        <header className="settings-head">
          <h1 id="settings-title">{t('settings.title')}</h1>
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
            onModel={(m) => setModels((all) => all.map((x) => (x.id === m.id ? m : x)))}
            onError={onError}
          />
        ))}

        <AddProvider t={t} run={run} busy={busy} />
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
  const [checking, setChecking] = useState<number[]>([])
  const [confirmDelete, setConfirmDelete] = useState(false)
  const shown = models.filter((m) => m.name.toLowerCase().includes(filter.trim().toLowerCase()))
  const enabled = models.filter((m) => m.enabled)

  // Not through run(): a check can take seconds and must not lock the rest of the page.
  async function check(ids: number[]) {
    const queue = ids.filter((id) => !checking.includes(id))
    setChecking((c) => [...c, ...queue])
    const worker = async () => {
      for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
        try {
          onModel(await window.api.checkModel(id))
        } catch (e) {
          onError(e)
        } finally {
          setChecking((c) => c.filter((x) => x !== id))
        }
      }
    }
    await Promise.all(Array.from({ length: CHECK_PARALLEL }, worker))
  }

  function status(m: Model) {
    if (checking.includes(m.id)) return { className: 'state', label: t('models.checking') }
    if (m.checked_at === null) return { className: 'state', label: t('models.unchecked') }
    return m.check_error === null ? { className: 'state ok', label: t('models.ok') } : { className: 'state fail', label: t('models.failed') }
  }

  function saveKey(e: FormEvent) {
    e.preventDefault()
    const value = key.trim()
    if (value)
      void run(async () => {
        await window.api.setProviderKey(p.id, value)
        setKey('')
      })
  }

  const save = (m: Model, change: Partial<ModelMeta>) =>
    run(() =>
      window.api.updateModel(m.id, { enabled: m.enabled, context: m.context, cost_in: m.cost_in, cost_out: m.cost_out, json: m.json, ...change })
    )

  return (
    <article className="provider" aria-label={p.name}>
      <header>
        <h2>{p.name}</h2>
        <span className="badge">{t(p.local ? 'provider.local' : 'provider.cloud')}</span>
        <code>{p.base_url}</code>
      </header>

      <form className="key" onSubmit={saveKey}>
        <span className={p.has_key ? 'key-state set' : 'key-state'}>{t(p.has_key ? 'provider.keySet' : 'provider.keyMissing')}</span>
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
        <div className="provider-actions confirm" role="group" aria-label={t('provider.delete')}>
          <p>{t('provider.deleteConfirm', { name: p.name })}</p>
          <button autoFocus onClick={() => setConfirmDelete(false)}>
            {t('common.cancel')}
          </button>
          <button className="destructive" disabled={busy} onClick={() => run(() => window.api.deleteProvider(p.id))}>
            {t('provider.delete')}
          </button>
        </div>
      ) : (
        <div className="provider-actions">
          <button disabled={busy} onClick={() => run(() => window.api.refreshModels(p.id))}>
            {t('provider.refresh')}
          </button>
          <button disabled={enabled.length === 0 || enabled.every((m) => checking.includes(m.id))} onClick={() => check(enabled.map((m) => m.id))}>
            {t('models.checkAll')} ({enabled.length})
          </button>
          <button className="danger" disabled={busy} onClick={() => setConfirmDelete(true)}>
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
                {shown.map((m) => {
                  const s = status(m)
                  return (
                    <Fragment key={m.id}>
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
                        <th scope="row">{m.name}</th>
                        <NumberCell t={t} label={`${t('models.context')}: ${m.name}`} value={m.context} step={1} onSave={(v) => save(m, { context: v })} />
                        <NumberCell t={t} label={`${t('models.costIn')}: ${m.name}`} value={m.cost_in} step={0.01} onSave={(v) => save(m, { cost_in: v })} />
                        <NumberCell t={t} label={`${t('models.costOut')}: ${m.name}`} value={m.cost_out} step={0.01} onSave={(v) => save(m, { cost_out: v })} />
                        <td>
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
                            <span className={s.className}>{s.label}</span>
                            <button
                              type="button"
                              className="icon"
                              aria-label={t('models.checkLabel', { name: m.name })}
                              title={t('models.check')}
                              disabled={checking.includes(m.id)}
                              onClick={() => check([m.id])}
                            >
                              <svg viewBox="0 0 16 16" aria-hidden="true">
                                <path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v2.5h-2.5" />
                              </svg>
                            </button>
                          </div>
                        </td>
                      </tr>
                      {m.check_error !== null && !checking.includes(m.id) && (
                        <tr className="check-error">
                          <td colSpan={7}>{m.check_error}</td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </article>
  )
}

/** Edited freely, saved on blur; empty = unknown. Keyed by value so a reload (or a rejected value) resets it. */
function NumberCell({ t, label, value, step, onSave }: { t: T; label: string; value: number | null; step: number; onSave: (v: number | null) => void }) {
  return (
    <td>
      <input
        key={String(value)}
        type="number"
        min={0}
        step={step}
        aria-label={label}
        placeholder={t('models.unknown')}
        defaultValue={value ?? ''}
        onBlur={(e) => {
          const next = e.target.value.trim() === '' ? null : Number(e.target.value)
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
