import { expect, test } from '@playwright/test'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import en from '../src/shared/locales/en.json'

const electronPath = createRequire(__filename)('electron') as string

// Spawned directly: the app stops at a modal error box, which Playwright's launcher would wait on forever.
test('a portable data folder that cannot be created is reported, not a crash', async () => {
  const exeDir = test.info().outputPath('portable')
  mkdirSync(exeDir, { recursive: true })
  // A file where the folder should go fails like a read-only location (Program Files, read-only share).
  writeFileSync(join(exeDir, 'LearnAIng-data'), '')
  // The portable launcher announces its exe too; the app trusts the folder only when that exe is in it.
  const exe = join(exeDir, 'LearnAIng.exe')
  writeFileSync(exe, '')
  // The failed portable folder leaves userData at its default (%APPDATA%\LearnAIng): Chromium would write there, next
  // to a real profile. A scratch folder of this test instead.
  const userData = test.info().outputPath('user-data')
  const child = spawn(electronPath, ['.', '--lang=en-US', `--user-data-dir=${userData}`], { env: { ...process.env, PORTABLE_EXECUTABLE_DIR: exeDir, PORTABLE_EXECUTABLE_FILE: exe } })
  let output = ''
  child.stdout.on('data', (d) => (output += d))
  child.stderr.on('data', (d) => (output += d))
  try {
    await expect.poll(() => output, { timeout: 20_000 }).toContain(en['db.openError'].split('{')[0])
    expect(output).toContain('EEXIST')
    expect(output).not.toMatch(/threw an error|Uncaught Exception/)
    expect(readdirSync(exeDir).sort()).toEqual(['LearnAIng-data', 'LearnAIng.exe'])
    await expect.poll(() => existsSync(join(userData, 'Code Cache')), { message: 'Chromium profile in the scratch folder' }).toBe(true)
  } finally {
    child.kill()
  }
})
