// Builds vendor/searxng, the search engine shipped with the app (ADR 021): the official Windows embeddable Python,
// SearXNG at a pinned commit and its dependencies as pinned, hash-checked Windows wheels. Nothing is installed on the
// build machine: a Python with pip (any recent one, PYTHON or `python` on PATH) only downloads and unpacks the wheels.
// Skips when vendor/searxng is already this exact build.
//   node scripts/searxng/fetch.mjs          build (run by the dist scripts and the release workflows)
//   node scripts/searxng/fetch.mjs --lock   after a version bump: re-resolve requirements.lock from SearXNG's requirements.txt
/* global console, fetch */
import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const PYTHON = { version: '3.14.10', sha256: '90905e64a840557d8c1bc4f5b74db3d7ee85e3ffb217611cac1c7813acea4159' }
const SEARXNG = { commit: 'a7163d091037cae586c444b05f22ecca162bb492', sha256: 'e866c8299f7c8f2c2ddc8b79679322cd7509d176a405b553fe3d05c5c93f10e1' }

const here = dirname(fileURLToPath(import.meta.url))
const vendor = join(here, '../../vendor')
const out = join(vendor, 'searxng')
const work = join(vendor, '.work')
const lockFile = join(here, 'requirements.lock')
const OWN_FILES = ['learnaing_searxng.py', 'pwd.py', 'settings.yml']
const licenses = join(here, 'licenses')
const sourceArchive = `searxng-${SEARXNG.commit}.tar.gz`

// Libraries compiled into the native files of the wheels, whose license texts the wheels do not carry. Versions as the
// binaries report them (curl_cffi's curl_version(), lxml.etree.LIB*_VERSION, yaml._yaml.get_version_string()); texts in
// scripts/searxng/licenses/, taken from each project's repository at that version. Re-check after a lock update.
const NATIVE = [
  ['curl_cffi', 'site-packages/curl_cffi.libs/libcurl-impersonate-*.dll', [
    ['libcurl 8.23.0', 'curl', 'curl.txt', 'https://github.com/curl/curl/blob/curl-8_23_0/COPYING'],
    ['curl-impersonate 2.3.1', 'MIT', 'curl-impersonate.txt', 'https://github.com/lexiforest/curl-impersonate/blob/v2.3.1/LICENSE'],
    ['BoringSSL 156c7b75ae9b8c3b3f847acf264f17594c3859fb', 'Apache-2.0', 'boringssl.txt', 'https://github.com/google/boringssl/blob/156c7b75ae9b8c3b3f847acf264f17594c3859fb/LICENSE'],
    ['zlib 1.3.1', 'Zlib', 'zlib.txt', 'https://github.com/madler/zlib/blob/v1.3.1/LICENSE'],
    ['brotli 1.2.1', 'MIT', 'brotli.txt', 'https://github.com/google/brotli/blob/v1.2.1/LICENSE'],
    ['zstd 1.5.7', 'BSD-3-Clause (dual BSD/GPLv2, used under BSD)', 'zstd.txt', 'https://github.com/facebook/zstd/blob/v1.5.7/LICENSE'],
    ['c-ares 1.34.9', 'MIT', 'c-ares.txt', 'https://github.com/c-ares/c-ares/blob/v1.34.9/LICENSE.md'],
    ['nghttp2 1.63.0', 'MIT', 'nghttp2.txt', 'https://github.com/nghttp2/nghttp2/blob/v1.63.0/COPYING'],
    ['ngtcp2 1.20.0', 'MIT', 'ngtcp2.txt', 'https://github.com/ngtcp2/ngtcp2/blob/v1.20.0/COPYING'],
    ['nghttp3 1.15.0', 'MIT', 'nghttp3.txt', 'https://github.com/ngtcp2/nghttp3/blob/v1.15.0/COPYING']
  ]],
  ['cffi', 'site-packages/_cffi_backend.*.pyd', [
    ['libffi (copy in cffi 2.1.1, src/c/libffi_x86_x64)', 'MIT', 'libffi.txt', 'https://github.com/python-cffi/cffi/blob/v2.1.1/src/c/libffi_x86_x64/LICENSE']
  ]],
  ['PyYAML', 'site-packages/yaml/_yaml.*.pyd', [['libyaml 0.2.5', 'MIT', 'libyaml.txt', 'https://github.com/yaml/libyaml/blob/0.2.5/License']]],
  ['lxml', 'site-packages/lxml/*.pyd', [
    ['libxml2 2.11.9, libxslt 1.1.45, libexslt', 'MIT', 'site-packages/lxml-6.1.3.dist-info/licenses/LICENSES.txt', 'lxml LICENSES.txt'],
    ['zlib (version not reported)', 'Zlib', 'zlib.txt', 'https://www.zlib.net/zlib_license.html'],
    ['iconv (version not reported; lxml declares it LGPL-2.1)', 'LGPL-2.1', 'lgpl-2.1.txt', 'https://www.gnu.org/licenses/old-licenses/lgpl-2.1.txt']
  ]]
]
const [major, minor] = PYTHON.version.split('.')
const pip = (...args) => execFileSync(process.env.PYTHON ?? 'python', ['-m', 'pip', '--disable-pip-version-check', ...args], { stdio: 'inherit' })
const WHEELS = ['--only-binary=:all:', '--platform', 'win_amd64', '--implementation', 'cp', '--python-version', `${major}.${minor}`]
// Windows' own bsdtar unpacks both zip and tar.gz; Git's GNU tar on PATH would not read the zip.
const tar = (...args) => execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), args, { stdio: 'inherit' })
const sha256 = (data) => createHash('sha256').update(data).digest('hex')

async function download(url, expected, file) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  const data = Buffer.from(await res.arrayBuffer())
  if (sha256(data) !== expected) throw new Error(`${url}: SHA-256 ${sha256(data)}, expected ${expected}`)
  writeFileSync(file, data)
}

/** SearXNG's sources at the pinned commit: only the searx package, its license and its requirements. */
async function searxngSources(dest) {
  const archive = join(work, 'searxng.tar.gz')
  await download(`https://codeload.github.com/searxng/searxng/tar.gz/${SEARXNG.commit}`, SEARXNG.sha256, archive)
  mkdirSync(dest, { recursive: true })
  const top = `searxng-${SEARXNG.commit}`
  tar('-xzf', archive, '-C', dest, '--strip-components', '1', `${top}/searx`, `${top}/LICENSE`, `${top}/requirements.txt`)
}

/** Every wheel SearXNG needs on Windows, pinned with its hash: what a build installs, and nothing else. */
async function lock() {
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  await searxngSources(join(work, 'src'))
  const wheels = join(work, 'wheels')
  pip('download', '--dest', wheels, ...WHEELS, '-r', join(work, 'src', 'requirements.txt'))
  const lines = readdirSync(wheels)
    .filter((f) => f.endsWith('.whl'))
    .sort()
    .map((f) => {
      const [name, version] = f.split('-')
      return `${name}==${version} --hash=sha256:${sha256(readFileSync(join(wheels, f)))}`
    })
  const header = `# Generated by scripts/searxng/fetch.mjs --lock for SearXNG ${SEARXNG.commit}, Python ${major}.${minor} win_amd64.\n`
  writeFileSync(lockFile, header + lines.join('\n') + '\n')
  rmSync(work, { recursive: true, force: true })
  console.log(`${lockFile}: ${lines.length} wheels`)
}

/** One line per shipped component: name, version, license and where its full terms are (AGPL and wheel licenses). */
function notices() {
  const site = join(out, 'site-packages')
  const lines = [
    `SearXNG ${SEARXNG.commit} - AGPL-3.0-or-later - license in searxng/LICENSE, upstream https://github.com/searxng/searxng/tree/${SEARXNG.commit}`,
    `  Complete corresponding source: ${sourceArchive}, the upstream archive of that commit as GitHub serves it (SHA-256 ${SEARXNG.sha256}), unmodified.`,
    '  The copy that runs (searxng/) is not the whole repository and is not byte-for-byte upstream:',
    '  - only searx/ and LICENSE are kept (docs, tests, client sources of the minified files in searx/static, build tools are in the archive);',
    `  - added by LearnAIng's build (scripts/searxng/fetch.mjs): searx/version_frozen.py, the version file SearXNG's own tooling writes for copies outside git;`,
    '  - no file of searx/ is changed or removed. Run by launcher/learnaing_searxng.py with settings.yml and launcher/pwd.py (LearnAIng files, MIT).',
    `Python ${PYTHON.version} (Windows embeddable package) - PSF-2.0 and included licenses - python/LICENSE.txt, https://www.python.org`
  ]
  for (const dir of readdirSync(site).filter((d) => d.endsWith('.dist-info')).sort()) {
    const meta = readFileSync(join(site, dir, 'METADATA'), 'utf8').split(/\r?\n\r?\n/)[0]
    const field = (name) => meta.match(new RegExp(`^${name}: (.+)$`, 'm'))?.[1]?.trim()
    const license = field('License-Expression') ?? meta.match(/^Classifier: License :: (?:OSI Approved :: )?(.+)$/m)?.[1] ?? field('License') ?? 'see license files'
    lines.push(`${field('Name')} ${field('Version')} - ${license} - license files in site-packages/${dir}/`)
  }
  lines.push('', 'Libraries compiled into native files of the packages above (license texts in licenses/ unless noted):')
  for (const [pkg, files, libs] of NATIVE) {
    lines.push(`${pkg} (${files}):`)
    for (const [name, license, file, from] of libs) lines.push(`  ${name} - ${license} - ${file.includes('/') ? file : `licenses/${file}`} (${from})`)
  }
  const intro = 'Third-party software shipped with LearnAIng to run its built-in web search (ADR 021). Each runs as a separate program.\n\n'
  writeFileSync(join(out, 'THIRD-PARTY-NOTICES.txt'), intro + lines.join('\n') + '\n')
}

async function build() {
  const own = [fileURLToPath(import.meta.url), ...OWN_FILES.map((f) => join(here, f)), ...readdirSync(licenses).sort().map((f) => join(licenses, f))]
  const stamp = sha256([PYTHON.version, SEARXNG.commit, readFileSync(lockFile), ...own.map((f) => readFileSync(f))].join('\n'))
  if (existsSync(join(out, '.stamp')) && readFileSync(join(out, '.stamp'), 'utf8') === stamp) return console.log('vendor/searxng is up to date')
  rmSync(out, { recursive: true, force: true })
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })

  const python = join(work, 'python.zip')
  await download(`https://www.python.org/ftp/python/${PYTHON.version}/python-${PYTHON.version}-embed-amd64.zip`, PYTHON.sha256, python)
  mkdirSync(join(out, 'python'), { recursive: true })
  tar('-xf', python, '-C', join(out, 'python'))
  // The ._pth file is the whole import path (PYTHONPATH and the user's site-packages are ignored).
  const pth = ['python' + major + minor + '.zip', '.', '..\\launcher', '..\\site-packages', '..\\searxng']
  writeFileSync(join(out, 'python', `python${major}${minor}._pth`), pth.join('\r\n') + '\r\n')

  await searxngSources(join(out, 'searxng'))
  rmSync(join(out, 'searxng', 'requirements.txt'))
  // AGPL: the complete source of what runs, shipped with it (the minified client files' sources are not in searx/).
  cpSync(join(work, 'searxng.tar.gz'), join(out, sourceArchive))
  // SearXNG's own mechanism for copies outside git (searx/version.py): otherwise it runs `git` at every start.
  writeFileSync(
    join(out, 'searxng', 'searx', 'version_frozen.py'),
    `# Generated by LearnAIng's scripts/searxng/fetch.mjs (searx/version.py freeze format)\nVERSION_STRING = "${SEARXNG.commit.slice(0, 7)}"\nVERSION_TAG = "${SEARXNG.commit.slice(0, 7)}"\nDOCKER_TAG = ""\nGIT_URL = "https://github.com/searxng/searxng"\nGIT_BRANCH = "${SEARXNG.commit}"\n`
  )

  pip('install', '--no-compile', '--no-deps', '--require-hashes', ...WHEELS, '--target', join(out, 'site-packages'), '-r', lockFile)
  rmSync(join(out, 'site-packages', 'bin'), { recursive: true, force: true }) // console scripts for another Python

  mkdirSync(join(out, 'launcher'))
  for (const f of OWN_FILES) cpSync(join(here, f), join(out, f === 'settings.yml' ? f : join('launcher', f)))
  cpSync(licenses, join(out, 'licenses'), { recursive: true })
  notices()
  writeFileSync(join(out, '.stamp'), stamp)
  rmSync(work, { recursive: true, force: true })
  console.log(`vendor/searxng: SearXNG ${SEARXNG.commit.slice(0, 7)}, Python ${PYTHON.version}`)
}

await (process.argv.includes('--lock') ? lock() : build())
