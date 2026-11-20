// Pure checks used at the main-process trust boundary (no electron import so Vitest can run them).
import { kinds, type Kind } from './providers'

/** True only if the IPC sender frame is our renderer page (same file path, or same dev-server origin). */
export function isTrustedSender(frameUrl: string | undefined, rendererUrl: string): boolean {
  if (!frameUrl) return false
  try {
    const f = new URL(frameUrl)
    const r = new URL(rendererUrl)
    if (f.protocol !== r.protocol) return false
    return f.protocol === 'file:' ? f.pathname === r.pathname : f.origin === r.origin
  } catch {
    return false
  }
}

/** Database row id: positive safe integer. */
export function isId(v: unknown): v is number {
  return Number.isSafeInteger(v) && (v as number) > 0
}

/** Non-blank string up to `max` UTF-16 units. */
export function isText(v: unknown, max: number): v is string {
  return typeof v === 'string' && v.trim() !== '' && v.length <= max
}

export const settingValues = { theme: ['system', 'light', 'dark'], language: ['it', 'en'] } as const
export type Settings = { -readonly [K in keyof typeof settingValues]?: (typeof settingValues)[K][number] }

/** Only known setting keys, each with one of its allowed values. */
export function isSetting(key: unknown, value: unknown): boolean {
  if (typeof key !== 'string' || !Object.hasOwn(settingValues, key)) return false
  return (settingValues[key as keyof typeof settingValues] as readonly unknown[]).includes(value)
}

export type ProviderInput = { name: string; kind: Kind; base_url: string }
export type ModelMeta = { enabled: boolean; context: number | null; cost_in: number | null; cost_out: number | null; json: boolean }

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Provider endpoint: http(s) without credentials, query or fragment (nothing secret ends up in a URL). */
export function isEndpoint(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > 500) return false
  try {
    const u = new URL(v)
    return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password && !u.search && !u.hash
  } catch {
    return false
  }
}

/** Exactly { name, kind, base_url }. */
export function isProviderInput(v: unknown): v is ProviderInput {
  return isRecord(v) && Object.keys(v).length === 3 && isText(v.name, 100) && kinds.includes(v.kind as Kind) && isEndpoint(v.base_url)
}

/** Printable ASCII without spaces: what API keys look like, and always a valid header value. */
export function isApiKey(v: unknown): v is string {
  return typeof v === 'string' && /^[\x21-\x7e]{1,1000}$/.test(v)
}

const isCount = (v: unknown) => v === null || (Number.isSafeInteger(v) && (v as number) > 0)
const isCost = (v: unknown) => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e6)

/** Exactly the editable model metadata; null = unknown. */
export function isModelMeta(v: unknown): v is ModelMeta {
  return (
    isRecord(v) &&
    Object.keys(v).length === 5 &&
    typeof v.enabled === 'boolean' &&
    typeof v.json === 'boolean' &&
    isCount(v.context) &&
    isCost(v.cost_in) &&
    isCost(v.cost_out)
  )
}

const isLoopback = (host: string) => host === 'localhost' || host === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(host)

/** A key may travel only over https, or plain http to this machine. */
export function keyAllowed(baseUrl: string): boolean {
  const u = new URL(baseUrl)
  return u.protocol === 'https:' || isLoopback(u.hostname)
}

/** Server on this machine or the local network (private IPv4, mDNS): prompts stay off the internet. */
export function isLocalUrl(baseUrl: string): boolean {
  const host = new URL(baseUrl).hostname
  return isLoopback(host) || /^(10\.\d+|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d+\.\d+$/.test(host) || host.endsWith('.local')
}

/** Only http(s) links may be handed to the system browser. */
export function isExternalUrl(url: string): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(url).protocol)
  } catch {
    return false
  }
}
