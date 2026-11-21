import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { Mode, Progress, Source } from '../main/research'
import type { ModelMeta, ProviderInput, SearchInput, Settings } from '../main/security'
import type { Chat, Citation, Document, Message, Model, Provider, SearchEngine } from '../main/store'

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
   */
  sendMessage: (chatId: number, content: string, mode: 'chat' | Mode): Promise<[Message, Message] | null> =>
    ipcRenderer.invoke('messages:send', chatId, content, mode),
  cancelMessage: (chatId: number): Promise<void> => ipcRenderer.invoke('messages:cancel', chatId),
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
  getSettings: (): Promise<Required<Settings>> => ipcRenderer.invoke('settings:get'),
  setSetting: <K extends keyof Settings>(key: K, value: Required<Settings>[K]): Promise<void> =>
    ipcRenderer.invoke('settings:set', key, value),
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
  checkModel: (id: number): Promise<Model> => ipcRenderer.invoke('models:check', id)
}

contextBridge.exposeInMainWorld('api', api)

export type Api = typeof api
export type { Chat, Citation, Document, Message, Mode, Model, ModelMeta, Progress, Provider, ProviderInput, SearchEngine, SearchInput, Settings, Source }
