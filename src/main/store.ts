// SQLite storage (main process only). The renderer reaches it exclusively through the IPC handlers in index.ts.
import { DatabaseSync } from 'node:sqlite'
import { indexText, type Excerpt, type Part } from './docs'
import type { Discovered, Kind } from './providers'
import type { Source } from './research'
import type { SearchKind } from './search'
import { toTask, type Task } from './task'
import { toLesson } from './learn'
import type { Lesson } from '../shared/lesson'
import { RESULTS_MAX, type AppProgress } from '../shared/miniapp'
import { isEvidence, parseEvidence, type Evidence } from './verify'
import type { Unit, UnitStatus } from '../shared/study'
import { isLocalUrl, type ModelMeta, type ProviderInput } from './security'
import { isUltraLimits, type UltraLimits, type UltraStatus, type UltraView, type Used } from '../shared/ultra'
import type { UltraState } from './ultra'

/** `model_id`: model chosen by hand for this chat; null = automatic (router). */
export type Chat = { id: number; title: string; created_at: number; updated_at: number; model_id: number | null }
export type Role = 'user' | 'assistant'
/** An excerpt an answer cited as [n], copied when the answer was saved: it survives the document's deletion. */
export type Citation = Excerpt & { n: number }
/**
 * How an answer was made, shown under it: `model` = the model(s) that wrote it; `fallback_from` = Automatic's first choice
 * when it failed and another model answered; `truncated` = cut off at the token limit; `task` = what the task engine chose
 * for it (task.ts; null before 0.6); `evidence` = the checked claims of a research answer (verify.ts; null elsewhere);
 * `lesson` = an interactive lesson (learn.ts, ADR 019; null for other answers). Null/false on user messages.
 */
export type Reply = { model: string | null; fallback_from: string | null; truncated: boolean; task: Task | null; evidence: Evidence | null; lesson?: Lesson | null }
/** The student's answer to the exercise block number `block` of an answer: the option picked, or -1 = solution shown. */
export type ExerciseAnswer = { block: number; choice: number }
/**
 * `sources`: the web pages a research report was written from, [n] = sources[n - 1]; empty for chat answers.
 * `progress`: what the student did in the lesson's mini-apps (saved state, right and wrong checks), by step.
 */
export type Message = Omit<Reply, 'lesson'> & {
  lesson: Lesson | null
  progress: AppProgress[]
  id: number
  chat_id: number
  role: Role
  content: string
  created_at: number
  citations: Citation[]
  sources: Source[]
  answers: ExerciseAnswer[]
}
/** The configured web search engine: whether a key exists, never the key. */
export type SearchEngine = { kind: SearchKind; base_url: string; has_key: boolean }
/** An uploaded file of one chat; its text lives in `chunks`. `pages` only for PDFs. */
export type Document = { id: number; chat_id: number; name: string; kind: string; size: number; pages: number | null; chunks: number; created_at: number }
/** A chunk found by a search, best first. */
export type Hit = Excerpt & { id: number }
/** What the renderer may see of a provider: whether a key exists, never the key. */
export type Provider = { id: number; name: string; kind: Kind; base_url: string; has_key: boolean; local: boolean }
/**
 * Registry entry: a provider's model with its metadata (null = unknown).
 * Last check: `checked_at` null = never checked; `check_error` null = it answered, else why it did not.
 */
export type Model = ModelMeta & {
  id: number
  provider_id: number
  provider: string
  kind: Kind
  base_url: string
  name: string
  local: boolean
  checked_at: number | null
  check_error: string | null
}

/** Append-only: never edit a shipped migration, add a new one. Index + 1 = PRAGMA user_version. */
export const migrations = [
  `CREATE TABLE chats (
     id INTEGER PRIMARY KEY,
     title TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   );
   CREATE TABLE messages (
     id INTEGER PRIMARY KEY,
     chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
     role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
     content TEXT NOT NULL,
     created_at INTEGER NOT NULL
   );
   CREATE INDEX messages_by_chat ON messages(chat_id, id);
   CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);`,
  // Keys live in their own table so no query on providers can return them by accident.
  // A provider's endpoint never changes (delete and re-add): a stored key cannot be redirected to another host.
  `CREATE TABLE providers (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL,
     kind TEXT NOT NULL CHECK (kind IN ('openai-compatible', 'anthropic')),
     base_url TEXT NOT NULL
   );
   CREATE TABLE provider_keys (
     provider_id INTEGER PRIMARY KEY REFERENCES providers(id) ON DELETE CASCADE,
     key BLOB NOT NULL
   );
   CREATE TABLE models (
     id INTEGER PRIMARY KEY,
     provider_id INTEGER NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
     name TEXT NOT NULL,
     enabled INTEGER NOT NULL DEFAULT 0,
     context INTEGER,
     cost_in REAL,
     cost_out REAL,
     json INTEGER NOT NULL DEFAULT 1,
     UNIQUE (provider_id, name)
   );
   ALTER TABLE chats ADD COLUMN model_id INTEGER REFERENCES models(id) ON DELETE SET NULL;`,
  `ALTER TABLE models ADD COLUMN checked_at INTEGER;
   ALTER TABLE models ADD COLUMN check_error TEXT;`,
  // External-content FTS5 over chunks, kept in step by triggers (they also fire on the cascades from chats and documents).
  `CREATE TABLE documents (
     id INTEGER PRIMARY KEY,
     chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
     name TEXT NOT NULL,
     kind TEXT NOT NULL,
     size INTEGER NOT NULL,
     pages INTEGER,
     created_at INTEGER NOT NULL
   );
   CREATE INDEX documents_by_chat ON documents(chat_id);
   CREATE TABLE chunks (
     id INTEGER PRIMARY KEY,
     document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
     page INTEGER,
     text TEXT NOT NULL
   );
   CREATE INDEX chunks_by_document ON chunks(document_id);
   CREATE VIRTUAL TABLE chunks_fts USING fts5(text, content='chunks', content_rowid='id', tokenize='unicode61 remove_diacritics 2');
   CREATE TRIGGER chunks_ai AFTER INSERT ON chunks BEGIN
     INSERT INTO chunks_fts (rowid, text) VALUES (new.id, new.text);
   END;
   CREATE TRIGGER chunks_ad AFTER DELETE ON chunks BEGIN
     INSERT INTO chunks_fts (chunks_fts, rowid, text) VALUES ('delete', old.id, old.text);
   END;
   CREATE TABLE citations (
     message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
     n INTEGER NOT NULL,
     document TEXT NOT NULL,
     page INTEGER,
     text TEXT NOT NULL,
     PRIMARY KEY (message_id, n)
   );`,
  // 5: CJK search. The index stores indexText(text) (one token per CJK character), so it can no longer be an external-content
  // index over chunks.text: it becomes contentless, filled and emptied by the triggers.
  `DROP TRIGGER chunks_ai;
   DROP TRIGGER chunks_ad;
   DROP TABLE chunks_fts;
   CREATE VIRTUAL TABLE chunks_fts USING fts5(text, content='', contentless_delete=1, tokenize='unicode61 remove_diacritics 2');
   CREATE TRIGGER chunks_ai AFTER INSERT ON chunks BEGIN
     INSERT INTO chunks_fts (rowid, text) VALUES (new.id, index_text(new.text));
   END;
   CREATE TRIGGER chunks_ad AFTER DELETE ON chunks BEGIN
     DELETE FROM chunks_fts WHERE rowid = old.id;
   END;
   INSERT INTO chunks_fts (rowid, text) SELECT id, index_text(text) FROM chunks;`,
  // 6: web research. One search engine (one row), its key in its own table like the providers' keys; the sources of each report.
  `CREATE TABLE search_engine (
     id INTEGER PRIMARY KEY CHECK (id = 1),
     kind TEXT NOT NULL CHECK (kind IN ('brave', 'searxng')),
     base_url TEXT NOT NULL
   );
   CREATE TABLE search_key (
     id INTEGER PRIMARY KEY CHECK (id = 1) REFERENCES search_engine(id) ON DELETE CASCADE,
     key BLOB NOT NULL
   );
   CREATE TABLE sources (
     message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
     n INTEGER NOT NULL,
     url TEXT NOT NULL,
     title TEXT NOT NULL,
     text TEXT NOT NULL,
     PRIMARY KEY (message_id, n)
   );`,
  // 7: no schema change. openDb VACUUMs once when it upgrades to this version (see VACUUM_VERSION).
  '-- no schema change: VACUUM on upgrade, see openDb',
  // 8: which model wrote each answer, and whether it was a fallback or cut off (ADR 013).
  `ALTER TABLE messages ADD COLUMN model TEXT;
   ALTER TABLE messages ADD COLUMN fallback_from TEXT;
   ALTER TABLE messages ADD COLUMN truncated INTEGER NOT NULL DEFAULT 0;`,
  // 9: study courses (ADR 015). A topic's chat is an ordinary chat; deleting the course deletes it in code (deleteCourse).
  `CREATE TABLE courses (
     id INTEGER PRIMARY KEY,
     title TEXT NOT NULL,
     goal TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   );
   CREATE TABLE units (
     id INTEGER PRIMARY KEY,
     course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
     parent_id INTEGER REFERENCES units(id) ON DELETE CASCADE,
     position INTEGER NOT NULL,
     title TEXT NOT NULL,
     summary TEXT NOT NULL DEFAULT '',
     status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'studying', 'understood', 'review')),
     gaps TEXT NOT NULL DEFAULT '',
     chat_id INTEGER UNIQUE REFERENCES chats(id) ON DELETE SET NULL,
     updated_at INTEGER NOT NULL
   );
   CREATE INDEX units_by_course ON units(course_id, parent_id, position);
   CREATE TABLE notes (
     id INTEGER PRIMARY KEY,
     course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
     unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
     title TEXT NOT NULL,
     content TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   );
   CREATE INDEX notes_by_course ON notes(course_id, id);`,
  // 10: the task behind each answer (JSON, task.ts) and the student's answers to its exercises (ADR 016).
  `ALTER TABLE messages ADD COLUMN task TEXT;
   CREATE TABLE exercise_answers (
     message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
     block INTEGER NOT NULL,
     choice INTEGER NOT NULL,
     PRIMARY KEY (message_id, block)
   );`,
  // 11: the verification of a research answer (JSON, verify.ts; ADR 017).
  'ALTER TABLE messages ADD COLUMN evidence TEXT;',
  // 12: Conoscenza Ultra runs (ADR 018). `state`: the checkpoint of the last iteration (JSON, ultra.ts); `used`: spending
  // saved after every model call, possibly ahead of the checkpoint. The question is here until the run saves its messages.
  `CREATE TABLE ultra_runs (
     id INTEGER PRIMARY KEY,
     chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
     question TEXT NOT NULL,
     limits TEXT NOT NULL,
     status TEXT NOT NULL CHECK (status IN ('running', 'interrupted', 'done', 'cancelled', 'failed')),
     state TEXT,
     used TEXT NOT NULL,
     error TEXT,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   );
   CREATE INDEX ultra_runs_by_chat ON ultra_runs(chat_id, id);`,
  // 13: interactive lessons (ADR 019): the lesson of an answer (JSON, learn.ts), and per mini-app step what the student
  // did in it. A lesson's quiz answers go to exercise_answers, with the step number as the block.
  `ALTER TABLE messages ADD COLUMN lesson TEXT;
   CREATE TABLE lesson_progress (
     message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
     step INTEGER NOT NULL,
     state TEXT,
     right INTEGER NOT NULL DEFAULT 0,
     wrong INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (message_id, step)
   );`,
  // 14: nothing. Pre-release builds deleted the old pre-filled SearXNG address (127.0.0.1:8888) here; it may be the
  // user's own server, so it now stays, and the app explains it instead (isOldSearxngDefault, ADR 021).
  `SELECT 1;`,
  // 15: the Gemini protocol (ADR 022). A CHECK cannot be altered: the table is rebuilt (SQLite's procedure, foreign keys
  // off while it runs, see migrate) with the same ids, so provider_keys, models and chats keep pointing at their rows.
  `CREATE TABLE providers_new (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL,
     kind TEXT NOT NULL CHECK (kind IN ('openai-compatible', 'anthropic', 'gemini')),
     base_url TEXT NOT NULL
   );
   INSERT INTO providers_new (id, name, kind, base_url) SELECT id, name, kind, base_url FROM providers;
   DROP TABLE providers;
   ALTER TABLE providers_new RENAME TO providers;`
]

/** Version of the migration above: openDb VACUUMs an existing database once when it upgrades to it. */
const VACUUM_VERSION = 7

/**
 * Runs `fn` in a write transaction. IMMEDIATE takes the write lock up front, so a second instance waits (busy timeout)
 * instead of failing halfway. ROLLBACK only if a transaction is still open: SQLite may already have rolled it back
 * after an error, and a failing ROLLBACK must not hide the original error.
 */
export function transaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (e) {
    if (db.isTransaction) {
      try {
        db.exec('ROLLBACK')
      } catch {
        // Keep the original error below.
      }
    }
    throw e
  }
}

/**
 * Applies pending migrations, each in its own transaction together with the version bump. Foreign keys are off while
 * they run (a table others reference can be rebuilt without its DROP cascading to them) and checked before each commit.
 */
export function migrate(db: DatabaseSync, steps: string[] = migrations): void {
  // Used by the chunks triggers on every insert, so every connection that migrates (the app's, the tests') registers it.
  db.function('index_text', { deterministic: true }, (text) => indexText(String(text)))
  // The pragma is a no-op inside a transaction: set out here, and put back as it was.
  const keys = Number(db.prepare('PRAGMA foreign_keys').get()?.foreign_keys)
  db.exec('PRAGMA foreign_keys = OFF')
  try {
    // The version is read inside the write lock: a second instance starting at the same time skips what the first applied.
    let pending = true
    while (pending) {
      pending = transaction(db, () => {
        const version = Number(db.prepare('PRAGMA user_version').get()?.user_version)
        // An older app must not touch a database written by a newer one.
        if (version > steps.length) throw new Error(`Database version ${version} is newer than this app (${steps.length})`)
        if (version === steps.length) return false
        db.exec(steps[version])
        if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error(`Migration ${version + 1} broke a foreign key`)
        db.exec(`PRAGMA user_version = ${version + 1}`)
        return true
      })
    }
  } finally {
    db.exec(`PRAGMA foreign_keys = ${keys ? 'ON' : 'OFF'}`)
  }
}

export function openDb(file: string): DatabaseSync {
  // The busy timeout waits for a second app instance's write instead of failing at once with "database is locked".
  const db = new DatabaseSync(file, { timeout: 5000 })
  try {
    // Cascades (chat messages, provider keys and models) depend on this; set it explicitly rather than rely on the default.
    db.exec('PRAGMA foreign_keys = ON')
    // Per connection, so set on every open: deleted content is overwritten with zeros instead of left in free space.
    db.exec('PRAGMA secure_delete = ON')
    // VACUUM's copy, sorts and temporary indexes stay in memory: on disk they would be plaintext copies in %TEMP%.
    db.exec('PRAGMA temp_store = MEMORY')
    const before = Number(db.prepare('PRAGMA user_version').get()?.user_version)
    migrate(db)
    // Secure deletion only reaches pages written from now on: VACUUM rewrites the file without the old free pages.
    if (before > 0 && before < VACUUM_VERSION) db.exec('VACUUM')
  } catch (e) {
    db.close()
    throw e
  }
  return db
}

/** The general history: chats of course topics are listed under their course instead. */
export function listChats(db: DatabaseSync): Chat[] {
  return db
    .prepare('SELECT * FROM chats WHERE id NOT IN (SELECT chat_id FROM units WHERE chat_id IS NOT NULL) ORDER BY updated_at DESC, id DESC')
    .all() as Chat[]
}

export function createChat(db: DatabaseSync, title: string): Chat {
  const now = Date.now()
  return db.prepare('INSERT INTO chats (title, created_at, updated_at) VALUES (?, ?, ?) RETURNING *').get(title, now, now) as Chat
}

export function renameChat(db: DatabaseSync, id: number, title: string): void {
  db.prepare('UPDATE chats SET title = ? WHERE id = ?').run(title, id)
}

/** The FTS index keeps a deleted chunk's terms until its segments merge; optimize merges them now. */
function optimizeIndex(db: DatabaseSync): void {
  db.exec("INSERT INTO chunks_fts (chunks_fts) VALUES ('optimize')")
}

/** Messages go with the chat (ON DELETE CASCADE), and so do its documents' chunks. */
export function deleteChat(db: DatabaseSync, id: number): void {
  transaction(db, () => {
    db.prepare('DELETE FROM chats WHERE id = ?').run(id)
    optimizeIndex(db)
  })
}

export function listMessages(db: DatabaseSync, chatId: number): Message[] {
  const messages = db.prepare('SELECT * FROM messages WHERE chat_id = ? ORDER BY id').all(chatId) as Row[]
  const citations = db
    .prepare('SELECT c.* FROM citations c JOIN messages m ON m.id = c.message_id WHERE m.chat_id = ? ORDER BY c.message_id, c.n')
    .all(chatId) as (Citation & { message_id: number })[]
  const sources = db
    .prepare('SELECT s.* FROM sources s JOIN messages m ON m.id = s.message_id WHERE m.chat_id = ? ORDER BY s.message_id, s.n')
    .all(chatId) as (Source & { message_id: number })[]
  const answers = db
    .prepare('SELECT a.* FROM exercise_answers a JOIN messages m ON m.id = a.message_id WHERE m.chat_id = ? ORDER BY a.message_id, a.block')
    .all(chatId) as (ExerciseAnswer & { message_id: number })[]
  const progress = db
    .prepare('SELECT p.* FROM lesson_progress p JOIN messages m ON m.id = p.message_id WHERE m.chat_id = ? ORDER BY p.message_id, p.step')
    .all(chatId) as (AppProgress & { message_id: number })[]
  // Grouped once by message: filtering the whole chat's rows for each message grew quadratically with long chats.
  const of = <R extends { message_id: number }>(rows: R[]) => {
    const by = new Map<number, R[]>()
    for (const r of rows) {
      if (!by.has(r.message_id)) by.set(r.message_id, [])
      by.get(r.message_id)!.push(r)
    }
    return by
  }
  const [p, c, s, a] = [of(progress), of(citations), of(sources), of(answers)]
  return messages.map((m) => ({
    ...m,
    truncated: Boolean(m.truncated),
    task: parseTask(m.task),
    evidence: parseEvidence(m.evidence),
    lesson: parseLesson(m.lesson),
    progress: (p.get(m.id) ?? []).map(({ step, state, right, wrong }) => ({ step, state, right, wrong })),
    citations: (c.get(m.id) ?? []).map(({ n, document, page, text }) => ({ n, document, page, text })),
    sources: (s.get(m.id) ?? []).map(({ n, url, title, text }) => ({ n, url, title, text })),
    answers: (a.get(m.id) ?? []).map(({ block, choice }) => ({ block, choice }))
  }))
}

type Row = Omit<Message, 'citations' | 'sources' | 'truncated' | 'task' | 'evidence' | 'answers' | 'lesson' | 'progress'> & {
  truncated: number
  task: string | null
  evidence: string | null
  lesson: string | null
}

/** The saved lesson of an answer; one that does not parse or validate reads as none (the answer's text still shows). */
function parseLesson(json: string | null): Lesson | null {
  if (!json) return null
  try {
    return toLesson(JSON.parse(json))
  } catch {
    return null
  }
}

/** The saved task of an answer; one that does not parse or validate reads as none. */
function parseTask(json: string | null): Task | null {
  if (!json) return null
  try {
    return toTask(JSON.parse(json))
  } catch {
    return null
  }
}

/** Throws if the chat does not exist (foreign key). Bumps the chat to the top of the list. */
export function addMessage(
  db: DatabaseSync,
  chatId: number,
  role: Role,
  content: string,
  citations: Citation[] = [],
  sources: Source[] = [],
  reply: Partial<Reply> = {}
): Message {
  const now = Date.now()
  return transaction(db, () => {
    const message = db
      .prepare('INSERT INTO messages (chat_id, role, content, created_at, model, fallback_from, truncated, task, evidence, lesson) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *')
      .get(
        chatId,
        role,
        content,
        now,
        reply.model ?? null,
        reply.fallback_from ?? null,
        Number(reply.truncated ?? false),
        reply.task ? JSON.stringify(reply.task) : null,
        reply.evidence ? JSON.stringify(reply.evidence) : null,
        reply.lesson ? JSON.stringify(reply.lesson) : null
      ) as Row
    const insert = db.prepare('INSERT INTO citations (message_id, n, document, page, text) VALUES (?, ?, ?, ?, ?)')
    for (const c of citations) insert.run(message.id, c.n, c.document, c.page, c.text)
    const source = db.prepare('INSERT INTO sources (message_id, n, url, title, text) VALUES (?, ?, ?, ?, ?)')
    for (const s of sources) source.run(message.id, s.n, s.url, s.title, s.text)
    db.prepare('UPDATE chats SET updated_at = ? WHERE id = ?').run(now, chatId)
    return {
      ...message,
      truncated: Boolean(message.truncated),
      task: parseTask(message.task),
      evidence: parseEvidence(message.evidence),
      lesson: parseLesson(message.lesson),
      citations,
      sources,
      answers: [],
      progress: []
    }
  })
}

/** Records the student's answer to one exercise of an answer (the last one counts). False if no such answer exists. */
export function setExerciseAnswer(db: DatabaseSync, messageId: number, block: number, choice: number): boolean {
  const { changes } = db
    .prepare(
      `INSERT INTO exercise_answers (message_id, block, choice) SELECT id, ?, ? FROM messages WHERE id = ? AND role = 'assistant'
       ON CONFLICT (message_id, block) DO UPDATE SET choice = excluded.choice`
    )
    .run(block, choice, messageId)
  return Number(changes) > 0
}

/** The saved lesson of an answer and what the student did in it, or undefined if the message has no lesson. */
export function lessonOf(db: DatabaseSync, id: number): { lesson: Lesson; answers: ExerciseAnswer[]; progress: AppProgress[] } | undefined {
  const row = db.prepare("SELECT lesson FROM messages WHERE id = ? AND role = 'assistant'").get(id) as { lesson: string | null } | undefined
  const lesson = parseLesson(row?.lesson ?? null)
  if (!lesson) return undefined
  const answers = db.prepare('SELECT block, choice FROM exercise_answers WHERE message_id = ? ORDER BY block').all(id) as ExerciseAnswer[]
  const progress = db.prepare('SELECT step, state, right, wrong FROM lesson_progress WHERE message_id = ? ORDER BY step').all(id) as AppProgress[]
  return { lesson, answers, progress }
}

/** The HTML of the mini-app at step `step` of the lesson saved with message `id` (for the learnaing-app:// protocol), or undefined. */
export function lessonApp(db: DatabaseSync, id: number, step: number): string | undefined {
  const s = lessonOf(db, id)?.lesson.steps[step]
  return s && 'html' in s ? s.html : undefined
}

/**
 * What a mini-app reported (already validated, src/shared/miniapp.ts): its state to restore, or one check right or
 * wrong (counts capped). Only for a mini-app step of a saved lesson; false otherwise.
 */
export function saveAppProgress(db: DatabaseSync, id: number, step: number, report: { state: string } | { correct: boolean }): boolean {
  if (lessonApp(db, id, step) === undefined) return false
  db.prepare('INSERT INTO lesson_progress (message_id, step) VALUES (?, ?) ON CONFLICT DO NOTHING').run(id, step)
  if ('state' in report) db.prepare('UPDATE lesson_progress SET state = ? WHERE message_id = ? AND step = ?').run(report.state, id, step)
  else if (report.correct) db.prepare('UPDATE lesson_progress SET right = min(right + 1, ?) WHERE message_id = ? AND step = ?').run(RESULTS_MAX, id, step)
  else db.prepare('UPDATE lesson_progress SET wrong = min(wrong + 1, ?) WHERE message_id = ? AND step = ?').run(RESULTS_MAX, id, step)
  return true
}

const DOCUMENT_COLUMNS = 'd.*, (SELECT count(*) FROM chunks c WHERE c.document_id = d.id) AS chunks'

export function listDocuments(db: DatabaseSync, chatId: number): Document[] {
  return db.prepare(`SELECT ${DOCUMENT_COLUMNS} FROM documents d WHERE d.chat_id = ? ORDER BY d.id`).all(chatId) as Document[]
}

/** The document and all its chunks, or nothing (one transaction). Throws if the chat does not exist. */
export function addDocument(
  db: DatabaseSync,
  chatId: number,
  doc: { name: string; kind: string; size: number; pages: number | null },
  chunks: Part[]
): Document {
  return transaction(db, () => {
    const { id } = db
      .prepare('INSERT INTO documents (chat_id, name, kind, size, pages, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id')
      .get(chatId, doc.name, doc.kind, doc.size, doc.pages, Date.now()) as { id: number }
    const insert = db.prepare('INSERT INTO chunks (document_id, page, text) VALUES (?, ?, ?)')
    for (const c of chunks) insert.run(id, c.page, c.text)
    return db.prepare(`SELECT ${DOCUMENT_COLUMNS} FROM documents d WHERE d.id = ?`).get(id) as Document
  })
}

/** Its chunks go with it (and out of the index); citations already saved in answers stay. */
export function deleteDocument(db: DatabaseSync, id: number): void {
  transaction(db, () => {
    db.prepare('DELETE FROM documents WHERE id = ?').run(id)
    optimizeIndex(db)
  })
}

/** Best chunks of one chat's documents for an FTS5 query (BM25); an empty query finds nothing. */
export function searchChunks(db: DatabaseSync, chatId: number, query: string, limit: number): Hit[] {
  if (!query) return []
  return db
    .prepare(
      `SELECT c.id, c.page, c.text, d.name AS document FROM chunks_fts
       JOIN chunks c ON c.id = chunks_fts.rowid JOIN documents d ON d.id = c.document_id
       WHERE chunks_fts MATCH ? AND d.chat_id = ? ORDER BY bm25(chunks_fts) LIMIT ?`
    )
    .all(query, chatId, limit) as Hit[]
}

export function getSettings(db: DatabaseSync): Record<string, string> {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
  return Object.fromEntries(rows.map((r) => [r.key, r.value]))
}

export function setSetting(db: DatabaseSync, key: string, value: string): void {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value)
}

export function getChat(db: DatabaseSync, id: number): Chat | undefined {
  return db.prepare('SELECT * FROM chats WHERE id = ?').get(id) as Chat | undefined
}

export function setChatModel(db: DatabaseSync, chatId: number, modelId: number | null): void {
  db.prepare('UPDATE chats SET model_id = ? WHERE id = ?').run(modelId, chatId)
}

type ProviderRow = Omit<Provider, 'has_key' | 'local'> & { has_key: number }
const toProvider = ({ has_key, ...p }: ProviderRow): Provider => ({ ...p, has_key: has_key === 1, local: isLocalUrl(p.base_url) })

export function listProviders(db: DatabaseSync): Provider[] {
  const rows = db
    .prepare('SELECT p.*, EXISTS (SELECT 1 FROM provider_keys k WHERE k.provider_id = p.id) AS has_key FROM providers p ORDER BY p.id')
    .all() as ProviderRow[]
  return rows.map(toProvider)
}

export function createProvider(db: DatabaseSync, { name, kind, base_url }: ProviderInput): Provider {
  const row = db.prepare('INSERT INTO providers (name, kind, base_url) VALUES (?, ?, ?) RETURNING *, 0 AS has_key').get(name, kind, base_url)
  return toProvider(row as ProviderRow)
}

/** Its key and models go with it; chats that used one of its models fall back to automatic. */
export function deleteProvider(db: DatabaseSync, id: number): void {
  db.prepare('DELETE FROM providers WHERE id = ?').run(id)
}

/** Encrypted key (safeStorage) or null to remove it. */
export function setProviderKey(db: DatabaseSync, providerId: number, encrypted: Uint8Array | null): void {
  if (encrypted === null) db.prepare('DELETE FROM provider_keys WHERE provider_id = ?').run(providerId)
  else db.prepare('INSERT INTO provider_keys (provider_id, key) VALUES (?, ?) ON CONFLICT(provider_id) DO UPDATE SET key = excluded.key').run(providerId, encrypted)
}

export function getProviderKey(db: DatabaseSync, providerId: number): Uint8Array | undefined {
  return (db.prepare('SELECT key FROM provider_keys WHERE provider_id = ?').get(providerId) as { key: Uint8Array } | undefined)?.key
}

type ModelRow = Omit<Model, 'enabled' | 'json' | 'local'> & { enabled: number; json: number }

export function listModels(db: DatabaseSync): Model[] {
  const rows = db
    .prepare(
      `SELECT m.*, p.name AS provider, p.kind, p.base_url FROM models m JOIN providers p ON p.id = m.provider_id
       ORDER BY p.id, m.name`
    )
    .all() as ModelRow[]
  return rows.map((m) => ({ ...m, enabled: m.enabled === 1, json: m.json === 1, local: isLocalUrl(m.base_url) }))
}

/**
 * Makes the registry match a fresh listing: new models are added disabled with what the listing knew,
 * known ones keep the user's edits, models no longer listed are removed.
 */
export function syncModels(db: DatabaseSync, providerId: number, found: Discovered[]): void {
  transaction(db, () => {
    db.prepare('DELETE FROM models WHERE provider_id = ? AND name NOT IN (SELECT value FROM json_each(?))').run(
      providerId,
      JSON.stringify(found.map((m) => m.name))
    )
    const insert = db.prepare(
      `INSERT INTO models (provider_id, name, context, cost_in, cost_out, json) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (provider_id, name) DO NOTHING`
    )
    for (const m of found) insert.run(providerId, m.name, m.context ?? null, m.costIn ?? null, m.costOut ?? null, m.json === false ? 0 : 1)
  })
}

export function updateModel(db: DatabaseSync, id: number, m: ModelMeta): void {
  db.prepare('UPDATE models SET enabled = ?, context = ?, cost_in = ?, cost_out = ?, json = ? WHERE id = ?').run(
    m.enabled ? 1 : 0,
    m.context,
    m.cost_in,
    m.cost_out,
    m.json ? 1 : 0,
    id
  )
}

/** Records whether the model just answered (`error` null) or failed, and when. */
export function setModelCheck(db: DatabaseSync, id: number, error: string | null): void {
  db.prepare('UPDATE models SET checked_at = ?, check_error = ? WHERE id = ?').run(Date.now(), error, id)
}

export function getSearchEngine(db: DatabaseSync): SearchEngine | null {
  const row = db
    .prepare('SELECT kind, base_url, EXISTS (SELECT 1 FROM search_key) AS has_key FROM search_engine WHERE id = 1')
    .get() as (Omit<SearchEngine, 'has_key'> & { has_key: number }) | undefined
  return row ? { ...row, has_key: row.has_key === 1 } : null
}

/** Replaces the search engine; the old key goes with it, so it can never be sent to the new endpoint. null = none. */
export function setSearchEngine(db: DatabaseSync, engine: { kind: SearchKind; base_url: string } | null): void {
  transaction(db, () => {
    db.prepare('DELETE FROM search_engine').run()
    if (engine) db.prepare('INSERT INTO search_engine (id, kind, base_url) VALUES (1, ?, ?)').run(engine.kind, engine.base_url)
  })
}

/** Encrypted key (safeStorage) or null to remove it. Throws if no engine is set (foreign key). */
export function setSearchKey(db: DatabaseSync, encrypted: Uint8Array | null): void {
  if (encrypted === null) db.prepare('DELETE FROM search_key').run()
  else db.prepare('INSERT INTO search_key (id, key) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET key = excluded.key').run(encrypted)
}

export function getSearchKey(db: DatabaseSync): Uint8Array | undefined {
  return (db.prepare('SELECT key FROM search_key WHERE id = 1').get() as { key: Uint8Array } | undefined)?.key
}

/** A course in the list, with its progress over topics (chapters are not counted). */
export type Course = { id: number; title: string; goal: string; created_at: number; updated_at: number; topics: number; understood: number; review: number }
export type Note = { id: number; course_id: number; unit_id: number | null; title: string; content: string; created_at: number; updated_at: number }
export type CourseDetail = { course: Course; units: Unit[]; notes: Note[] }
/** A generated or typed outline: chapters with their topics, in study order. */
export type Outline = { title: string; summary: string; topics: { title: string; summary: string }[] }[]

const COURSE_COLUMNS = `c.*,
  (SELECT count(*) FROM units u WHERE u.course_id = c.id AND u.parent_id IS NOT NULL) AS topics,
  (SELECT count(*) FROM units u WHERE u.course_id = c.id AND u.parent_id IS NOT NULL AND u.status = 'understood') AS understood,
  (SELECT count(*) FROM units u WHERE u.course_id = c.id AND u.parent_id IS NOT NULL AND u.status = 'review') AS review`

export function listCourses(db: DatabaseSync): Course[] {
  return db.prepare(`SELECT ${COURSE_COLUMNS} FROM courses c ORDER BY c.updated_at DESC, c.id DESC`).all() as Course[]
}

export function createCourse(db: DatabaseSync, title: string, goal: string, outline: Outline): number {
  return transaction(db, () => {
    const now = Date.now()
    const id = Number(db.prepare('INSERT INTO courses (title, goal, created_at, updated_at) VALUES (?, ?, ?, ?)').run(title, goal, now, now).lastInsertRowid)
    const insert = db.prepare('INSERT INTO units (course_id, parent_id, position, title, summary, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    outline.forEach((chapter, i) => {
      const chapterId = Number(insert.run(id, null, i, chapter.title, chapter.summary, now).lastInsertRowid)
      chapter.topics.forEach((topic, j) => insert.run(id, chapterId, j, topic.title, topic.summary, now))
    })
    return id
  })
}

export function getCourse(db: DatabaseSync, id: number): CourseDetail | undefined {
  const course = db.prepare(`SELECT ${COURSE_COLUMNS} FROM courses c WHERE c.id = ?`).get(id) as Course | undefined
  if (!course) return undefined
  const units = db.prepare('SELECT * FROM units WHERE course_id = ? ORDER BY parent_id IS NOT NULL, position, id').all(id) as Unit[]
  const notes = db.prepare('SELECT * FROM notes WHERE course_id = ? ORDER BY id').all(id) as Note[]
  return { course, units, notes }
}

/** Activity on a course (a message in one of its chats, a note, a status) brings it to the top of the list. */
export function touchCourse(db: DatabaseSync, id: number): void {
  db.prepare('UPDATE courses SET updated_at = ? WHERE id = ?').run(Date.now(), id)
}

/** Chats of the units matching `where` (one `?`, the id): deleted with them, since they are not listed anywhere else. */
function deleteUnitChats(db: DatabaseSync, where: string, id: number): void {
  db.prepare(`DELETE FROM chats WHERE id IN (SELECT chat_id FROM units WHERE chat_id IS NOT NULL AND ${where})`).run(id)
  optimizeIndex(db)
}

export function deleteCourse(db: DatabaseSync, id: number): void {
  transaction(db, () => {
    deleteUnitChats(db, 'course_id = ?', id)
    db.prepare('DELETE FROM courses WHERE id = ?').run(id)
  })
}

export function getUnit(db: DatabaseSync, id: number): Unit | undefined {
  return db.prepare('SELECT * FROM units WHERE id = ?').get(id) as Unit | undefined
}

/** A chapter (`parentId` null) or a topic at the end of a chapter of the same course. Undefined if the parent does not fit. */
export function addUnit(db: DatabaseSync, courseId: number, parentId: number | null, title: string): Unit | undefined {
  if (parentId !== null) {
    const parent = getUnit(db, parentId)
    if (!parent || parent.course_id !== courseId || parent.parent_id !== null) return undefined
  } else if (!db.prepare('SELECT 1 FROM courses WHERE id = ?').get(courseId)) return undefined
  const next = db.prepare('SELECT coalesce(max(position) + 1, 0) AS p FROM units WHERE course_id = ? AND parent_id IS ?').get(courseId, parentId) as { p: number }
  touchCourse(db, courseId)
  return db
    .prepare('INSERT INTO units (course_id, parent_id, position, title, updated_at) VALUES (?, ?, ?, ?, ?) RETURNING *')
    .get(courseId, parentId, next.p, title, Date.now()) as Unit
}

export function renameUnit(db: DatabaseSync, id: number, title: string): void {
  db.prepare('UPDATE units SET title = ?, updated_at = ? WHERE id = ?').run(title, Date.now(), id)
}

/** A chapter goes with its topics (ON DELETE CASCADE), and every chat among them with it. */
export function deleteUnit(db: DatabaseSync, id: number): void {
  transaction(db, () => {
    deleteUnitChats(db, '(id = ?1 OR parent_id = ?1)', id)
    db.prepare('DELETE FROM units WHERE id = ?').run(id)
  })
}

/** `gaps`: replaces the stored ones when given (an assessment), kept otherwise (a status set by hand). */
export function setUnitStatus(db: DatabaseSync, id: number, status: UnitStatus, gaps?: string): void {
  const unit = getUnit(db, id)
  if (!unit) return
  db.prepare('UPDATE units SET status = ?, gaps = ?, updated_at = ? WHERE id = ?').run(status, gaps ?? unit.gaps, Date.now(), id)
  touchCourse(db, unit.course_id)
}

/** The topic's chat, created the first time it is opened. Undefined for a chapter or an unknown id. */
export function unitChat(db: DatabaseSync, id: number): number | undefined {
  return transaction(db, () => {
    const unit = getUnit(db, id)
    if (!unit || unit.parent_id === null) return undefined
    if (unit.chat_id !== null) return unit.chat_id
    const chat = createChat(db, unit.title)
    db.prepare('UPDATE units SET chat_id = ? WHERE id = ?').run(chat.id, id)
    return chat.id
  })
}

/** The topic a chat belongs to, if any. */
export function unitOfChat(db: DatabaseSync, chatId: number): Unit | undefined {
  return db.prepare('SELECT * FROM units WHERE chat_id = ?').get(chatId) as Unit | undefined
}

/** Undefined if the course does not exist or the unit is not in it. */
export function addNote(db: DatabaseSync, courseId: number, unitId: number | null, title: string, content: string): Note | undefined {
  if (unitId !== null && getUnit(db, unitId)?.course_id !== courseId) return undefined
  if (!db.prepare('SELECT 1 FROM courses WHERE id = ?').get(courseId)) return undefined
  const now = Date.now()
  touchCourse(db, courseId)
  return db
    .prepare('INSERT INTO notes (course_id, unit_id, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING *')
    .get(courseId, unitId, title, content, now, now) as Note
}

export function updateNote(db: DatabaseSync, id: number, title: string, content: string): void {
  db.prepare('UPDATE notes SET title = ?, content = ?, updated_at = ? WHERE id = ?').run(title, content, Date.now(), id)
}

export function deleteNote(db: DatabaseSync, id: number): void {
  db.prepare('DELETE FROM notes WHERE id = ?').run(id)
}

/** A Conoscenza Ultra run as stored: `state` null until its first iteration is done (or when unreadable). */
export type UltraRun = { id: number; chat_id: number; question: string; limits: UltraLimits; status: UltraStatus; state: UltraState | null; used: Used; error: string | null }
type UltraRow = { id: number; chat_id: number; question: string; limits: string; status: UltraStatus; state: string | null; used: string; error: string | null }

const NO_USE: Used = { tokens: 0, micros: 0, ms: 0, calls: 0 }
const json = (text: string | null): unknown => {
  try {
    return text === null ? null : JSON.parse(text)
  } catch {
    return null
  }
}
// Spending is never negative: a negative value (an imported or edited run) would widen every budget past its limit.
export const isUsed = (v: unknown): v is Used =>
  typeof v === 'object' &&
  v !== null &&
  (['tokens', 'micros', 'ms', 'calls'] as const).every((k) => Number.isFinite((v as Record<string, unknown>)[k]) && ((v as Record<string, number>)[k]) >= 0)
// The checkpoint is our own JSON: checked for the arrays the engine walks, so a damaged one is dropped, never half-used.
// A negative iteration count would allow more iterations than the limit. Elements are checked too: an imported
// `gaps: [{}]` or `sources: [null]` reaches React (Ultra.tsx) and crashed the chat's page each time it opened.
const isSource = (s: unknown) =>
  typeof s === 'object' && s !== null && Number.isInteger((s as Source).n) && (['url', 'title', 'text'] as const).every((k) => typeof (s as Source)[k] === 'string')
const optional = (v: unknown, check: (v: unknown) => boolean) => v === undefined || v === null || check(v)
export const isState = (v: unknown): v is UltraState =>
  typeof v === 'object' &&
  v !== null &&
  Number.isInteger((v as UltraState).iteration) &&
  (v as UltraState).iteration >= 0 &&
  (['queries', 'gaps', 'pages', 'visited'] as const).every((k) => Array.isArray((v as UltraState)[k]) && (v as UltraState)[k].every((s) => typeof s === 'string')) &&
  Array.isArray((v as UltraState).sources) &&
  (v as UltraState).sources.every(isSource) &&
  (v as UltraState).sources.length === (v as UltraState).pages.length &&
  optional((v as UltraState).report, (s) => typeof s === 'string') &&
  optional((v as UltraState).analysis, (s) => typeof s === 'string') &&
  optional((v as UltraState).evidence, isEvidence)

function toRun(r: UltraRow): UltraRun {
  const limits = json(r.limits)
  const state = json(r.state)
  const used = json(r.used)
  if (!isUltraLimits(limits)) throw new Error(`Unreadable limits of run ${r.id}`)
  // Unreadable spending (a damaged or edited database) counts as every budget spent: a resume never spends it again.
  const spentAll: Used = { tokens: limits.tokens, micros: Math.round(limits.cost * 1e6), ms: limits.minutes * 60_000, calls: 0 }
  return { ...r, limits, state: isState(state) ? state : null, used: isUsed(used) ? used : spentAll }
}

export function createUltraRun(db: DatabaseSync, chatId: number, question: string, limits: UltraLimits): UltraRun {
  const now = Date.now()
  // One open run per chat (its panel shows one): a new run replaces the one left interrupted, which would otherwise
  // come back after it or stay out of reach.
  db.prepare("UPDATE ultra_runs SET status = 'cancelled', updated_at = ? WHERE chat_id = ? AND status = 'interrupted'").run(now, chatId)
  const row = db
    .prepare("INSERT INTO ultra_runs (chat_id, question, limits, status, used, created_at, updated_at) VALUES (?, ?, ?, 'running', ?, ?, ?) RETURNING *")
    .get(chatId, question, JSON.stringify(limits), JSON.stringify(NO_USE), now, now) as UltraRow
  return toRun(row)
}

export function getUltraRun(db: DatabaseSync, id: number): UltraRun | undefined {
  const row = db.prepare('SELECT * FROM ultra_runs WHERE id = ?').get(id) as UltraRow | undefined
  return row && toRun(row)
}

/** The chat's latest run still to finish (running or interrupted), for its panel. */
export function openUltraRun(db: DatabaseSync, chatId: number): UltraRun | undefined {
  const row = db.prepare("SELECT * FROM ultra_runs WHERE chat_id = ? AND status IN ('running', 'interrupted') ORDER BY id DESC LIMIT 1").get(chatId) as UltraRow | undefined
  if (!row) return undefined
  try {
    return toRun(row)
  } catch (e) {
    // Unreadable limits (a damaged database): the run cannot go on, and must not keep its chat from opening.
    setUltraStatus(db, row.id, 'failed', (e as Error).message)
    return undefined
  }
}

/** The checkpoint of an iteration, with the spending it includes. */
export function saveUltraState(db: DatabaseSync, id: number, state: UltraState): void {
  db.prepare('UPDATE ultra_runs SET state = ?, used = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(state), JSON.stringify(state.used), Date.now(), id)
}

export function setUltraUsed(db: DatabaseSync, id: number, used: Used): void {
  db.prepare('UPDATE ultra_runs SET used = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(used), Date.now(), id)
}

export function setUltraStatus(db: DatabaseSync, id: number, status: UltraStatus, error: string | null = null): void {
  db.prepare('UPDATE ultra_runs SET status = ?, error = ?, updated_at = ? WHERE id = ?').run(status, error, Date.now(), id)
}

/** At startup: runs left "running" by a crash or a forced quit can be resumed. */
export function interruptUltraRuns(db: DatabaseSync): void {
  db.exec("UPDATE ultra_runs SET status = 'interrupted' WHERE status = 'running'")
}

/** What the panel shows of a stored run. */
export function ultraView(run: UltraRun): UltraView {
  return {
    id: run.id,
    chat_id: run.chat_id,
    question: run.question,
    status: run.status,
    limits: run.limits,
    used: run.used,
    iteration: (run.state?.iteration ?? 0) + 1,
    stage: null,
    sources: run.state?.sources.map(({ url, title }) => ({ url, title })) ?? [],
    gaps: run.state?.gaps ?? [],
    error: run.error
  }
}
