// Export and import of all user data (ADR 004). An export is the database itself, written by VACUUM INTO, with the
// API keys removed; an import validates a copy of the file, brings it to this app's schema, then merges it.
import { copyFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { isState, isUsed, migrate, migrations, transaction } from './store'
import { isCount, isProviderInput, isSearchInput, isSetting, needsConfirmation } from './security'
import { isUltraLimits } from '../shared/ultra'

/** PRAGMA application_id of an export ("LAIG"): any other SQLite file is refused before its tables are read. */
export const APPLICATION_ID = 0x4c414947

export type ImportCode = 'notExport' | 'newer' | 'damaged'
export class ImportError extends Error {
  constructor(
    readonly code: ImportCode,
    detail: string = code
  ) {
    super(detail)
  }
}

/**
 * Tables merged row by row, parents first. Each maps the columns holding ids to the table those ids belong to: imported
 * ids are shifted past the highest local id of that table, so nothing collides (and an empty profile keeps the same ids).
 * Not here, on purpose: keys (never exported), providers, models, search engine and settings (merged in code below),
 * the full-text index (rebuilt by the chunks trigger).
 */
export const MERGED: Record<string, Record<string, string>> = {
  chats: { id: 'chats' },
  messages: { id: 'messages', chat_id: 'chats' },
  documents: { id: 'documents', chat_id: 'chats' },
  chunks: { id: 'chunks', document_id: 'documents' },
  citations: { message_id: 'messages' },
  sources: { message_id: 'messages' },
  exercise_answers: { message_id: 'messages' },
  lesson_progress: { message_id: 'messages' },
  ultra_runs: { id: 'ultra_runs', chat_id: 'chats' },
  courses: { id: 'courses' },
  units: { id: 'units', course_id: 'courses', parent_id: 'units', chat_id: 'chats' },
  notes: { id: 'notes', course_id: 'courses', unit_id: 'units' }
}
/** Tables that are never copied as rows. Every other table must be in MERGED (checked by a test). */
export const NOT_MERGED = ['settings', 'providers', 'provider_keys', 'models', 'search_engine', 'search_key']
/** Highest id accepted from a file: far above any real profile, far below where shifting could overflow. */
const ID_MAX = 2 ** 40

const one = (db: DatabaseSync, sql: string, ...params: SQLInputValue[]) => Object.values(db.prepare(sql).get(...params) ?? {})[0]
// FTS5's own shadow tables are left out: their layout belongs to the SQLite version, not to our migrations.
// Exact names: a pattern would let a crafted trigger or view named like them past the comparison.
const SHADOW = ['chunks_fts_data', 'chunks_fts_idx', 'chunks_fts_docsize', 'chunks_fts_config', 'chunks_fts_content']
const schemaOf = (db: DatabaseSync) =>
  JSON.stringify(
    db.prepare(`SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE NOT (type = 'table' AND name IN (${SHADOW.map(() => '?').join(', ')})) ORDER BY type, name`).all(...SHADOW)
  )
const ownTables = (db: DatabaseSync, schema = 'main') =>
  (db.prepare(`SELECT name FROM ${schema}.sqlite_schema WHERE type = 'table' AND name NOT LIKE 'chunks_fts%' AND name NOT LIKE 'sqlite_%'`).all() as { name: string }[]).map((t) => t.name)
const columnsOf = (db: DatabaseSync, table: string, schema = 'main') =>
  db.prepare(`SELECT name, type FROM pragma_table_info(?, ?)`).all(table, schema) as { name: string; type: string }[]

/**
 * Writes all data to `file`, without API keys. The copy is made and cleaned in `workDir` (the data folder: the keys
 * already live on that disk) and only then copied out, so no key ever touches the destination drive.
 */
export function exportData(db: DatabaseSync, file: string, workDir: string): void {
  const tmp = join(workDir, 'export.tmp')
  rmSync(tmp, { force: true })
  try {
    db.prepare('VACUUM INTO ?').run(tmp)
    const out = new DatabaseSync(tmp)
    try {
      out.exec('PRAGMA secure_delete = ON')
      out.exec('PRAGMA temp_store = MEMORY') // the VACUUM below: its copy in memory, not in %TEMP%
      out.exec('DELETE FROM provider_keys; DELETE FROM search_key;')
      out.exec(`PRAGMA application_id = ${APPLICATION_ID}`)
      out.exec('VACUUM') // rewrites the file: not even the zeroed pages of the keys are left
    } finally {
      out.close()
    }
    copyFileSync(tmp, `${file}.part`)
    renameSync(`${file}.part`, file) // a half-written export never carries the final name
  } finally {
    rmSync(tmp, { force: true })
    rmSync(`${file}.part`, { force: true })
  }
}

/**
 * Checks a file before anything is merged from it: our export, a version this app knows, intact, exactly the schema
 * our migrations made (no extra triggers or views), declared types respected and integers JavaScript can hold.
 */
function validate(file: string): void {
  const imp = new DatabaseSync(file, { readOnly: true })
  try {
    let version: number
    try {
      imp.exec('PRAGMA trusted_schema = OFF')
      if (Number(one(imp, 'PRAGMA application_id')) !== APPLICATION_ID) throw new ImportError('notExport')
      version = Number(one(imp, 'PRAGMA user_version'))
    } catch (e) {
      throw e instanceof ImportError ? e : new ImportError('notExport', String(e)) // not a SQLite file at all
    }
    if (version > migrations.length) throw new ImportError('newer')
    if (version < 1 || one(imp, 'PRAGMA integrity_check') !== 'ok') throw new ImportError('damaged')
    const reference = new DatabaseSync(':memory:')
    try {
      migrate(reference, migrations.slice(0, version))
      if (schemaOf(imp) !== schemaOf(reference)) throw new ImportError('damaged', 'schema')
    } finally {
      reference.close()
    }
    if (imp.prepare('PRAGMA foreign_key_check').all().length) throw new ImportError('damaged', 'foreign keys')
    for (const table of ownTables(imp)) {
      for (const { name, type } of columnsOf(imp, table)) {
        const max = name === 'id' || name.endsWith('_id') ? ID_MAX : Number.MAX_SAFE_INTEGER
        const allowed = type === 'TEXT' ? "('text', 'null')" : type === 'BLOB' ? "('blob', 'null')" : "('integer', 'real', 'null')"
        const bad = `SELECT 1 FROM "${table}" WHERE typeof("${name}") NOT IN ${allowed} OR (typeof("${name}") = 'integer' AND ("${name}" > ${max} OR "${name}" < -${max})) LIMIT 1`
        if (imp.prepare(bad).get()) throw new ImportError('damaged', `${table}.${name}`)
      }
    }
  } finally {
    imp.close()
  }
}

export type Imported = { chats: number; courses: number }
/** Endpoints trusted without the user's confirmation (presets): only these come in from a file. */
export type Trusted = { providers: readonly string[]; search: readonly string[] }

/**
 * Merges an export into `db`. Chats and courses already here (same title and creation time) are skipped, so importing
 * the same file twice adds nothing. Providers and the search engine come in only for endpoints that need no confirmation
 * (presets, this PC): a file must not be able to send the user's questions, or later keys, to a host of its choosing.
 */
export function importData(db: DatabaseSync, file: string, workDir: string, trusted: Trusted): Imported {
  const tmp = join(workDir, 'import.tmp')
  rmSync(tmp, { force: true })
  copyFileSync(file, tmp) // validated and changed as a private copy: the file itself is never written
  try {
    validate(tmp)
    const imp = new DatabaseSync(tmp)
    try {
      migrate(imp) // an export of an older version gets this app's schema
      // Unreadable limits would make the run's chat fail to open (store.ts toRun): refused like any damaged value.
      // Spending and checkpoint decide how much a resumed run may still spend: anything the app would not write is refused.
      const parse = (text: string | null): unknown => {
        try {
          return text === null ? null : JSON.parse(text)
        } catch {
          return undefined
        }
      }
      for (const run of imp.prepare('SELECT limits, used, state FROM ultra_runs').all() as { limits: string; used: string; state: string | null }[]) {
        if (!isUltraLimits(parse(run.limits))) throw new ImportError('damaged', 'ultra limits')
        if (!isUsed(parse(run.used))) throw new ImportError('damaged', 'ultra used')
        if (run.state !== null && !isState(parse(run.state))) throw new ImportError('damaged', 'ultra state')
      }
      imp.exec("UPDATE ultra_runs SET status = 'interrupted' WHERE status = 'running'") // nothing runs it here
    } finally {
      imp.close()
    }
    db.prepare('ATTACH DATABASE ? AS imp').run(tmp)
    try {
      return transaction(db, () => merge(db, trusted))
    } finally {
      db.exec('DROP TABLE IF EXISTS temp.import_models')
      db.exec('DETACH DATABASE imp')
    }
  } finally {
    rmSync(tmp, { force: true })
  }
}

function merge(db: DatabaseSync, trusted: Trusted): Imported {
  // Already here: skipped, with everything under them (cascades inside the copy). A course takes its topics' chats along.
  const sameCourse = 'EXISTS (SELECT 1 FROM main.courses m WHERE m.title = c.title AND m.created_at = c.created_at)'
  db.exec(`DELETE FROM imp.chats WHERE id IN (SELECT u.chat_id FROM imp.units u JOIN imp.courses c ON c.id = u.course_id WHERE ${sameCourse})`)
  db.exec(`DELETE FROM imp.courses AS c WHERE ${sameCourse}`)
  db.exec('DELETE FROM imp.chats AS c WHERE EXISTS (SELECT 1 FROM main.chats m WHERE m.title = c.title AND m.created_at = c.created_at)')

  // Providers and models: reuse the local one with the same endpoint (and model name), else add it. Rows are checked
  // like the same input from the app's own settings (isProviderInput, model metadata).
  const models = new Map<number, number>()
  const providers = db.prepare('SELECT * FROM imp.providers ORDER BY id').all() as { id: number; name: string; kind: string; base_url: string }[]
  for (const p of providers) {
    if (!isProviderInput({ name: p.name, kind: p.kind, base_url: p.base_url }) || needsConfirmation(p.base_url, trusted.providers)) continue
    const local = one(db, 'SELECT id FROM main.providers WHERE kind = ? AND base_url = ? ORDER BY id', p.kind, p.base_url)
    const providerId = Number(local ?? one(db, 'INSERT INTO main.providers (name, kind, base_url) VALUES (?, ?, ?) RETURNING id', p.name, p.kind, p.base_url))
    for (const m of db.prepare('SELECT * FROM imp.models WHERE provider_id = ? ORDER BY id').all(p.id) as Record<string, number | string | null>[]) {
      if (typeof m.name !== 'string' || !m.name || m.name.length > 200) continue
      const known = one(db, 'SELECT id FROM main.models WHERE provider_id = ? AND name = ?', providerId, m.name)
      // A model the file adds comes in disabled and unchecked: Automatic (router.ts) must not start using it, possibly
      // with a key the user already gave this provider, until the user turns it on. Its prices are never taken from the
      // file: a forged 0 would show a paid model as free and switch off Conoscenza Ultra's cost limit (unknown instead).
      // A model already on this device keeps its own prices.
      const added = () =>
        one(
          db,
          'INSERT INTO main.models (provider_id, name, enabled, context, cost_in, cost_out, json, checked_at, check_error) VALUES (?, ?, 0, ?, NULL, NULL, ?, NULL, NULL) RETURNING id',
          ...[providerId, m.name, isCount(m.context) ? m.context : null, m.json === 0 ? 0 : 1]
        )
      models.set(m.id as number, Number(known ?? added()))
    }
  }
  db.exec('CREATE TEMP TABLE import_models (old INTEGER PRIMARY KEY, new INTEGER NOT NULL)')
  for (const [old, id] of models) db.prepare('INSERT INTO temp.import_models VALUES (?, ?)').run(old, id)

  const engine = db.prepare('SELECT kind, base_url FROM imp.search_engine').get() as { kind: string; base_url: string } | undefined
  if (engine && isSearchInput({ kind: engine.kind, base_url: engine.base_url }) && !needsConfirmation(engine.base_url, trusted.search)) db.prepare('INSERT OR IGNORE INTO main.search_engine (id, kind, base_url) VALUES (1, ?, ?)').run(engine.kind, engine.base_url)

  // Settings already chosen here win. A phase's model pin follows its model, or is dropped with it.
  for (const { key, value } of db.prepare('SELECT key, value FROM imp.settings ORDER BY rowid').all() as { key: string; value: string }[]) {
    const pinned = key.startsWith('route.') && value ? models.get(Number(value)) : undefined
    const next = key.startsWith('route.') && value ? (pinned === undefined ? undefined : String(pinned)) : value
    if (next !== undefined && isSetting(key, next)) db.prepare('INSERT OR IGNORE INTO main.settings (key, value) VALUES (?, ?)').run(key, next)
  }

  const offsets = Object.fromEntries(Object.keys(MERGED).map((t) => [t, MERGED[t].id ? Number(one(db, `SELECT ifnull(max(id), 0) FROM main.${t}`)) : 0]))
  const topics = 'SELECT chat_id FROM imp.units WHERE chat_id IS NOT NULL'
  const counts = { chats: Number(one(db, `SELECT count(*) FROM imp.chats WHERE id NOT IN (${topics})`)), courses: Number(one(db, 'SELECT count(*) FROM imp.courses')) }
  for (const [table, ids] of Object.entries(MERGED)) {
    const columns = columnsOf(db, table, 'imp').map((c) => c.name)
    const values = columns.map((c) => (table === 'chats' && c === 'model_id' ? '(SELECT new FROM temp.import_models WHERE old = model_id)' : ids[c] ? `"${c}" + ${offsets[ids[c]]}` : `"${c}"`))
    const list = columns.map((c) => `"${c}"`).join(', ')
    db.exec(`INSERT INTO main.${table} (${list}) SELECT ${values.join(', ')} FROM imp.${table} ORDER BY rowid`)
  }
  return counts
}
