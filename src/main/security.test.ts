import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  isApiKey,
  isDevToolsOrReloadKey,
  isEndpoint,
  isExternalUrl,
  isId,
  isLinkLocal,
  isLocalUrl,
  isModelMeta,
  isProviderInput,
  isPublicAddress,
  isSetting,
  isText,
  isTrustedSender,
  KEY_FRAGMENT_MIN,
  keyAllowed,
  needsConfirmation,
  portableLauncherDir,
  redactKey,
  rendererFile
} from './security'

const prod = 'learnaing://app/index.html'
const file = 'file:///C:/app/resources/app.asar/out/renderer/index.html'

describe('isTrustedSender', () => {
  it('accepts the renderer page, ignoring path, hash and query', () => {
    expect(isTrustedSender(prod + '#/chat', prod)).toBe(true)
    expect(isTrustedSender('learnaing://app/other.html?x', prod)).toBe(true)
    expect(isTrustedSender(file + '#/chat', file)).toBe(true)
    expect(isTrustedSender('http://localhost:5173/x', 'http://localhost:5173/')).toBe(true)
  })
  it('rejects other hosts, files, origins, protocols and garbage', () => {
    expect(isTrustedSender('learnaing://evil/index.html', prod)).toBe(false)
    expect(isTrustedSender('learnaing:///index.html', 'learnaing:///x')).toBe(false) // no host at all
    expect(isTrustedSender('file:///C:/evil/index.html', file)).toBe(false)
    expect(isTrustedSender(file, prod)).toBe(false)
    expect(isTrustedSender('http://localhost:5174/', 'http://localhost:5173/')).toBe(false)
    expect(isTrustedSender('https://example.com/', prod)).toBe(false)
    expect(isTrustedSender('learnaing-app://lesson/1/1', prod)).toBe(false)
    expect(isTrustedSender('learnaing-app://app/index.html', prod)).toBe(false)
    expect(isTrustedSender(undefined, prod)).toBe(false)
    expect(isTrustedSender('not a url', prod)).toBe(false)
  })
})

describe('rendererFile: the UI files behind learnaing://app (SEC-03)', () => {
  const root = resolve('/app/out/renderer')
  it('maps paths inside the build folder', () => {
    expect(rendererFile(root, 'learnaing://app/')).toBe(join(root, 'index.html'))
    expect(rendererFile(root, 'learnaing://app/index.html#/x')).toBe(join(root, 'index.html'))
    expect(rendererFile(root, 'learnaing://app/assets/index-a1.js?v=1')).toBe(join(root, 'assets', 'index-a1.js'))
    expect(rendererFile(root, 'learnaing://app/fonts/Inter%20Var.woff2')).toBe(join(root, 'fonts', 'Inter Var.woff2'))
  })
  it('dot segments are resolved by the URL parser first, so they stay inside', () => {
    for (const url of ['learnaing://app/../main/index.js', 'learnaing://app/%2e%2e/main/index.js']) expect(rendererFile(root, url)).toBe(join(root, 'main', 'index.js'))
    expect(rendererFile(root, 'learnaing://app/C:%5cWindows%5cwin.ini')?.startsWith(root)).toBe(true)
  })
  it.each([
    'learnaing://app/..%2f..%2fmain%2findex.js',
    'learnaing://app/..%5c..%5cmain%5cindex.js',
    'learnaing://app/%00x',
    'learnaing://app/%E0%A4%A',
    'learnaing://other/index.html',
    'learnaing-app://app/index.html',
    'file:///C:/Windows/win.ini',
    'not a url'
  ])('refuses %s', (url) => {
    expect(rendererFile(root, url)).toBeNull()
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
    // A phase's model: a model id, or '' for automatic.
    expect(isSetting('route.extract', '12')).toBe(true)
    expect(isSetting('route.chat', '')).toBe(true)
    for (const v of ['0', '-1', '1.5', 'x', '12 ', 12, null]) expect(isSetting('route.chat', v), String(v)).toBe(false)
    expect(isSetting('route.other', '1')).toBe(false)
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
    expect(isProviderInput({ ...input, kind: 'gemini' })).toBe(true)
    for (const v of [
      { ...input, kind: 'cohere' },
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

  it('recognizes IPv4-mapped and IPv6 local forms', () => {
    expect(isEndpoint('http://[::ffff:127.0.0.1]:1234/v1')).toBe(true)
    expect(keyAllowed('http://[::ffff:127.0.0.1]:1234/v1')).toBe(true)
    expect(keyAllowed('http://[::127.0.0.1]:1234/v1')).toBe(true)
    expect(keyAllowed('http://[::ffff:192.168.1.5]:1234/v1')).toBe(false)
    expect(isLocalUrl('http://[::ffff:192.168.1.5]:8080')).toBe(true)
    expect(isLocalUrl('http://[::ffff:8.8.8.8]')).toBe(false)
    expect(isLocalUrl('http://[fd12:3456::1]:8080')).toBe(true)
    expect(isLocalUrl('http://[fe80::1]:8080')).toBe(true)
    expect(isLocalUrl('https://[2001:db8::1]/v1')).toBe(false)
  })

  it('checks the raw text, not only what WHATWG URL makes of it', () => {
    for (const u of ['https:api.example.com/v1', 'https://:@api.example.com/v1', 'https://api.exa\nmple.com/v1', ' https://api.example.com', 'https://api.example.com/v1?', 'https://api.example.com/v1#']) {
      expect(isEndpoint(u), u).toBe(false)
    }
    expect(isEndpoint('HTTPS://API.Example.com/v1')).toBe(true)
  })

  it('rejects extra or prototype keys, even when they are own properties from JSON', () => {
    const provider = JSON.parse('{"name":"Ollama","kind":"openai-compatible","base_url":"http://127.0.0.1:11434/v1","__proto__":{}}')
    expect(isProviderInput(provider)).toBe(false)
    const meta = JSON.parse('{"enabled":true,"context":8192,"cost_in":null,"cost_out":null,"json":false,"__proto__":{}}')
    expect(isModelMeta(meta)).toBe(false)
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

describe('endpoint checks', () => {
  const presets = ['https://api.openai.com/v1', 'http://127.0.0.1:11434/v1']

  it('isLinkLocal refuses 169.254/16 and fe80::/10 in every spelling (cloud metadata)', () => {
    for (const u of [
      'http://169.254.169.254/latest',
      'http://169.254.0.1:8080/v1',
      'http://2852039166/',
      'http://[::ffff:169.254.169.254]/',
      'http://[fe80::1]:8080/v1',
      'http://[feb0::1]/v1'
    ]) {
      expect(isLinkLocal(u), u).toBe(true)
    }
    for (const u of ['http://169.253.0.1', 'http://169.255.0.1', 'http://[fec0::1]/v1', 'https://api.openai.com/v1', 'http://192.168.1.5']) {
      expect(isLinkLocal(u), u).toBe(false)
    }
  })

  it('needsConfirmation: loopback and exact presets pass, any other host asks', () => {
    for (const u of ['http://127.0.0.1:9/v1', 'http://localhost:1234/v1', 'http://[::1]:1234/v1', 'http://[::ffff:127.0.0.1]:1234/v1', 'https://api.openai.com/v1', 'https://API.openai.com:443/v1', 'http://127.0.0.1:11434/v1']) {
      expect(needsConfirmation(u, presets), u).toBe(false)
    }
    for (const u of ['https://api.openai.com/v1/', 'http://api.openai.com/v1', 'https://api.openai.com.evil.example/v1', 'https://example.com/v1', 'http://192.168.1.5:8080', 'http://[fe80::1]:8080']) {
      expect(needsConfirmation(u, presets), u).toBe(true)
    }
  })
})

describe('portableLauncherDir', () => {
  const folder = resolve('LearnAIng-portable')
  const exe = join(folder, 'LearnAIng.exe')
  const exists = (p: string) => p === exe

  it('accepts the folder the portable launcher announces, when its exe is in it', () => {
    expect(portableLauncherDir(folder, exe, exists)).toBe(folder)
  })
  it('ignores PORTABLE_EXECUTABLE_DIR alone, an exe elsewhere or a missing exe', () => {
    expect(portableLauncherDir(folder, undefined, exists)).toBeUndefined()
    expect(portableLauncherDir(undefined, exe, exists)).toBeUndefined()
    expect(portableLauncherDir(folder, resolve('other', 'LearnAIng.exe'), () => true)).toBeUndefined()
    expect(portableLauncherDir(folder, exe, () => false)).toBeUndefined()
  })
  it('compares the folder case-insensitively, as Windows does', () => {
    expect(portableLauncherDir(folder.toUpperCase(), exe, exists)).toBeDefined()
  })
  it('works from the root of a USB stick ("E:" from the launcher)', () => {
    expect(portableLauncherDir('E:', 'E:\\LearnAIng.exe', () => true)).toBe('E:\\')
    expect(portableLauncherDir('E:\\', 'E:\\LearnAIng.exe', () => true)).toBe('E:\\')
  })
})

describe('isDevToolsOrReloadKey', () => {
  it('blocks F12, F5, Ctrl+R and Ctrl+Shift+I/J/C', () => {
    expect(isDevToolsOrReloadKey('F12', false, false)).toBe(true)
    expect(isDevToolsOrReloadKey('F5', false, false)).toBe(true)
    expect(isDevToolsOrReloadKey('r', true, false)).toBe(true)
    expect(isDevToolsOrReloadKey('R', true, true)).toBe(true)
    for (const k of ['I', 'J', 'C']) expect(isDevToolsOrReloadKey(k, true, true)).toBe(true)
  })
  it('leaves copy, paste and plain letters alone', () => {
    expect(isDevToolsOrReloadKey('c', true, false)).toBe(false)
    expect(isDevToolsOrReloadKey('v', true, false)).toBe(false)
    expect(isDevToolsOrReloadKey('i', false, true)).toBe(false)
    expect(isDevToolsOrReloadKey('r', false, false)).toBe(false)
  })
})

describe('isPublicAddress', () => {
  it.each(['::ffff:0:7f00:1', '::ffff:0:127.0.0.1', '::FFFF:0:A9FE:A9FE', '0:0:0:0:ffff:0:8.8.8.8', '::ffff:0:0:0'])(
    'SIIT translation %s is not public',
    (ip) => expect(isPublicAddress(ip)).toBe(false)
  )

  it('keeps IPv4-mapped and ordinary public addresses public', () => {
    expect(isPublicAddress('::ffff:8.8.8.8')).toBe(true)
    expect(isPublicAddress('2606:4700:4700::1111')).toBe(true)
  })
})

describe('redactKey', () => {
  // Fake key with the characters that need escaping in JSON and in URLs.
  const key = 'sk-test-FAKE"q\\7Zp9Lm2Xw4Rt8Vb6'
  const variants = (k: string) => [k, JSON.stringify(k).slice(1, -1), encodeURIComponent(k)]
  const fragments = (s: string, min: number) => {
    const out: string[] = []
    for (let i = 0; i + min <= s.length; i++) for (let end = i + min; end <= s.length; end++) out.push(s.slice(i, end))
    return out
  }
  /** True if `out` contains any key run of KEY_FRAGMENT_MIN+ characters, plain, JSON-escaped or URL-encoded. */
  const leaks = (out: string, k: string) => variants(k).some((v) => fragments(v, KEY_FRAGMENT_MIN).some((f) => out.includes(f)))

  it('masks the exact key', () => {
    const out = redactKey(`Incorrect API key provided: ${key}`, key)
    expect(out).toBe('Incorrect API key provided: ***')
    expect(leaks(out, key)).toBe(false)
  })

  it('masks a prefix, a suffix and a middle fragment', () => {
    const prefix = redactKey(`echo ${key.slice(0, 10)} end`, key)
    expect(prefix).toBe('echo *** end')
    expect(leaks(prefix, key)).toBe(false)
    const suffix = redactKey(`tail ${key.slice(-4)}`, key)
    expect(suffix).toBe('tail ***')
    expect(leaks(suffix, key)).toBe(false)
    const middle = redactKey(`leaked: ${key.slice(8, 14)}!`, key)
    expect(middle).toBe('leaked: ***!')
    expect(leaks(middle, key)).toBe(false)
  })

  it('masks an OpenAI-style partial echo', () => {
    const out = redactKey(`Incorrect API key provided: ${key.slice(0, 12)}${'*'.repeat(20)}${key.slice(-4)}`, key)
    expect(out).toBe('Incorrect API key provided: ' + '*'.repeat(26)) // 3 + 20 + 3: the masks and the stars
    expect(leaks(out, key)).toBe(false)
  })

  it('masks the JSON-escaped key', () => {
    const out = redactKey(JSON.stringify({ k: key }), key)
    expect(out).toBe('{"k":"***"}')
    expect(leaks(out, key)).toBe(false)
  })

  it('masks the URL-encoded key', () => {
    const out = redactKey(`https://example.org/?k=${encodeURIComponent(key)}`, key)
    expect(out).toBe('https://example.org/?k=***')
    expect(leaks(out, key)).toBe(false)
  })

  it('masks a key repeated twice', () => {
    const out = redactKey(`${key} and ${key}`, key)
    expect(out).toBe('*** and ***')
    expect(leaks(out, key)).toBe(false)
  })

  it('leaves text unchanged without a key', () => {
    expect(redactKey('HTTP 401: Unauthorized', undefined)).toBe('HTTP 401: Unauthorized')
    expect(redactKey('HTTP 401: Unauthorized', '')).toBe('HTTP 401: Unauthorized')
    expect(redactKey('HTTP 401: Unauthorized', key)).toBe('HTTP 401: Unauthorized')
  })

  it('masks a short key when it appears whole', () => {
    expect(redactKey('token abc here', 'abc')).toBe('token *** here')
    expect(redactKey('x ab', 'ab')).toBe('x ***')
  })

  it('leaves fragments shorter than KEY_FRAGMENT_MIN unmasked (documented limit)', () => {
    expect(redactKey('prefix sk- only', key)).toBe('prefix sk- only')
  })
})
