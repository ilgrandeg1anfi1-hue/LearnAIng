import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { Mode, Progress, Source } from '../main/research'
import type { Imported } from '../main/backup'
import type { ModelMeta, Prefs, ProviderInput, SearchInput, Settings } from '../main/security'
import type { Chat, Citation, Course, CourseDetail, Document, ExerciseAnswer, Message, Model, Note, Provider, SearchEngine } from '../main/store'
import type { SendMode, Task } from '../main/task'
import type { Unit, UnitStatus } from '../shared/study'
import type { Evidence } from '../main/verify'
import type { UltraProgress } from '../main/ultra'
import type { UltraLimits, UltraView } from '../shared/ultra'
import type { AppMessage } from '../shared/miniapp'

// Only specific functions, never ipcRenderer itself. Arguments are validated again in main.
const api = {
  getVersion: (): Promise<string> => ipcRenderer.invoke('app:version'),
  listChats: (): Promise<Chat[]> => ipcRenderer.invoke('chats:list'),
  createChat: (title: string): Promise<Chat> => ipcRenderer.invoke('chats:create', title),
  renameChat: (id: number, title: string): Promise<void> => ipcRenderer.invoke('chats:rename', id, title),
  deleteChat: (id: number): Promise<void> => ipcRenderer.invoke('chats:delete', id),
  /** null = automatic model choice. */
  setChatModel: (chatId: number, modelId: number | null): Promise<void> => ipcRenderer.invoke('chats:setModel', chatId, modelId),
  listMessages: (chatId: number): Promise<Message[]> => ipcRenderer.invoke('messages:list', chatId),
  /**
   * 'chat': streams the reply through onDelta; resolves to the saved pair, or null if stopped before any text.
   * 'normal' / 'deep': web research, progress through onProgress; resolves to the question and its report, or null if stopped.
   * 'auto': the task engine picks one of those for the request (its choice is the answer's `task`).
   */
  sendMessage: (chatId: number, content: string, mode: SendMode): Promise<[Message, Message] | null> =>
    ipcRenderer.invoke('messages:send', chatId, content, mode),
  /** Saves the student's answer to exercise number `block` of an answer: the option picked, or -1 = solution shown. */
  answerExercise: (messageId: number, block: number, choice: number): Promise<void> => ipcRenderer.invoke('messages:answer', messageId, block, choice),
  cancelMessage: (chatId: number): Promise<void> => ipcRenderer.invoke('messages:cancel', chatId),
  /** What a lesson's mini-app reported (ADR 019): a `state` or `result` message of src/shared/miniapp.ts, checked again in main. */
  saveAppProgress: (messageId: number, step: number, report: AppMessage): Promise<void> => ipcRenderer.invoke('lessons:app', messageId, step, report),
  /** Subscribes to reply deltas; returns the unsubscribe function. */
  onDelta: (listener: (chatId: number, text: string) => void): (() => void) => {
    const wrapped = (_event: IpcRendererEvent, chatId: number, text: string) => listener(chatId, text)
    ipcRenderer.on('messages:delta', wrapped)
    return () => ipcRenderer.off('messages:delta', wrapped)
  },
  /** Subscribes to research progress; returns the unsubscribe function. */
  onProgress: (listener: (chatId: number, progress: Progress) => void): (() => void) => {
    const wrapped = (_event: IpcRendererEvent, chatId: number, progress: Progress) => listener(chatId, progress)
    ipcRenderer.on('research:progress', wrapped)
    return () => ipcRenderer.off('research:progress', wrapped)
  },
  /** Conoscenza Ultra (ADR 018): the chat's run still to finish (running or interrupted), or null. */
  getUltra: (chatId: number): Promise<UltraView | null> => ipcRenderer.invoke('ultra:get', chatId),
  /** Runs a Conoscenza Ultra research within `limits`; resolves like sendMessage (null if stopped: the run stays resumable). Stop: cancelMessage. */
  startUltra: (chatId: number, question: string, limits: UltraLimits): Promise<[Message, Message] | null> =>
    ipcRenderer.invoke('ultra:start', chatId, question, limits),
  /** Resumes an interrupted run from its last iteration, with what it already spent. */
  resumeUltra: (runId: number): Promise<[Message, Message] | null> => ipcRenderer.invoke('ultra:resume', runId),
  discardUltra: (runId: number): Promise<void> => ipcRenderer.invoke('ultra:discard', runId),
  /** Subscribes to Conoscenza Ultra progress; returns the unsubscribe function. */
  onUltraProgress: (listener: (chatId: number, progress: UltraProgress) => void): (() => void) => {
    const wrapped = (_event: IpcRendererEvent, chatId: number, progress: UltraProgress) => listener(chatId, progress)
    ipcRenderer.on('ultra:progress', wrapped)
    return () => ipcRenderer.off('ultra:progress', wrapped)
  },
  /** The web search engine for research, or null. Its key, like the providers' keys, never comes back: only `has_key`. */
  getSearchEngine: (): Promise<SearchEngine | null> => ipcRenderer.invoke('search:get'),
  /** Replaces the engine (its key is removed with it). */
  setSearchEngine: (input: SearchInput | null): Promise<void> => ipcRenderer.invoke('search:set', input),
  setSearchKey: (key: string | null): Promise<void> => ipcRenderer.invoke('search:setKey', key),
  listDocuments: (chatId: number): Promise<Document[]> => ipcRenderer.invoke('docs:list', chatId),
  /**
   * Opens the system file dialog and adds the chosen files to the chat (null: to a new chat named after the first file).
   * Resolves to null if cancelled, else to the chat used (null if none was created) and one translated error per file that failed.
   */
  addDocuments: (chatId: number | null): Promise<{ chatId: number | null; errors: string[] } | null> => ipcRenderer.invoke('docs:add', chatId),
  deleteDocument: (id: number): Promise<void> => ipcRenderer.invoke('docs:delete', id),
  getSettings: (): Promise<Prefs> => ipcRenderer.invoke('settings:get'),
  setSetting: <K extends keyof Settings>(key: K, value: NonNullable<Settings[K]>): Promise<void> =>
    ipcRenderer.invoke('settings:set', key, value),
  /** Export and import through the system dialogs: null = cancelled. */
  exportData: (): Promise<string | null> => ipcRenderer.invoke('data:export'),
  importData: (): Promise<Imported | null> => ipcRenderer.invoke('data:import'),
  listProviders: (): Promise<Provider[]> => ipcRenderer.invoke('providers:list'),
  createProvider: (input: ProviderInput): Promise<Provider> => ipcRenderer.invoke('providers:create', input),
  deleteProvider: (id: number): Promise<void> => ipcRenderer.invoke('providers:delete', id),
  /** Write-only: the key is encrypted in main and never comes back. null removes it. */
  setProviderKey: (id: number, key: string | null): Promise<void> => ipcRenderer.invoke('providers:setKey', id, key),
  refreshModels: (providerId: number): Promise<void> => ipcRenderer.invoke('providers:refresh', providerId),
  /** Names of the local servers found (and added). */
  discoverLocal: (): Promise<string[]> => ipcRenderer.invoke('providers:discover'),
  listModels: (): Promise<Model[]> => ipcRenderer.invoke('models:list'),
  updateModel: (id: number, meta: ModelMeta): Promise<void> => ipcRenderer.invoke('models:update', id, meta),
  /** Sends the model a one-word request and records whether it answered; resolves to the updated entry. */
  checkModel: (id: number): Promise<Model> => ipcRenderer.invoke('models:check', id),
  // Study courses (ADR 015).
  listCourses: (): Promise<Course[]> => ipcRenderer.invoke('courses:list'),
  getCourse: (id: number): Promise<CourseDetail | null> => ipcRenderer.invoke('courses:get', id),
  /** The model writes the outline from the goal (an exam program, or what to explore); resolves to the new course. */
  createCourse: (title: string, goal: string): Promise<CourseDetail> => ipcRenderer.invoke('courses:create', title, goal),
  /** Deletes the course with its topics' chats and its notes. */
  deleteCourse: (id: number): Promise<void> => ipcRenderer.invoke('courses:delete', id),
  /** A chapter (parentId null) or a topic at the end of a chapter. */
  addUnit: (courseId: number, parentId: number | null, title: string): Promise<Unit> => ipcRenderer.invoke('units:add', courseId, parentId, title),
  renameUnit: (id: number, title: string): Promise<void> => ipcRenderer.invoke('units:rename', id, title),
  deleteUnit: (id: number): Promise<void> => ipcRenderer.invoke('units:delete', id),
  setUnitStatus: (id: number, status: UnitStatus): Promise<void> => ipcRenderer.invoke('units:setStatus', id, status),
  /** The topic's chat id, created the first time. */
  openUnit: (id: number): Promise<number> => ipcRenderer.invoke('units:open', id),
  /** The model judges the student's answers in the topic's chat; resolves to its feedback, saved there (null if stopped). */
  assessUnit: (id: number): Promise<Message | null> => ipcRenderer.invoke('units:assess', id),
  addNote: (courseId: number, unitId: number | null, title: string, content: string): Promise<Note> =>
    ipcRenderer.invoke('notes:add', courseId, unitId, title, content),
  updateNote: (id: number, title: string, content: string): Promise<void> => ipcRenderer.invoke('notes:update', id, title, content),
  deleteNote: (id: number): Promise<void> => ipcRenderer.invoke('notes:delete', id)
}

contextBridge.exposeInMainWorld('api', api)

export type Api = typeof api
export type {
  Chat,
  Citation,
  Course,
  CourseDetail,
  Document,
  Evidence,
  ExerciseAnswer,
  Message,
  Mode,
  Model,
  ModelMeta,
  Note,
  Progress,
  Provider,
  ProviderInput,
  SearchEngine,
  SearchInput,
  SendMode,
  Settings,
  Prefs,
  Imported,
  Source,
  Task,
  UltraLimits,
  UltraProgress,
  UltraView,
  Unit,
  UnitStatus
}
