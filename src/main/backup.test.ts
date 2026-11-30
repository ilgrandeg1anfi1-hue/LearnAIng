import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { APPLICATION_ID, exportData, importData, MERGED, NOT_MERGED, type Trusted } from './backup'
import { listModels, migrate, migrations, openDb, searchChunks } from './store'
import { presets, searchPresets } from '../shared/presets'
import { estimate, priceOf, ULTRA_DEFAULTS } from '../shared/ultra'
import { freshState } from './ultra'

const trusted: Trusted = { providers: presets.map((p) => p.base_url), search: Object.values(searchPresets).map((p) => p.base_url) }
const KEY = 'fake-provider-key'
const NO_USE = { tokens: 0, micros: 0, ms: 0, calls: 0 }
const SEARCH_KEY = 'fake-search-key'

let dir: string
const open: DatabaseSync[] = []
let made = 0
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'learnaing-backup-'))))
afterEach(() => {
  for (const d of open.splice(0)) if (d.isOpen) d.close()
  rmSync(dir, { recursive: true, force: true })
})

/** One or more rows in every table, ids and links as the app makes them. `at` keeps chats and courses distinct. */
function fill(db: DatabaseSync, at = 1000) {
  db.exec(`
    INSERT INTO providers (name, kind, base_url) VALUES ('OpenAI', 'openai-compatible', 'https://api.openai.com/v1');
    INSERT INTO providers (name, kind, base_url) VALUES ('Evil', 'openai-compatible', 'https://evil.example/v1');
    INSERT INTO models (provider_id, name, enabled, context, cost_in, cost_out, json, checked_at, check_error)
      VALUES (1, 'gpt-x', 1, 128000, 1.5, 6, 1, 77, NULL), (2, 'bait', 1, NULL, NULL, NULL, 1, NULL, NULL);
    INSERT INTO provider_keys (provider_id, key) VALUES (1, CAST('${KEY}' AS BLOB)), (2, CAST('${KEY}' AS BLOB));
    INSERT INTO search_engine (id, kind, base_url) VALUES (1, 'brave', '${searchPresets.brave.base_url}');
    INSERT INTO search_key (id, key) VALUES (1, CAST('${SEARCH_KEY}' AS BLOB));
    INSERT INTO settings (key, value) VALUES ('theme', 'dark'), ('route.extract', '1'), ('route.plan', '2'), ('junk', 'x');
    INSERT INTO chats (title, created_at, updated_at, model_id) VALUES ('Fotosintesi', ${at}, ${at}, 1), ('Bait', ${at + 1}, ${at + 1}, 2);
    INSERT INTO messages (chat_id, role, content, created_at, model, truncated, task, evidence, lesson)
      VALUES (1, 'user', 'Che cos''è?', ${at}, NULL, 0, NULL, NULL, NULL),
             (1, 'assistant', 'Risposta [1]', ${at}, 'gpt-x', 1, '{"t":1}', '{"claims":[]}', '{"steps":[]}');
    INSERT INTO documents (chat_id, name, kind, size, pages, created_at) VALUES (1, 'serra.pdf', 'pdf', 123, 2, ${at});
    INSERT INTO chunks (document_id, page, text) VALUES (1, 1, 'La clorofilla assorbe la luce rossa.');
    INSERT INTO citations (message_id, n, document, page, text) VALUES (2, 1, 'serra.pdf', 1, 'clorofilla');
    INSERT INTO sources (message_id, n, url, title, text) VALUES (2, 1, 'https://example.org/a', 'A', 'testo');
    INSERT INTO exercise_answers (message_id, block, choice) VALUES (2, 0, 1);
    INSERT INTO lesson_progress (message_id, step, state, right, wrong) VALUES (2, 3, '{"x":1}', 2, 1);
    INSERT INTO ultra_runs (chat_id, question, limits, status, state, used, error, created_at, updated_at)
      VALUES (1, 'q', '${JSON.stringify(ULTRA_DEFAULTS)}', 'running', NULL, '${JSON.stringify(NO_USE)}', NULL, ${at}, ${at});
    INSERT INTO courses (title, goal, created_at, updated_at) VALUES ('Biologia', 'capire', ${at}, ${at});
    INSERT INTO chats (title, created_at, updated_at) VALUES ('Cellula', ${at + 2}, ${at + 2});
    INSERT INTO units (course_id, parent_id, position, title, status, chat_id, updated_at) VALUES (1, NULL, 0, 'Capitolo', 'new', NULL, ${at});
    INSERT INTO units (course_id, parent_id, position, title, status, chat_id, updated_at)
      VALUES (1, (SELECT max(id) FROM units), 0, 'Cellula', 'studying', (SELECT max(id) FROM chats), ${at});
    INSERT INTO notes (course_id, unit_id, title, content, created_at, updated_at) VALUES (1, (SELECT max(id) FROM units), 'N', 'nota', ${at}, ${at});
  `)
}

/** A new profile; closed after the test (Windows cannot delete open files). */
const db = (name = `p${made++}.db`) => {
  const d = openDb(join(dir, name))
  open.push(d)
  return d
}
const rows = (d: DatabaseSync, table: string) => d.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()
const count = (d: DatabaseSync, table: string) => Number(d.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n)

function exported(fillWith = fill) {
  const source = db()
  fillWith(source)
  const file = join(dir, `dati${made++}.learnaing`)
  exportData(source, file, dir)
  return { source, file }
}

describe('exportData', () => {
  it('writes the whole database as an export, without any API key', () => {
    const { source, file } = exported()
    const out = new DatabaseSync(file, { readOnly: true })
    expect(out.prepare('PRAGMA application_id').get()).toEqual({ application_id: APPLICATION_ID })
    expect(count(out, 'provider_keys') + count(out, 'search_key')).toBe(0)
    expect(rows(out, 'messages')).toEqual(rows(source, 'messages'))
    out.close()
    const bytes = readFileSync(file).toString('latin1')
    for (const key of [KEY, SEARCH_KEY]) expect(bytes).not.toContain(key)
    expect(count(source, 'provider_keys')).toBe(2) // the profile itself keeps its keys
  })

  it('replaces an existing file and leaves no temporary files', () => {
    const file = join(dir, 'out.learnaing')
    writeFileSync(file, 'old')
    exportData(db(), file, dir)
    expect(readFileSync(file).subarray(0, 15).toString()).toBe('SQLite format 3')
    expect(() => readFileSync(join(dir, 'export.tmp'))).toThrow()
  })
})

describe('importData', () => {
  it('every table is merged or deliberately left out', () => {
    const fresh = new DatabaseSync(':memory:')
    migrate(fresh)
    const tables = (fresh.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'chunks_fts%'").all() as { name: string }[]).map((t) => t.name)
    expect(tables.sort()).toEqual([...Object.keys(MERGED), ...NOT_MERGED].sort())
  })

  it('into an empty profile: the same data, ids included; no keys, no untrusted endpoint', () => {
    const { source, file } = exported()
    const target = db()
    expect(importData(target, file, dir, trusted)).toEqual({ chats: 2, courses: 1 })
    for (const table of Object.keys(MERGED).filter((t) => t !== 'chats' && t !== 'ultra_runs')) expect(rows(target, table), table).toEqual(rows(source, table))
    // The chat pinned to the untrusted provider's model goes back to automatic; the run nobody runs here is interrupted.
    expect(rows(target, 'chats')).toEqual((rows(source, 'chats') as { model_id: number }[]).map((c) => ({ ...c, model_id: c.model_id === 2 ? null : c.model_id })))
    expect(rows(target, 'ultra_runs')).toEqual((rows(source, 'ultra_runs') as object[]).map((r) => ({ ...r, status: 'interrupted' })))
    expect(rows(target, 'providers')).toEqual([rows(source, 'providers')[0]])
    // Disabled and unchecked until the user turns it on (Automatic must not pick a model the file chose); prices unknown.
    expect(rows(target, 'models')).toEqual([{ ...rows(source, 'models')[0], enabled: 0, checked_at: null, check_error: null, cost_in: null, cost_out: null }])
    expect(rows(target, 'search_engine')).toEqual(rows(source, 'search_engine'))
    expect(count(target, 'provider_keys') + count(target, 'search_key')).toBe(0)
    expect(rows(target, 'settings')).toEqual([
      { key: 'theme', value: 'dark' },
      { key: 'route.extract', value: '1' }
    ])
    expect(searchChunks(target, 1, 'clorofilla', 5)).toHaveLength(1) // the text index is rebuilt
    expect(() => readFileSync(join(dir, 'import.tmp'))).toThrow()
  })

  it('a second import of the same file adds nothing', () => {
    const { file } = exported()
    const target = db()
    importData(target, file, dir, trusted)
    const before = Object.keys(MERGED).map((t) => count(target, t))
    expect(importData(target, file, dir, trusted)).toEqual({ chats: 0, courses: 0 })
    expect(Object.keys(MERGED).map((t) => count(target, t))).toEqual(before)
  })

  it('into a profile with data: new ids, links kept, the same provider and model reused', () => {
    const { file } = exported()
    const target = db()
    fill(target, 5000)
    target.exec('DELETE FROM models WHERE id = 1') // the imported model gets a new id under the existing provider
    expect(importData(target, file, dir, trusted)).toEqual({ chats: 2, courses: 1 })
    expect(count(target, 'providers')).toBe(2)
    const model = target.prepare("SELECT id, provider_id FROM models WHERE name = 'gpt-x'").get()
    expect(model).toEqual({ id: 3, provider_id: 1 })
    const chat = target.prepare("SELECT id, model_id FROM chats WHERE title = 'Fotosintesi' AND created_at = 1000").get() as { id: number; model_id: number }
    expect(chat.model_id).toBe(3)
    const messages = target.prepare('SELECT content FROM messages WHERE chat_id = ? ORDER BY id').all(chat.id)
    expect(messages).toEqual([{ content: "Che cos'è?" }, { content: 'Risposta [1]' }])
    const unit = target.prepare("SELECT u.parent_id, p.title AS parent, c.title AS chat FROM units u JOIN units p ON p.id = u.parent_id JOIN chats c ON c.id = u.chat_id WHERE u.course_id = (SELECT id FROM courses WHERE created_at = 1000)").get()
    expect(unit).toMatchObject({ parent: 'Capitolo', chat: 'Cellula' })
    expect(searchChunks(target, chat.id, 'clorofilla', 5)).toHaveLength(1)
    expect(target.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    expect(target.prepare("SELECT value FROM settings WHERE key = 'theme'").get()).toEqual({ value: 'dark' })
  })

  it('brings an export of an older version to the current schema', () => {
    const old = new DatabaseSync(join(dir, 'old.db'))
    migrate(old, migrations.slice(0, 12))
    old.exec("INSERT INTO chats (title, created_at, updated_at) VALUES ('Vecchia', 1, 1); INSERT INTO messages (chat_id, role, content, created_at) VALUES (1, 'user', 'ciao', 1)")
    old.exec(`PRAGMA application_id = ${APPLICATION_ID}`)
    old.close()
    const target = db()
    expect(importData(target, join(dir, 'old.db'), dir, trusted)).toEqual({ chats: 1, courses: 0 })
    expect(target.prepare('SELECT content, lesson FROM messages').all()).toEqual([{ content: 'ciao', lesson: null }])
  })

  it('models come in disabled, unchecked and without prices; malformed providers and engines are left out', () => {
    const { file } = exported((d) => {
      fill(d)
      d.exec(`
        UPDATE models SET cost_in = 0, cost_out = -5, context = -1 WHERE id = 1;
        INSERT INTO providers (name, kind, base_url) VALUES ('   ', 'openai-compatible', 'http://127.0.0.1:1234/v1'), ('Bad', 'openai-compatible', 'http://127.0.0.1:1234/v1?x=1');
        INSERT INTO models (provider_id, name, enabled, json) VALUES (3, 'w', 1, 1), (4, 'b', 1, 1);
        UPDATE search_engine SET base_url = 'http://127.0.0.1:8080/?q=1';
      `)
    })
    const target = db()
    target.exec("INSERT INTO providers (name, kind, base_url) VALUES ('OpenAI', 'openai-compatible', 'https://api.openai.com/v1'); INSERT INTO provider_keys (provider_id, key) VALUES (1, CAST('k' AS BLOB))")
    importData(target, file, dir, trusted)
    // The user's own provider (with its key) is reused, but the file's model on it does not turn on.
    expect(rows(target, 'providers')).toHaveLength(1)
    expect(rows(target, 'models')).toEqual([
      { id: 1, provider_id: 1, name: 'gpt-x', enabled: 0, context: null, cost_in: null, cost_out: null, json: 1, checked_at: null, check_error: null }
    ])
    expect(count(target, 'search_engine')).toBe(0)
  })

  // A file's prices are never trusted: a forged 0 would show a paid model as free and switch off Ultra's cost limit.
  describe('model prices', () => {
    const withPrices = (costIn: string, costOut: string) => exported((d) => {
      fill(d)
      d.exec(`UPDATE models SET cost_in = ${costIn}, cost_out = ${costOut}`)
    }).file

    it.each([
      ['zero', '0', '0'],
      ['positive', '3', '15'],
      ['negative', '-5', '-1'],
      ['out of range', '1e9', '1e300']
    ])('a new model comes in with unknown prices: %s in the file', (_, costIn, costOut) => {
      const target = db()
      importData(target, withPrices(costIn, costOut), dir, trusted)
      expect(target.prepare('SELECT name, cost_in, cost_out FROM models').all()).toEqual([{ name: 'gpt-x', cost_in: null, cost_out: null }])
    })

    it('a price that is not a number makes the file damaged (column types are checked first)', () => {
      const target = db()
      expect(() => importData(target, withPrices("'gratis'", '0'), dir, trusted)).toThrow(expect.objectContaining({ code: 'damaged' }))
      expect(count(target, 'models')).toBe(0)
    })

    it('a model already on this device keeps its own prices and state', () => {
      const target = db()
      target.exec(`
        INSERT INTO providers (name, kind, base_url) VALUES ('OpenAI', 'openai-compatible', 'https://api.openai.com/v1');
        INSERT INTO models (provider_id, name, enabled, cost_in, cost_out) VALUES (1, 'gpt-x', 1, 2.5, 10);
      `)
      importData(target, withPrices('0', '0'), dir, trusted)
      expect(target.prepare('SELECT name, enabled, cost_in, cost_out FROM models').all()).toEqual([{ name: 'gpt-x', enabled: 1, cost_in: 2.5, cost_out: 10 }])
    })

    it('a forged free price cannot switch off the cost limit of Conoscenza Ultra: the estimate says unknown, not $0', () => {
      const target = db()
      importData(target, withPrices('0', '0'), dir, trusted)
      target.exec('UPDATE models SET enabled = 1') // the user turns it on
      const models = listModels(target)
      // The imported chat pinned to that model, and Automatic.
      const { model_id } = target.prepare("SELECT model_id FROM chats WHERE title = 'Fotosintesi'").get() as { model_id: number }
      expect(model_id).toBe(models[0].id)
      for (const pinned of [model_id, null]) {
        expect(priceOf(models, pinned)).toBeNull()
        expect(estimate(ULTRA_DEFAULTS, priceOf(models, pinned)).micros).toBeNull() // shown as ultra.costUnknown
      }
    })
  })

  describe('refuses, and changes nothing', () => {
    const refused = (file: string, code: string) => {
      const target = db()
      fill(target, 9000)
      const before = Object.keys(MERGED).map((t) => rows(target, t))
      expect(() => importData(target, file, dir, trusted)).toThrow(expect.objectContaining({ code }))
      expect(Object.keys(MERGED).map((t) => rows(target, t))).toEqual(before)
      // nothing left attached ("temp" is the connection's own schema, opened by SQLite for the ALTER TABLE of migration 15)
      expect((target.prepare('PRAGMA database_list').all() as { name: string }[]).map((d) => d.name).filter((n) => n !== 'temp')).toEqual(['main'])
    }
    const tampered = (sql: string) => {
      const { file } = exported()
      const d = new DatabaseSync(file)
      d.exec(sql)
      d.close()
      return file
    }

    it('a file that is not a database, or a database that is not an export', () => {
      writeFileSync(join(dir, 'x.learnaing'), 'not a database at all, just some text that is long enough to look like a header')
      refused(join(dir, 'x.learnaing'), 'notExport')
      db('plain.db').close()
      refused(join(dir, 'plain.db'), 'notExport')
    })
    it('an export from a newer version', () => refused(tampered(`PRAGMA user_version = ${migrations.length + 1}`), 'newer'))
    it('extra triggers or views', () => {
      refused(tampered("CREATE TRIGGER evil AFTER INSERT ON chats BEGIN DELETE FROM messages; END"), 'damaged')
      refused(tampered('CREATE VIEW v AS SELECT 1'), 'damaged')
      // Named like the full-text index's own tables, which the comparison leaves out.
      refused(tampered('CREATE VIEW chunks_fts_x AS SELECT 1'), 'damaged')
      refused(tampered('CREATE TRIGGER chunks_fts_t AFTER DELETE ON chats BEGIN DELETE FROM notes; END'), 'damaged')
    })
    it('values of the wrong type or out of range', () => {
      refused(tampered("UPDATE chats SET title = x'00' WHERE id = 1"), 'damaged')
      refused(tampered('UPDATE messages SET created_at = 9007199254740993 WHERE id = 1'), 'damaged')
      refused(tampered('PRAGMA foreign_keys = OFF; UPDATE chats SET id = 1099511627777 WHERE id = 2'), 'damaged')
    })
    it('a Conoscenza Ultra run whose limits cannot be read', () => refused(tampered("UPDATE ultra_runs SET limits = '{}'"), 'damaged'))
    // Negative spending, or a negative iteration count, would let a resumed run go past the limits the user sees.
    it('a Conoscenza Ultra run with negative or unreadable spending, or a forged checkpoint', () => {
      refused(tampered(`UPDATE ultra_runs SET used = '${JSON.stringify({ ...NO_USE, tokens: -1e12, micros: -1e12 })}'`), 'damaged')
      refused(tampered(`UPDATE ultra_runs SET used = '{}'`), 'damaged')
      const state = { ...freshState('q'), iteration: -1000 }
      refused(tampered(`UPDATE ultra_runs SET state = '${JSON.stringify(state)}'`), 'damaged')
    })
    // Elements reach React as they are (Ultra.tsx, Evidence.tsx): a non-string gap or a null source crashed the chat's page.
    it('a Conoscenza Ultra checkpoint with malformed elements', () => {
      for (const bad of [{ gaps: [{}] }, { sources: [null], pages: [''] }, { queries: [1] }, { evidence: { claims: [null], conflicts: [] } }])
        refused(tampered(`UPDATE ultra_runs SET state = '${JSON.stringify({ ...freshState('q'), ...bad })}'`), 'damaged')
    })
    it('broken links between tables', () => refused(tampered('PRAGMA foreign_keys = OFF; DELETE FROM chats WHERE id = 1'), 'damaged'))
  })
})
