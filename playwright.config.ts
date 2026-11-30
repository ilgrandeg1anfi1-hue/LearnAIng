import { defineConfig } from '@playwright/test'

// E2E runs never reach the real web: the built-in SearXNG (vendor/searxng, ADR 021) is off unless a spec turns it on
// (only e2e/searxng.local.spec.ts). A folder without python.exe disables it.
process.env.LEARNAING_SEARXNG_DIR ??= 'none'

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  projects: [
    { name: 'openai-compatible', testIgnore: /gemini\.spec\.ts$/ },
    // The model-driven features again, on a Google Gemini provider (the mock's Gemini bridge, ADR 022).
    { name: 'gemini', testMatch: /(chat|core|documents|research|ultra|courses|lessons|providers|gemini)\.spec\.ts$/ }
  ]
})
