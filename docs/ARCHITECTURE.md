# Architettura

```
┌──────────── Renderer (React, sandbox, no Node) ────────────┐
│ Chat UI · Pannello evidenze · Impostazioni · Viewer lezioni │
│        └─ <iframe sandbox="allow-scripts"> mini-app        │
└──────────── preload: API tipizzata e minima ───────────────┘
                     IPC (canali whitelistati, input validato)
┌──────────────────── Main process (Node) ───────────────────┐
│ core/store      SQLite (chat, messaggi, fonti, documenti, FTS5)
│ core/secrets    API key cifrate con safeStorage (DPAPI)     │
│ core/providers  adapter: openai-compatible, anthropic, gemini│
│ core/router     scelta automatica modello (regole)          │
│ core/search     adapter ricerca web + fetch pagine (SSRF guard)
│ core/docs       parsing + chunking + indicizzazione FTS5    │
│ core/research   pipeline Ricerca / Ricerca profonda / Ultra │
│ core/verify     claim, citazioni verbatim, contraddizioni   │
│ core/learn      generazione lezioni e mini-app              │
└─────────────────────────────────────────────────────────────┘
```

Stato attuale (Fase 2): finestra, preload, helper IPC validato; `src/main/store.ts` (SQLite, migrazioni, repository chat/messaggi/impostazioni/provider/chiavi/modelli); `src/main/providers.ts` (adapter `openai-compatible` e `anthropic`, ADR 008; `gemini`, ADR 022), chiavi cifrate con `safeStorage` e decifrate solo in `connection()` di `src/main/index.ts`; in `src/shared/`: i18n (dizionari JSON + `translate()`), router a regole (`router.ts`), preset dei provider (`presets.ts`); UI: chat in `src/renderer/src/App.tsx`, impostazioni in `Settings.tsx`. Fase 3: `src/main/docs.ts` (parsing, chunking, query FTS5, prompt con estratti; ADR 009), tabelle `documents`/`chunks`/`chunks_fts`/`citations`, `src/shared/citations.ts`, pannello evidenze in `App.tsx`; dopo la chiusura (ADR 010): `src/main/retrieval.ts` (riscrittura della query con il modello + fusione dei risultati), parsing in worker thread (`parse-worker.ts`, `worker-run.ts`), indice FTS5 contentless con caratteri CJK separati (migrazione 5). Fase 4: `src/main/search.ts` (SearXNG/Brave), `src/main/web.ts` + `web-worker.ts` (fetch con SSRF guard, Readability in worker), `src/main/research.ts` (pipeline). Tre modalità nello stesso canale `messages:send` (ADR 012): **Chat** (una chiamata in streaming, prompt "tutor" in `index.ts`), **Ricerca** (`normal`: niente pianificazione per domande autonome, passaggi scelti per parole chiave con `passages()`, risposta Markdown in streaming: 1 chiamata), **Ricerca profonda** (`deep`, ADR 014: prospettive pianificate dal modello capo, un agente per prospettiva in parallelo, deduplica delle affermazioni nel codice, revisione con lacune/verifiche/contraddizioni, seconda ondata, report Markdown in streaming con ripasso e analisi, controllo dei numeri nel codice). Azioni di studio (Approfondisci, Esempi ed esercizi, Ripasso) in `App.tsx`, inviate in modalità Chat. Resa e affidabilità (ADR 013): formule in MathML (`src/renderer/src/math.ts`, KaTeX), regola di formato e lingua comuni (`FORMAT`, `languageRule` in `research.ts`), `src/shared/reply.ts` (`stripThinking`, `looksSmall`), avvisi sotto le risposte (migrazione 8: modello, ripiego, troncamento), test di contrasto `e2e/theme.spec.ts`. Percorsi di studio (ADR 015): tabelle `courses`/`units`/`notes` (migrazione 9), `src/main/study.ts` (prompt e validatori di struttura e valutazione, contesto del percorso per il tutor), `src/shared/study.ts` (`nextUnit`), UI in `src/renderer/src/Course.tsx` e barra dell'argomento in `App.tsx`; ogni argomento è una normale chat esclusa dalla cronologia generale. Core Experience (ADR 016): `src/main/task.ts` (motore dei compiti deterministico: intenti, profondità, web, strumenti; `taskPrompt`) decide in `messages:send` tra chat e ricerca nella modalità predefinita `auto`; `src/shared/blocks.ts` (in `src/renderer/src/` fino alla Fase 6) valida i blocchi ```` ```chart ```` ed ```` ```exercise ```` delle risposte, che `Prose` (`ui.tsx`) disegna come grafici SVG ed esercizi interattivi; migrazione 10 (`messages.task`, `exercise_answers`), canale `messages:answer`. Verification Engine (ADR 017): `src/main/verify.ts` (normalizzazione, ricerca dei passaggi nella pagina scaricata, validazione delle affermazioni e delle contraddizioni) dopo il report di entrambe le Ricerche (`verifyMessages` in `research.ts`), migrazione 11 (`messages.evidence`), pannello in `src/renderer/src/Evidence.tsx`. Conoscenza Ultra (ADR 018): `src/main/ultra.ts`, migrazione 12. Lezioni interattive (ADR 019): `src/main/learn.ts` (piano JSON validato, mini-app HTML generate in parallelo, CSP, bridge, rotte del protocollo `learnaing-app://`), `src/shared/lesson.ts` (passi, esiti, livello successivo) e `src/shared/miniapp.ts` (schema dei messaggi `postMessage`), migrazione 13 (`messages.lesson`, `lesson_progress`), canale `lessons:app`, UI in `src/renderer/src/Lesson.tsx`; il renderer è servito da `learnaing://app/`. Gli altri moduli `core/*` arrivano dalle fasi successive.

## Confini
| Confine | Regola |
|---|---|
| Renderer → main | solo via `window.api` (preload) → `ipcMain.handle` tramite `handle()`: mittente verificato + argomenti validati |
| Main → rete | solo `fetch` verso provider configurati, motore di ricerca (SearXNG integrato su 127.0.0.1, o quello scelto in Impostazioni) e URL whitelistati (risultati di ricerca / input utente), SSRF guard |
| Modello → app | output JSON/testo validato; il modello non chiama strumenti |
| Mini-app → app | `postMessage` con schema fisso, validato nel renderer e nel main; nessuna rete (CSP, filtro delle richieste di sessione, WebRTC solo via proxy inesistente), nessun accesso al DOM padre o allo storage (ADR 019) |
| Dati → disco | un solo file SQLite nella cartella dati (portable: accanto all'exe; installato: `%APPDATA%`) |

## Decisioni chiave
1. Orchestrazione nel codice, non agente libero con tool-calling → [ADR 002](decisions/002-orchestrazione-nel-codice.md).
2. Provider = 3 protocolli (`openai-compatible`, `anthropic`, `gemini`) scritti con `fetch` + SSE; interfaccia unica `stream(messages, {model, json?, maxTokens, signal})`. Nuovi provider = config → [ADR 008](decisions/008-provider-chiavi-router.md), [ADR 022](decisions/022-provider-gemini.md).
3. Router modelli a regole sui metadati dei modelli; override manuale per chat e per fase → [ADR 020](decisions/020-export-import-e-modello-per-fase.md).
4. RAG con FTS5/BM25, niente vector DB → [ADR 003](decisions/003-no-vector-db.md).
5. Verifica deterministica: ogni citazione include testo verbatim controllato come sottostringa normalizzata della fonte; se non combacia → "non verificata" → [ADR 017](decisions/017-verifica-delle-affermazioni.md).
6. Ricerca web: `SearchProvider` con adapter a chiave (Brave) e SearXNG. Il nostro codice non fa scraping dei motori: lo fa SearXNG, un programma separato, incluso nell'app e avviato dal main su 127.0.0.1 (`src/main/searxng.ts`) → [ADR 021](decisions/021-searxng-integrato.md).
7. Ultra: ciclo iterativo con budget (iterazioni, fonti, token, costo, tempo), annullabile, stato salvato a ogni iterazione.
8. Export `.learnaing` = `VACUUM INTO` senza chiavi; import = validazione di schema e versione + merge (`src/main/backup.ts`) → [ADR 004](decisions/004-formato-export.md), [ADR 020](decisions/020-export-import-e-modello-per-fase.md).
9. Portable: dati accanto all'exe (`PORTABLE_EXECUTABLE_DIR`); DPAPI lega le chiavi all'utente Windows.

## Dipendenze ammesse
- Runtime: `react`, `react-dom`; `node:sqlite` (integrato); `pdfjs-dist`, `mammoth`, `@mozilla/readability` + `linkedom`, `marked` + `dompurify` (dalle fasi che li usano), `katex` (solo output MathML + `mhchem`, ADR 013).
- Dev: `electron`, `electron-vite`, `vite`, `@vitejs/plugin-react`, `electron-builder`, `typescript`, `vitest`, `@playwright/test`, `eslint` (+ `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks`), `@types/*`, `chart.js` (impacchettato come testo nel main e servito solo alle mini-app, ADR 019).
- Asset: font Inter (OFL) incluso come file in `src/renderer/src/fonts/`, non come pacchetto.
- Bundle del motore di ricerca (ADR 021, non pacchetti npm): Python embeddable ufficiale, SearXNG (AGPL-3.0, processo separato) e le sue dipendenze Python fissate con hash in `scripts/searxng/requirements.lock`; costruito in `vendor/searxng` da `npm run searxng`.
- Esclusi: SDK dei provider AI, LangChain e simili, vector DB, librerie di stato/i18n (i18n = dizionari JSON + `t()`).
