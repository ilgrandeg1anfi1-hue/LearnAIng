import { describe, expect, it } from 'vitest'
import {
  isApiKey,
  isEndpoint,
  isExternalUrl,
  isId,
  isLocalUrl,
  isModelMeta,
  isProviderInput,
  isSetting,
  isText,
  isTrustedSender,
  keyAllowed
} from './security'

const prod = 'file:///C:/app/resources/app.asar/out/renderer/index.html'

describe('isTrustedSender', () => {
  it('accepts the renderer page, ignoring hash/query', () => {
    expect(isTrustedSender(prod + '#/chat', prod)).toBe(true)
    expect(isTrustedSender('http://localhost:5173/x', 'http://localhost:5173/')).toBe(true)
  })
  it('rejects other files, origins, protocols and garbage', () => {
    expect(isTrustedSender('file:///C:/evil/index.html', prod)).toBe(false)
    expect(isTrustedSender('http://localhost:5174/', 'http://localhost:5173/')).toBe(false)
    expect(isTrustedSender('https://example.com/', prod)).toBe(false)
    expect(isTrustedSender('learnaing-app://lesson/1', prod)).toBe(false)
    expect(isTrustedSender(undefined, prod)).toBe(false)
    expect(isTrustedSender('not a url', prod)).toBe(false)
  })
})

describe('IPC argument validators', () => {
  it('isId accepts only positive safe integers', () => {
    expect(isId(1)).toBe(true)
    for (const v of [0, -1, 1.5, NaN, Infinity, 2 ** 53, '1', null, undefined]) expect(isId(v)).toBe(false)
  })
  it('isText rejects blanks, non-strings and oversize input', () => {
    expect(isText('ciao', 4)).toBe(true)
    for (const v of ['', '  \n', 'ciao!', 5, null, ['x']]) expect(isText(v, 4)).toBe(false)
  })
  it('isSetting accepts only known keys with allowed values', () => {
    expect(isSetting('theme', 'dark')).toBe(true)
    expect(isSetting('language', 'en')).toBe(true)
    expect(isSetting('theme', 'blue')).toBe(false)
    expect(isSetting('apiKey', 'x')).toBe(false)
    for (const key of ['__proto__', 'constructor', 'toString', 1]) expect(isSetting(key, 'it')).toBe(false)
  })
})

describe('provider validators', () => {
  const input = { name: 'Ollama', kind: 'openai-compatible', base_url: 'http://127.0.0.1:11434/v1' }

  it('isEndpoint allows http(s) without secrets in the URL', () => {
    for (const u of ['https://api.openai.com/v1', 'http://127.0.0.1:1234/v1', 'http://192.168.1.5:8080']) expect(isEndpoint(u)).toBe(true)
    for (const u of [
      'ftp://x/v1',
      'file:///C:/x',
      'https://user:pass@api.example.com/v1',
      'https://api.example.com/v1?key=sk-1',
      'https://api.example.com/v1#x',
      'not a url',
      'https://x/' + 'a'.repeat(500),
      42
    ]) {
      expect(isEndpoint(u)).toBe(false)
    }
  })

  it('isProviderInput accepts exactly name, kind, base_url', () => {
    expect(isProviderInput(input)).toBe(true)
    expect(isProviderInput({ ...input, kind: 'anthropic' })).toBe(true)
    for (const v of [
      { ...input, kind: 'gemini' },
      { ...input, name: ' ' },
      { ...input, base_url: 'javascript:alert(1)' },
      { ...input, extra: 1 },
      { name: input.name, kind: input.kind },
      [input.name, input.kind, input.base_url],
      null
    ]) {
      expect(isProviderInput(v)).toBe(false)
    }
  })

  it('isApiKey accepts printable keys only', () => {
    expect(isApiKey('sk-proj-AbC_123.xyz')).toBe(true)
    for (const v of ['', 'sk 1', 'sk-1\n', 'sk-1\r\nX-Evil: 1', 'chiave-è', 'k'.repeat(1001), null]) expect(isApiKey(v)).toBe(false)
  })

  it('isModelMeta accepts exactly the editable fields', () => {
    const meta = { enabled: true, context: 8192, cost_in: 0.5, cost_out: null, json: false }
    expect(isModelMeta(meta)).toBe(true)
    for (const v of [
      { ...meta, context: 0 },
      { ...meta, context: 1.5 },
      { ...meta, cost_in: -1 },
      { ...meta, cost_out: Infinity },
      { ...meta, enabled: 'yes' },
      { ...meta, name: 'x' },
      { enabled: true }
    ]) {
      expect(isModelMeta(v)).toBe(false)
    }
  })

  it('keys travel only over https or to this machine', () => {
    expect(keyAllowed('https://api.example.com/v1')).toBe(true)
    expect(keyAllowed('http://127.0.0.1:11434/v1')).toBe(true)
    expect(keyAllowed('http://localhost:1234/v1')).toBe(true)
    expect(keyAllowed('http://[::1]:1234/v1')).toBe(true)
    expect(keyAllowed('http://192.168.1.5:1234/v1')).toBe(false)
    expect(keyAllowed('http://api.example.com/v1')).toBe(false)
  })

  it('isLocalUrl recognizes this machine and the local network', () => {
    for (const u of ['http://127.0.0.1:11434/v1', 'http://localhost:1234', 'http://10.0.0.2', 'http://172.20.1.1', 'http://192.168.1.5', 'http://gpu.local']) {
      expect(isLocalUrl(u)).toBe(true)
    }
    for (const u of ['https://api.openai.com/v1', 'http://172.32.0.1', 'http://10.example.com', 'http://8.8.8.8']) expect(isLocalUrl(u)).toBe(false)
  })
})

describe('isExternalUrl', () => {
  it('allows only http(s)', () => {
    expect(isExternalUrl('https://example.com')).toBe(true)
    expect(isExternalUrl('http://example.com')).toBe(true)
    for (const u of ['file:///C:/x', 'javascript:alert(1)', 'ms-settings:', 'about:blank', '']) {
      expect(isExternalUrl(u)).toBe(false)
    }
  })
})
