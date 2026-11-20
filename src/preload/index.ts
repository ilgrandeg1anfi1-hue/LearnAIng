import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { ModelMeta, ProviderInput, Settings } from '../main/security'
import type { Chat, Message, Model, Provider } from '../main/store'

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
  /** Streams the reply through onDelta; resolves to the saved pair, or null if stopped before any text. */
  sendMessage: (chatId: number, content: string): Promise<[Message, Message] | null> =>
    ipcRenderer.invoke('messages:send', chatId, content),
  cancelMessage: (chatId: number): Promise<void> => ipcRenderer.invoke('messages:cancel', chatId),
  /** Subscribes to reply deltas; returns the unsubscribe function. */
  onDelta: (listener: (chatId: number, text: string) => void): (() => void) => {
    const wrapped = (_event: IpcRendererEvent, chatId: number, text: string) => listener(chatId, text)
    ipcRenderer.on('messages:delta', wrapped)
    return () => ipcRenderer.off('messages:delta', wrapped)
  },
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
export type { Chat, Message, Model, ModelMeta, Provider, ProviderInput, Settings }
