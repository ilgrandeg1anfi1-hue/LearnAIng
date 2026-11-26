// Pure checks used at the main-process trust boundary (no electron import so Vitest can run them).
import { BlockList, isIP } from 'node:net'
import { dirname, resolve, sep } from 'node:path'
import { kinds, type Kind } from './providers'
import { searchKinds, type SearchKind } from './search'
import { rules, type Phase } from '../shared/router'

/**
 * True only if the IPC sender frame is our renderer page: same scheme and host (learnaing://app, or the dev server's
 * origin), or the same path for file:. Compared by host, not `origin`: Node gives custom schemes the origin "null".
 */
export function isTrustedSender(frameUrl: string | undefined, rendererUrl: string): boolean {
  if (!frameUrl) return false
  try {
    const f = new URL(frameUrl)
    const r = new URL(rendererUrl)
    if (f.protocol !== r.protocol) return false
    return f.protocol === 'file:' ? f.pathname === r.pathname : f.host === r.host && f.host !== ''
  } catch {
    return false
  }
}

/** A learnaing://app/… URL → the file under `root` it names (`/` is index.html), or null outside `root` or malformed. */
export function rendererFile(root: string, url: string): string | null {
  try {
    const u = new URL(url)
    if (u.protocol !== 'learnaing:' || u.host !== 'app') return null
    const path = decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname)
    const file = resolve(root, `.${path}`)
    const base = resolve(root)
    return !path.includes('\0') && file.startsWith(base + sep) ? file : null
  } catch {
    return null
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
/** `route.<phase>`: the model chosen by hand for a phase of the router (a model id, '' = automatic). */
export type RouteKey = `route.${Phase}`
export const routeKeys = Object.keys(rules).map((phase) => `route.${phase}`) as RouteKey[]
export type Settings = { -readonly [K in keyof typeof settingValues]?: (typeof settingValues)[K][number] } & { [K in RouteKey]?: string }
/** What the app reads: theme and language always have a value. */
export type Prefs = Settings & Required<Pick<Settings, keyof typeof settingValues>>

/** Only known setting keys, each with one of its allowed values. */
export function isSetting(key: unknown, value: unknown): boolean {
  if (routeKeys.includes(key as RouteKey)) return typeof value === 'string' && /^(?:[1-9]\d{0,11})?$/.test(value)
  if (typeof key !== 'string' || !Object.hasOwn(settingValues, key)) return false
  return (settingValues[key as keyof typeof settingValues] as readonly unknown[]).includes(value)
}

export type ProviderInput = { name: string; kind: Kind; base_url: string }
export type ModelMeta = { enabled: boolean; context: number | null; cost_in: number | null; cost_out: number | null; json: boolean }

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
/** Exactly these own keys, no more, no less (`__proto__` included). */
const hasKeys = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).length === keys.length && keys.every((k) => Object.hasOwn(v, k))

/**
 * Provider endpoint: http(s) without credentials, query or fragment (nothing secret ends up in a URL).
 * The raw text is checked too, because WHATWG URL silently drops tabs/newlines and accepts "https:host" and "https://:@host".
 */
export function isEndpoint(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > 500) return false
  // eslint-disable-next-line no-control-regex -- control characters are exactly what this rejects
  if (!/^https?:\/\//i.test(v) || /[\s\x00-\x1f\x7f]/.test(v) || /^https?:\/\/[^/?#]*@/i.test(v) || /[?#]/.test(v)) return false
  try {
    const u = new URL(v)
    return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password && !u.search && !u.hash
  } catch {
    return false
  }
}

/** Exactly { name, kind, base_url }. */
export function isProviderInput(v: unknown): v is ProviderInput {
  return isRecord(v) && hasKeys(v, ['name', 'kind', 'base_url']) && isText(v.name, 100) && kinds.includes(v.kind as Kind) && isEndpoint(v.base_url)
}

export type SearchInput = { kind: SearchKind; base_url: string }

/** Exactly { kind, base_url }. */
export function isSearchInput(v: unknown): v is SearchInput {
  return isRecord(v) && hasKeys(v, ['kind', 'base_url']) && searchKinds.includes(v.kind as SearchKind) && isEndpoint(v.base_url)
}

/** Printable ASCII without spaces: what API keys look like, and always a valid header value. */
export function isApiKey(v: unknown): v is string {
  return typeof v === 'string' && /^[\x21-\x7e]{1,1000}$/.test(v)
}

export const isCount = (v: unknown) => v === null || (Number.isSafeInteger(v) && (v as number) > 0)
const isCost = (v: unknown) => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e6)

/** Exactly the editable model metadata; null = unknown. */
export function isModelMeta(v: unknown): v is ModelMeta {
  return (
    isRecord(v) &&
    hasKeys(v, ['enabled', 'context', 'cost_in', 'cost_out', 'json']) &&
    typeof v.enabled === 'boolean' &&
    typeof v.json === 'boolean' &&
    isCount(v.context) &&
    isCost(v.cost_in) &&
    isCost(v.cost_out)
  )
}

/** WHATWG writes IPv4 inside IPv6 as hex ([::ffff:127.0.0.1] → [::ffff:7f00:1]): back to dotted IPv4. */
function ipv4Of(host: string): string {
  const m = /^\[::(?:ffff:)?([0-9a-f]{1,4}):([0-9a-f]{1,4})\]$/.exec(host)
  if (!m) return host
  const a = parseInt(m[1], 16)
  const b = parseInt(m[2], 16)
  return [a >> 8, a & 255, b >> 8, b & 255].join('.')
}

const isLoopback = (host: string) => {
  const h = ipv4Of(host)
  return h === 'localhost' || h === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(h)
}

/** A key may travel only over https, or plain http to this machine. */
export function keyAllowed(baseUrl: string): boolean {
  const u = new URL(baseUrl)
  return u.protocol === 'https:' || isLoopback(u.hostname)
}

/** Server on this machine or the local network (private IPv4, IPv6 unique-local and link-local, mDNS): prompts stay off the internet. */
export function isLocalUrl(baseUrl: string): boolean {
  const host = new URL(baseUrl).hostname
  const v4 = ipv4Of(host)
  return (
    isLoopback(host) ||
    /^(10\.\d+|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d+\.\d+$/.test(v4) ||
    /^\[(f[cd]|fe[89ab])[0-9a-f]*:/.test(host) ||
    host.endsWith('.local')
  )
}

/** Link-local (169.254/16, fe80::/10): where cloud metadata services listen; no provider or search engine lives there. */
export function isLinkLocal(baseUrl: string): boolean {
  const host = ipv4Of(new URL(baseUrl).hostname)
  return /^169\.254\.\d+\.\d+$/.test(host) || /^\[fe[89ab][0-9a-f]*:/.test(host)
}

/** An endpoint the user must confirm before data goes to it: not this machine, and not exactly one of the known presets. */
export function needsConfirmation(baseUrl: string, presetUrls: readonly string[]): boolean {
  const url = new URL(baseUrl)
  return !isLoopback(url.hostname) && !presetUrls.some((p) => new URL(p).href === url.href)
}

/** Only http(s) links may be handed to the system browser. */
export function isExternalUrl(url: string): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(url).protocol)
  } catch {
    return false
  }
}

/**
 * Data folder of the portable exe that started this app, or undefined. The launcher sets both variables; the exe must sit in
 * the announced folder and exist, so a stray PORTABLE_EXECUTABLE_DIR cannot move the data of an installed app.
 */
export function portableLauncherDir(dir: string | undefined, file: string | undefined, exists: (path: string) => boolean): string | undefined {
  if (!dir || !file) return undefined
  // NSIS gives a drive root as "E:" (USB stick): alone, resolve() reads it as that drive's current folder, which an
  // inherited "=E:" variable (cmd.exe) can set elsewhere; "E:\" is always the root.
  const folder = resolve(dir + sep)
  const exe = resolve(file)
  // Windows paths are case-insensitive, and the app ships for Windows only.
  if (dirname(exe).toLowerCase() !== folder.toLowerCase() || !exists(exe)) return undefined
  return folder
}

/** DevTools and reload keys, blocked in the packaged app. Copy and paste (Ctrl+C/V) stay free. */
export function isDevToolsOrReloadKey(key: string, control: boolean, shift: boolean): boolean {
  const k = key.toLowerCase()
  return k === 'f12' || k === 'f5' || (control && (k === 'r' || (shift && ['i', 'j', 'c'].includes(k))))
}

/** Shortest key fragment that gets masked: shorter runs match ordinary text too often. */
export const KEY_FRAGMENT_MIN = 4

/**
 * Masks every run of at least KEY_FRAGMENT_MIN characters that is part of the key (prefix, suffix, middle, whole),
 * also in its JSON-escaped and URL-encoded forms: servers echo keys partially or re-encoded in their errors.
 * Ordinary text sharing 4+ characters with the key is masked too: it is error text, so that is acceptable.
 */
export function redactKey(text: string, key: string | undefined): string {
  if (!key) return text
  const variants = [...new Set([key, JSON.stringify(key).slice(1, -1), encodeURIComponent(key)])]
  const min = Math.min(KEY_FRAGMENT_MIN, key.length)
  let out = ''
  let i = 0
  while (i < text.length) {
    // Longest run from i that is still a substring of some variant.
    let best = 0
    for (const v of variants) {
      let len = 0
      while (i + len < text.length && v.includes(text.slice(i, i + len + 1))) len++
      best = Math.max(best, len)
    }
    if (best >= min) {
      out += '***'
      i += best
    } else {
      out += text[i]
      i++
    }
  }
  return out
}

// Everything that is not the public internet: this machine, private and shared networks, link-local (cloud metadata at
// 169.254.169.254), documentation, benchmark, multicast and reserved ranges, and IPv6 forms that tunnel to IPv4 (NAT64, 6to4, Teredo, SIIT).
// IPv4-mapped IPv6 (::ffff:a.b.c.d) is checked against the IPv4 rules by BlockList itself.
const NOT_PUBLIC = new BlockList()
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]
] as const) NOT_PUBLIC.addSubnet(net, prefix, 'ipv4')
for (const [net, prefix] of [
  ['::', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 23], ['2001:db8::', 32], ['2002::', 16],
  ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8], ['::ffff:0:0:0', 96]
] as const) NOT_PUBLIC.addSubnet(net, prefix, 'ipv6')

/** An IP address on the public internet. Anything that is not a valid address is not public. */
export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip)
  if (!family) return false
  // Outside global unicast (2000::/3) nothing is public, except IPv4-mapped addresses, judged as IPv4 below.
  if (family === 6 && !/^[23]/.test(ip) && !/^::ffff:/i.test(ip)) return false
  return !NOT_PUBLIC.check(ip, family === 4 ? 'ipv4' : 'ipv6')
}
