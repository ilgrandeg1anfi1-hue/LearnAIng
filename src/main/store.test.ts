import { DatabaseSync } from 'node:sqlite'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isOldSearxngDefault } from '../shared/presets'
import {
  addDocument,
  addMessage,
  createChat,
  createProvider,
  deleteChat,
  deleteDocument,
  deleteProvider,
  getChat,
  getProviderKey,
  getSearchEngine,
  getSearchKey,
  getSettings,
  listChats,
  listMessages,
  listModels,
  listProviders,
  migrate,
  migrations,
  openDb,
  renameChat,
  searchChunks,
  setChatModel,
  setExerciseAnswer,
  setProviderKey,
  setSearchEngine,
  setSearchKey,
  setSetting,
  syncModels,
  updateModel
} from './store'
import { lessonApp, lessonOf, saveAppProgress } from './store'
import type { Lesson } from '../shared/lesson'
import { RESULTS_MAX } from '../shared/miniapp'
import { createUltraRun, getUltraRun, interruptUltraRuns, openUltraRun, saveUltraState, setUltraStatus, setUltraUsed, ultraView } from './store'
import { plan } from './task'
import { freshState } from './ultra'
import { ULTRA_DEFAULTS } from '../shared/ultra'

const version = (db: DatabaseSync) => Number(db.prepare('PRAGMA user_version').get()?.user_version)
const createChatV1 = (db: DatabaseSync) =>
  Number(db.prepare("INSERT INTO chats (title, created_at, updated_at) VALUES ('old', 1, 1) RETURNING id").get()?.id)
const tables = (db: DatabaseSync) =>
  (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((r) => r.name)

describe('migrations', () => {
  it('15 rebuilds providers for Gemini without losing keys, models or pinned chats, and keeps the cascades', () => {
    const db = new DatabaseSync(':memory:')
    migrate(db, migrations.slice(0, 14))
    db.exec('PRAGMA foreign_keys = ON')
    const p = createProvider(db, { name: 'OpenAI', kind: 'openai-compatible', base_url: 'https://api.openai.com/v1' })
    setProviderKey(db, p.id, new Uint8Array([1, 2, 3]))
    syncModels(db, p.id, [{ name: 'gpt-x', context: 1000 }])
    const model = listModels(db)[0]
    const chat = createChat(db, 'c')
    setChatModel(db, chat.id, model.id)
    expect(() => createProvider(db, { name: 'G', kind: 'gemini', base_url: 'https://generativelanguage.googleapis.com/v1beta' })).toThrow(/CHECK/)

    migrate(db)
    expect(version(db)).toBe(migrations.length)
    expect(Number(db.prepare('PRAGMA foreign_keys').get()?.foreign_keys)).toBe(1) // put back as it was
    expect(listProviders(db)).toEqual([{ ...p, has_key: true }])
    expect([...getProviderKey(db, p.id)!]).toEqual([1, 2, 3])
    expect(listModels(db)).toEqual([model])
    expect(getChat(db, chat.id)?.model_id).toBe(model.id)
    const g = createProvider(db, { name: 'G', kind: 'gemini', base_url: 'https://generativelanguage.googleapis.com/v1beta' })
    expect(g.kind).toBe('gemini')
    expect(() => db.prepare("INSERT INTO providers (name, kind, base_url) VALUES ('x', 'other', 'https://x')").run()).toThrow(/CHECK/)

    deleteProvider(db, p.id)
    expect(getProviderKey(db, p.id)).toBeUndefined()
    expect(listModels(db)).toEqual([])
    expect(getChat(db, chat.id)?.model_id).toBeNull()
  })

  it('a migration that breaks a foreign key is rolled back', () => {
    const db = new DatabaseSync(':memory:')
    migrate(db)
    const bad = [...migrations, 'INSERT INTO provider_keys (provider_id, key) VALUES (999, x\'00\');']
    expect(() => migrate(db, bad)).toThrow(/foreign key/)
    expect(version(db)).toBe(migrations.length)
    expect(db.prepare('SELECT COUNT(*) AS n FROM provider_keys').get()?.n).toBe(0)
  })

  it('15: an error halfway rolls the rebuild back, and the next start completes it', () => {
    const db = new DatabaseSync(':memory:')
    migrate(db, migrations.slice(0, 14))
    const p = createProvider(db, { name: 'OpenAI', kind: 'openai-compatible', base_url: 'https://api.openai.com/v1' })
    setProviderKey(db, p.id, new Uint8Array([7]))
    const before = db.prepare("SELECT sql FROM sqlite_master WHERE name = 'providers'").get()
    expect(() => migrate(db, [...migrations.slice(0, 14), `${migrations[14]}\nINSERT INTO providers (name, kind, base_url) VALUES (NULL, 'x', 'y');`])).toThrow()
    expect(version(db)).toBe(14)
    expect(db.prepare("SELECT sql FROM sqlite_master WHERE name = 'providers'").get()).toEqual(before)
    expect(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'providers_new'").get()).toBeUndefined()
    expect(listProviders(db)).toEqual([{ ...p, has_key: true }])
    migrate(db)
    expect(version(db)).toBe(migrations.length)
    expect([...getProviderKey(db, p.id)!]).toEqual([7])
  })

  it('15: a process killed in the middle of the rebuild leaves version 14 intact, and the next start migrates', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'learnaing-kill-'))
    const file = join(dir, 'learnaing.db')
    const db = new DatabaseSync(file)
    migrate(db, migrations.slice(0, 14))
    const p = createProvider(db, { name: 'OpenAI', kind: 'openai-compatible', base_url: 'https://api.openai.com/v1' })
    setProviderKey(db, p.id, new Uint8Array([1, 2, 3]))
    // Enough rows that a 1-page cache spills the rebuild to the file before the commit: a real half-written state.
    syncModels(db, p.id, Array.from({ length: 2000 }, (_, i) => ({ name: `model-${i}-${'x'.repeat(100)}` })))
    const models = listModels(db)
    db.close()
    const child = spawn(process.execPath, [
      '-e',
      `const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync(process.argv[1]);
       db.exec('PRAGMA foreign_keys = OFF; PRAGMA cache_size = 1; BEGIN IMMEDIATE'); db.exec(process.argv[2]);
       process.stdout.write('ready'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0)`,
      file,
      migrations[14]
    ])
    await new Promise<void>((resolve, reject) => {
      child.stdout.on('data', () => resolve())
      child.on('exit', (code) => reject(new Error(`child exited with ${code}`)))
    })
    expect(existsSync(`${file}-journal`)).toBe(true) // the rebuild is on disk, uncommitted
    child.kill('SIGKILL')
    await new Promise((resolve) => child.on('exit', resolve))

    const after = openDb(file)
    try {
      expect(version(after)).toBe(migrations.length)
      expect(after.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' })
      expect(listProviders(after)).toEqual([{ ...p, has_key: true }])
      expect([...getProviderKey(after, p.id)!]).toEqual([1, 2, 3])
      expect(listModels(after)).toEqual(models)
    } finally {
      after.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('bring a new database to the latest version', () => {
    const db = new DatabaseSync(':memory:')
    migrate(db)
    expect(version(db)).toBe(migrations.length)
    expect(tables(db)).toEqual([
      'chats', 'chunks', 'chunks_fts', 'chunks_fts_config', 'chunks_fts_data', 'chunks_fts_docsize', 'chunks_fts_idx',
      'citations', 'courses', 'documents', 'exercise_answers', 'lesson_progress', 'messages', 'models', 'notes', 'provider_keys', 'providers', 'search_engine', 'search_key',
      'settings', 'sources', 'ultra_runs', 'units'
    ])
  })

  it('upgrade a version 1 database keeping its chats', () => {
    const db = new DatabaseSync(':memory:')
    migrate(db, migrations.slice(0, 1))
    const chat = createChatV1(db)
    migrate(db)
    expect(getChat(db, chat)).toMatchObject({ title: 'old', model_id: null })
  })

  it('are idempotent and keep data', () => {
    const db = new DatabaseSync(':memory:')
    migrate(db)
    createChat(db, 'kept')
    migrate(db)
    expect(listChats(db).map((c) => c.title)).toEqual(['kept'])
  })

  it('roll back a failing step together with its version bump', () => {
    const db = new DatabaseSync(':memory:')
    expect(() => migrate(db, ['CREATE TABLE a (x)', 'CREATE TABLE b (x); NOT SQL'])).toThrow()
    expect(version(db)).toBe(1)
    expect(tables(db)).toEqual(['a'])
  })

  it('report the original error when a step already closed its transaction', () => {
    const db = new DatabaseSync(':memory:')
    // The step rolls back by itself, so a second ROLLBACK would fail and hide the syntax error.
    expect(() => migrate(db, ['CREATE TABLE a (x); ROLLBACK; NOT SQL'])).toThrow(/syntax error/)
    expect(version(db)).toBe(0)
    expect(tables(db)).toEqual([])
  })

  it('refuse a database written by a newer app', () => {
    const db = new DatabaseSync(':memory:')
    db.exec(`PRAGMA user_version = ${migrations.length + 1}`)
    expect(() => migrate(db)).toThrow(/newer/)
  })
})

describe('openDb', () => {
  let dir: string
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'learnaing-'))))
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('persists chats and messages across reopen', () => {
    const file = join(dir, 'test.db')
    const first = openDb(file)
    const chat = createChat(first, 'persisted')
    addMessage(first, chat.id, 'user', 'hello')
    first.close()

    const second = openDb(file)
    expect(listChats(second).map((c) => c.title)).toEqual(['persisted'])
    expect(listMessages(second, chat.id).map((m) => m.content)).toEqual(['hello'])
    second.close()
  })

  it('enables foreign keys on open', () => {
    const db = openDb(join(dir, 'fk.db'))
    expect(db.prepare('PRAGMA foreign_keys').get()?.foreign_keys).toBe(1)
    db.close()
  })

  it('sets a busy timeout so a second app instance waits for the lock', () => {
    const file = join(dir, 'busy.db')
    const db = openDb(file)
    expect(db.prepare('PRAGMA busy_timeout').get()?.timeout).toBe(5000)
    db.close()
  })

  // VACUUM and big sorts would otherwise write a plaintext copy of the data to %TEMP%, outside the data folder.
  it('keeps temporary data in memory', () => {
    const db = openDb(join(dir, 'temp.db'))
    expect(db.prepare('PRAGMA temp_store').get()?.temp_store).toBe(2)
    db.close()
  })
})

describe('secure deletion', () => {
  let dir: string
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'learnaing-'))))
  afterEach(() => rmSync(dir, { recursive: true, force: true }))
  // What someone reading the data folder finds: the whole file, free pages included. Markers are one token each (FTS5 splits on punctuation).
  const onDisk = (file: string, text: string) => readFileSync(file).includes(text)

  it('deleted chats leave no trace in the file', () => {
    const file = join(dir, 'chat.db')
    const db = openDb(file)
    const chat = createChat(db, 'c')
    addMessage(db, chat.id, 'user', 'chatmarkerq7x1')
    db.close()
    expect(onDisk(file, 'chatmarkerq7x1')).toBe(true)

    const reopened = openDb(file)
    deleteChat(reopened, chat.id)
    reopened.close()
    expect(onDisk(file, 'chatmarkerq7x1')).toBe(false)
  })

  it('deleted documents leave no text in the file, nor in the search index', () => {
    const file = join(dir, 'doc.db')
    const db = openDb(file)
    const chat = createChat(db, 'c')
    const doc = addDocument(db, chat.id, { name: 'n', kind: 'txt', size: 1, pages: null }, [{ page: null, text: 'docmarkerw3k9' }])
    db.close()
    expect(onDisk(file, 'docmarkerw3k9')).toBe(true)

    const reopened = openDb(file)
    expect(searchChunks(reopened, chat.id, 'docmarkerw3k9', 5)).toHaveLength(1)
    deleteDocument(reopened, doc.id)
    expect(searchChunks(reopened, chat.id, 'docmarkerw3k9', 5)).toEqual([])
    reopened.close()
    expect(onDisk(file, 'docmarkerw3k9')).toBe(false)
  })

  it('deleted API keys leave no trace in the file', () => {
    const file = join(dir, 'key.db')
    const db = openDb(file)
    const p = createProvider(db, { name: 'p', kind: 'anthropic', base_url: 'https://api.example.com/v1' })
    setProviderKey(db, p.id, new TextEncoder().encode('keymarkerz2x8'))
    db.close()
    expect(onDisk(file, 'keymarkerz2x8')).toBe(true)

    const reopened = openDb(file)
    deleteProvider(reopened, p.id)
    reopened.close()
    expect(onDisk(file, 'keymarkerz2x8')).toBe(false)
  })

  it('vacuums an existing database once on upgrade, wiping what older deletions left in free pages', () => {
    const file = join(dir, 'old.db')
    // The database as version 6 left it: a deleted row stays readable in its free page.
    const old = new DatabaseSync(file)
    migrate(old, migrations.slice(0, 6))
    old.exec('PRAGMA foreign_keys = ON')
    const chat = createChat(old, 'c')
    // Raw insert: addMessage writes columns that version 6 does not have yet.
    old.prepare("INSERT INTO messages (chat_id, role, content, created_at) VALUES (?, 'user', ?, 0)").run(chat.id, 'oldmarkerp5m2')
    old.prepare('DELETE FROM chats WHERE id = ?').run(chat.id)
    old.close()
    expect(onDisk(file, 'oldmarkerp5m2')).toBe(true)

    const upgraded = openDb(file)
    expect(version(upgraded)).toBe(migrations.length)
    upgraded.close()
    expect(onDisk(file, 'oldmarkerp5m2')).toBe(false)
  })
})

describe('repository', () => {
  let db: DatabaseSync
  beforeEach(() => {
    db = new DatabaseSync(':memory:')
    migrate(db)
  })
  afterEach(() => vi.useRealTimers())

  it('creates, renames and lists chats, most recent first', () => {
    const a = createChat(db, 'a')
    const b = createChat(db, 'b')
    expect(a).toMatchObject({ id: expect.any(Number), title: 'a' })
    renameChat(db, a.id, 'a2')
    expect(listChats(db).map((c) => c.title)).toEqual(['b', 'a2'])
    expect(b.created_at).toBe(b.updated_at)
  })

  it('adds messages in order and moves the chat to the top', () => {
    vi.useFakeTimers({ now: 1000, toFake: ['Date'] })
    const a = createChat(db, 'a')
    createChat(db, 'b')
    vi.setSystemTime(2000)
    addMessage(db, a.id, 'user', 'q')
    addMessage(db, a.id, 'assistant', 'r')
    expect(listMessages(db, a.id).map((m) => [m.role, m.content])).toEqual([
      ['user', 'q'],
      ['assistant', 'r']
    ])
    expect(listChats(db)[0]).toMatchObject({ id: a.id, updated_at: 2000 })
  })

  it('keeps which model wrote an answer, a fallback and a cut-off', () => {
    const a = createChat(db, 'a')
    const saved = addMessage(db, a.id, 'assistant', 'r', [], [], { model: 'small-1b', fallback_from: 'big', truncated: true })
    expect(saved).toMatchObject({ model: 'small-1b', fallback_from: 'big', truncated: true })
    addMessage(db, a.id, 'user', 'q')
    expect(listMessages(db, a.id).map(({ model, fallback_from, truncated }) => ({ model, fallback_from, truncated }))).toEqual([
      { model: 'small-1b', fallback_from: 'big', truncated: true },
      { model: null, fallback_from: null, truncated: false }
    ])
  })

  it('keeps the claim check of a research answer; other messages have none (ADR 017)', () => {
    const a = createChat(db, 'a')
    const evidence = {
      claims: [{ text: 'C.', kind: 'fact' as const, verified: true, quotes: [{ n: 1, quote: 'q', found: true, before: 'b', match: 'm', after: 'a' }] }],
      conflicts: []
    }
    const r = addMessage(db, a.id, 'assistant', 'r', [], [{ n: 1, url: 'https://a.example/', title: 'A', text: 't' }], { evidence })
    addMessage(db, a.id, 'user', 'q')
    expect(r.evidence).toEqual(evidence)
    expect(listMessages(db, a.id).map((m) => m.evidence)).toEqual([evidence, null])
  })

  it('keeps the task behind an answer and the answers to its exercises, last one wins (ADR 016)', () => {
    const a = createChat(db, 'a')
    const task = plan('Dammi 3 esercizi sulle frazioni', { mode: 'auto', followUp: false, documents: false, engine: false })
    const q = addMessage(db, a.id, 'user', 'q')
    const r = addMessage(db, a.id, 'assistant', 'r', [], [], { model: 'm', task })
    expect(r).toMatchObject({ task, answers: [] })
    expect(setExerciseAnswer(db, r.id, 1, 2)).toBe(true)
    expect(setExerciseAnswer(db, r.id, 0, -1)).toBe(true)
    expect(setExerciseAnswer(db, r.id, 1, 0)).toBe(true)
    expect(setExerciseAnswer(db, q.id, 0, 0)).toBe(false) // a question has no exercises
    expect(setExerciseAnswer(db, 999, 0, 0)).toBe(false)
    expect(listMessages(db, a.id).map((m) => [m.task, m.answers])).toEqual([
      [null, []],
      [task, [{ block: 0, choice: -1 }, { block: 1, choice: 0 }]]
    ])
    // A task that no longer validates (hand-edited, or from a newer app) reads as none rather than breaking the chat.
    db.prepare("UPDATE messages SET task = '{\"intents\":[\"magic\"]}' WHERE id = ?").run(r.id)
    expect(listMessages(db, a.id)[1].task).toBeNull()
    deleteChat(db, a.id)
    expect(db.prepare('SELECT count(*) AS n FROM exercise_answers').get()?.n).toBe(0)
  })

  it('keeps a lesson and what the student did in its mini-apps; only mini-app steps of a lesson take it (ADR 019)', () => {
    const a = createChat(db, 'a')
    const lesson: Lesson = {
      title: 'T',
      goal: 'G',
      level: 2,
      missing: 0,
      steps: [
        { kind: 'explain', title: 'a', text: 'x' },
        { kind: 'simulation', title: 'b', text: 'y', brief: 'z', html: '<p>sim</p>' }
      ]
    }
    const plain = addMessage(db, a.id, 'assistant', 'r')
    const r = addMessage(db, a.id, 'assistant', '# T', [], [], { lesson })
    expect(r).toMatchObject({ lesson, progress: [] })
    expect(lessonApp(db, r.id, 1)).toBe('<p>sim</p>')
    expect(lessonApp(db, r.id, 0)).toBeUndefined() // not a mini-app
    expect(saveAppProgress(db, r.id, 1, { correct: true })).toBe(true)
    expect(saveAppProgress(db, r.id, 1, { correct: false })).toBe(true)
    expect(saveAppProgress(db, r.id, 1, { correct: true })).toBe(true)
    expect(saveAppProgress(db, r.id, 1, { state: '{"n":4}' })).toBe(true)
    for (const [id, step] of [[r.id, 0], [r.id, 2], [plain.id, 1], [999, 1]]) expect(saveAppProgress(db, id, step, { correct: true })).toBe(false)
    expect(listMessages(db, a.id).map((m) => [m.lesson, m.progress])).toEqual([
      [null, []],
      [lesson, [{ step: 1, state: '{"n":4}', right: 2, wrong: 1 }]]
    ])
    expect(lessonOf(db, r.id)).toEqual({ lesson, answers: [], progress: [{ step: 1, state: '{"n":4}', right: 2, wrong: 1 }] })
    expect(lessonOf(db, plain.id)).toBeUndefined()
    // Counts are capped: a looping mini-app cannot grow them forever.
    db.prepare('UPDATE lesson_progress SET right = ?').run(RESULTS_MAX)
    saveAppProgress(db, r.id, 1, { correct: true })
    expect(lessonOf(db, r.id)?.progress[0].right).toBe(RESULTS_MAX)
    // A lesson that no longer validates reads as none: its text still shows, its mini-apps are not served.
    db.prepare(`UPDATE messages SET lesson = '{"title":"T","steps":[{"kind":"html"}]}' WHERE id = ?`).run(r.id)
    expect(listMessages(db, a.id)[1].lesson).toBeNull()
    expect(lessonApp(db, r.id, 1)).toBeUndefined()
    deleteChat(db, a.id)
    expect(db.prepare('SELECT count(*) AS n FROM lesson_progress').get()?.n).toBe(0)
  })

  it('rejects messages for a missing chat or with an unknown role', () => {
    expect(() => addMessage(db, 999, 'user', 'x')).toThrow()
    const a = createChat(db, 'a')
    expect(() => addMessage(db, a.id, 'system' as 'user', 'x')).toThrow()
    expect(listMessages(db, a.id)).toEqual([])
  })

  it('deletes a chat with its messages only', () => {
    const a = createChat(db, 'a')
    const b = createChat(db, 'b')
    addMessage(db, a.id, 'user', 'gone')
    addMessage(db, b.id, 'user', 'stays')
    deleteChat(db, a.id)
    expect(listChats(db).map((c) => c.id)).toEqual([b.id])
    expect(db.prepare('SELECT count(*) AS n FROM messages').get()?.n).toBe(1)
  })

  it('stores settings as upserts', () => {
    expect(getSettings(db)).toEqual({})
    setSetting(db, 'theme', 'dark')
    setSetting(db, 'theme', 'light')
    setSetting(db, 'language', 'en')
    expect(getSettings(db)).toEqual({ theme: 'light', language: 'en' })
  })
})

describe('providers and models', () => {
  let db: DatabaseSync
  beforeEach(() => {
    db = new DatabaseSync(':memory:')
    migrate(db)
  })
  const cloud = { name: 'Cloud', kind: 'anthropic', base_url: 'https://api.example.com/v1' } as const
  const local = { name: 'Local', kind: 'openai-compatible', base_url: 'http://127.0.0.1:11434/v1' } as const
  const secret = new Uint8Array([1, 2, 3, 250])

  it('lists providers with key status and locality, never the key', () => {
    const p = createProvider(db, cloud)
    createProvider(db, local)
    expect(p).toEqual({ id: p.id, ...cloud, has_key: false, local: false })
    setProviderKey(db, p.id, secret)
    expect(getProviderKey(db, p.id)).toEqual(secret)
    const listed = listProviders(db)
    expect(listed.map((x) => [x.name, x.has_key, x.local])).toEqual([
      ['Cloud', true, false],
      ['Local', false, true]
    ])
    expect(JSON.stringify(listed)).not.toContain('250')
    expect(Object.keys(listed[0]).sort()).toEqual(['base_url', 'has_key', 'id', 'kind', 'local', 'name'])
    setProviderKey(db, p.id, null)
    expect(getProviderKey(db, p.id)).toBeUndefined()
    expect(listProviders(db)[0].has_key).toBe(false)
  })

  it('syncs models: new ones disabled with listing metadata, edits kept, vanished ones removed', () => {
    const p = createProvider(db, cloud)
    syncModels(db, p.id, [{ name: 'a', context: 1000 }, { name: 'b', costIn: 1, costOut: 2, json: false }, { name: 'gone' }])
    const a = listModels(db).find((m) => m.name === 'a')!
    expect(a).toMatchObject({ provider: 'Cloud', kind: 'anthropic', enabled: false, context: 1000, cost_in: null, json: true, local: false })
    expect(listModels(db).find((m) => m.name === 'b')).toMatchObject({ cost_in: 1, cost_out: 2, json: false })

    updateModel(db, a.id, { enabled: true, context: 2000, cost_in: 3, cost_out: 4, json: false })
    syncModels(db, p.id, [{ name: 'a', context: 9999 }, { name: 'b' }, { name: 'new' }])
    expect(listModels(db).map((m) => m.name)).toEqual(['a', 'b', 'new'])
    expect(listModels(db)[0]).toMatchObject({ id: a.id, enabled: true, context: 2000, cost_in: 3, cost_out: 4, json: false })
  })

  it('deleting a provider removes its key and models and sends its chats back to automatic', () => {
    const p = createProvider(db, cloud)
    const other = createProvider(db, local)
    setProviderKey(db, p.id, secret)
    syncModels(db, p.id, [{ name: 'a' }])
    syncModels(db, other.id, [{ name: 'b' }])
    const chat = createChat(db, 'c')
    setChatModel(db, chat.id, listModels(db)[0].id)
    expect(getChat(db, chat.id)?.model_id).toBe(listModels(db)[0].id)

    deleteProvider(db, p.id)
    expect(getProviderKey(db, p.id)).toBeUndefined()
    expect(db.prepare('SELECT count(*) AS n FROM provider_keys').get()?.n).toBe(0)
    expect(listModels(db).map((m) => m.name)).toEqual(['b'])
    expect(getChat(db, chat.id)?.model_id).toBeNull()
  })

  it('rejects a chat model that does not exist', () => {
    const chat = createChat(db, 'c')
    expect(() => setChatModel(db, chat.id, 999)).toThrow()
  })
})

describe('research storage', () => {
  it('saves the sources of a report with it, and drops them with the chat', () => {
    const db = new DatabaseSync(':memory:')
    migrate(db)
    db.exec('PRAGMA foreign_keys = ON')
    const chat = createChat(db, 'r')
    const sources = [
      { n: 1, url: 'https://a.example/x', title: 'A', text: 'fact a' },
      { n: 2, url: 'https://b.example/y', title: 'B', text: 'fact b' }
    ]
    addMessage(db, chat.id, 'user', 'q')
    const report = addMessage(db, chat.id, 'assistant', 'r [1]', [{ n: 1, document: 'A', page: null, text: 'fact a' }], sources)
    expect(report.sources).toEqual(sources)
    const [question, saved] = listMessages(db, chat.id)
    expect(question.sources).toEqual([])
    expect(saved.sources).toEqual(sources)
    expect(saved.citations).toEqual([{ n: 1, document: 'A', page: null, text: 'fact a' }])
    deleteChat(db, chat.id)
    expect(db.prepare('SELECT count(*) AS n FROM sources').get()?.n).toBe(0)
  })

  it('keeps one search engine, and drops its key whenever the engine is replaced', () => {
    const db = new DatabaseSync(':memory:')
    migrate(db)
    db.exec('PRAGMA foreign_keys = ON')
    expect(getSearchEngine(db)).toBeNull()
    expect(() => setSearchKey(db, new Uint8Array([1]))).toThrow() // no engine yet
    setSearchEngine(db, { kind: 'brave', base_url: 'https://api.search.brave.com/res/v1' })
    setSearchKey(db, new Uint8Array([1, 2, 3]))
    expect(getSearchEngine(db)).toEqual({ kind: 'brave', base_url: 'https://api.search.brave.com/res/v1', has_key: true })
    expect(getSearchKey(db)).toEqual(new Uint8Array([1, 2, 3]))
    // Same kind, other host: the key must not follow it there.
    setSearchEngine(db, { kind: 'brave', base_url: 'https://evil.example/v1' })
    expect(getSearchEngine(db)).toEqual({ kind: 'brave', base_url: 'https://evil.example/v1', has_key: false })
    expect(getSearchKey(db)).toBeUndefined()
    setSearchEngine(db, null)
    expect(getSearchEngine(db)).toBeNull()
  })

  it('migration 14: a saved SearXNG is never replaced, not even at the old pre-filled address; that one is recognized', () => {
    for (const [base_url, old] of [
      ['http://127.0.0.1:8888', true],
      ['http://localhost:8888', true],
      ['http://127.0.0.1:8888/', true],
      ['http://127.0.0.1:8080', false],
      ['https://searx.example.org', false]
    ] as const) {
      const db = new DatabaseSync(':memory:')
      migrate(db, migrations.slice(0, 13))
      setSearchEngine(db, { kind: 'searxng', base_url })
      migrate(db)
      expect(getSearchEngine(db)).toMatchObject({ kind: 'searxng', base_url })
      expect(isOldSearxngDefault(getSearchEngine(db)), base_url).toBe(old)
    }
    expect(isOldSearxngDefault(null)).toBe(false)
    expect(isOldSearxngDefault({ kind: 'brave', base_url: 'http://127.0.0.1:8888' })).toBe(false)
  })

  it('Conoscenza Ultra runs: checkpoint and spending saved apart, interrupted at startup, gone with the chat', () => {
    const db = new DatabaseSync(':memory:')
    migrate(db)
    db.exec('PRAGMA foreign_keys = ON')
    const chat = createChat(db, 'u')
    const run = createUltraRun(db, chat.id, 'Perché?', ULTRA_DEFAULTS)
    expect(run).toMatchObject({ status: 'running', state: null, used: { tokens: 0, micros: 0, ms: 0, calls: 0 } })
    const state = { ...freshState('Perché?'), iteration: 1, sources: [{ n: 1, url: 'https://a.example/', title: 'A', text: 'fatto' }], pages: ['pagina'], gaps: ['lacuna'] }
    state.used = { tokens: 100, micros: 5, ms: 1_000, calls: 3 }
    saveUltraState(db, run.id, state)
    setUltraUsed(db, run.id, { tokens: 150, micros: 7, ms: 1_200, calls: 4 }) // a call after the checkpoint
    const saved = getUltraRun(db, run.id)!
    expect(saved.state).toEqual(state)
    expect(saved.used.tokens).toBe(150)
    expect(ultraView(saved)).toMatchObject({ iteration: 2, sources: [{ url: 'https://a.example/', title: 'A' }], gaps: ['lacuna'] })
    interruptUltraRuns(db) // the app starts again: nothing is running
    expect(openUltraRun(db, chat.id)?.status).toBe('interrupted')
    setUltraStatus(db, run.id, 'done')
    expect(openUltraRun(db, chat.id)).toBeUndefined()
    // A damaged checkpoint is dropped, not half used.
    db.prepare('UPDATE ultra_runs SET state = ? WHERE id = ?').run('{"iteration": 1, "sources": []}', run.id)
    expect(getUltraRun(db, run.id)!.state).toBeNull()
    // Negative spending or iterations (an edited database) would widen the budgets: no checkpoint, and (QA #80) unreadable
    // spending counts as every budget spent, never as nothing spent.
    const spentAll = { tokens: ULTRA_DEFAULTS.tokens, micros: ULTRA_DEFAULTS.cost * 1e6, ms: ULTRA_DEFAULTS.minutes * 60_000, calls: 0 }
    db.prepare('UPDATE ultra_runs SET used = ?, state = ? WHERE id = ?').run(JSON.stringify({ tokens: -1e9, micros: 0, ms: 0, calls: 0 }), JSON.stringify({ ...state, iteration: -5 }), run.id)
    expect(getUltraRun(db, run.id)).toMatchObject({ used: spentAll, state: null })
    db.prepare('UPDATE ultra_runs SET used = ? WHERE id = ?').run('not json', run.id)
    expect(getUltraRun(db, run.id)!.used).toEqual(spentAll)
    // QA #86: unreadable limits close the run as failed instead of failing every opening of its chat.
    setUltraStatus(db, run.id, 'interrupted')
    db.prepare('UPDATE ultra_runs SET limits = ? WHERE id = ?').run('{}', run.id)
    expect(openUltraRun(db, chat.id)).toBeUndefined()
    expect(db.prepare('SELECT status FROM ultra_runs WHERE id = ?').get(run.id)).toEqual({ status: 'failed' })
    // A new run replaces one left interrupted in the same chat (not in others): only one is open, and it is the new one.
    const old = createUltraRun(db, chat.id, 'Prima?', ULTRA_DEFAULTS)
    setUltraStatus(db, old.id, 'interrupted')
    const other = createChat(db, 'v')
    const elsewhere = createUltraRun(db, other.id, 'Altro?', ULTRA_DEFAULTS)
    setUltraStatus(db, elsewhere.id, 'interrupted')
    const next = createUltraRun(db, chat.id, 'E poi?', ULTRA_DEFAULTS)
    expect(getUltraRun(db, old.id)?.status).toBe('cancelled')
    expect(openUltraRun(db, chat.id)?.id).toBe(next.id)
    expect(openUltraRun(db, other.id)?.id).toBe(elsewhere.id)
    deleteChat(db, other.id)
    deleteChat(db, chat.id)
    expect(db.prepare('SELECT count(*) AS n FROM ultra_runs').get()?.n).toBe(0)
  })
})
