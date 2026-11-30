import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    plugins: [
      {
        // electron-vite's `?nodeWorker` module ids hold the importer's absolute path (C:/Users/<name>/...), and Rolldown
        // prints module ids as comments: without this the shipped bundle carries the build machine's user name.
        name: 'strip-local-paths',
        renderChunk: (code) => code.replace(/^\/\/ .*[?&]importer=.*$/gm, '')
      }
    ]
  },
  preload: {},
  renderer: {
    // electron-vite leaves the renderer unminified: ~760 KB of JS to parse on every start instead of ~340 KB.
    build: { minify: true },
    plugins: [
      react(),
      {
        // Dev only: React Refresh preamble and Vite CSS are inline. Production CSP stays strict.
        name: 'dev-csp',
        apply: 'serve',
        transformIndexHtml: (html) =>
          html
            .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
            .replace("style-src 'self'", "style-src 'self' 'unsafe-inline'")
      }
    ]
  }
})
