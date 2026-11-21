# Sicurezza

## Modello di minaccia
| Minaccia | Origine | Difesa |
|---|---|---|
| Esecuzione di codice dal renderer | XSS da Markdown/contenuti esterni | sandbox + contextIsolation + no Node, CSP rigida, DOMPurify |
| Abuso dell'IPC | renderer compromesso, frame estranei | preload minimo, `handle()` verifica il frame principale della nostra pagina e valida gli argomenti |
| Navigazione verso pagine ostili | link nei contenuti | `will-navigate` bloccato, `window.open` negato, http(s) nel browser solo dopo conferma |
| Furto delle API key | renderer, log, export | chiavi solo nel main, `safeStorage` (DPAPI) in una tabella separata, mai in IPC/log/export, mascherate negli errori |
| Chiave inviata all'host sbagliato | endpoint modificato, redirect, http in chiaro | endpoint immutabile (si elimina e si ricrea il provider), `redirect: 'error'`, chiave salvabile solo per `https` o loopback |
| Prompt injection | pagine e documenti letti | contenuti delimitati come dati (estratti dei documenti in `<excerpt>` non chiudibili dal testo, da Fase 3), nessun tool con effetti, citazioni accettate solo per estratti forniti, URL whitelistati, verifica citazioni verbatim (pianificata: Fase 5) |
| File ostili o corrotti | documenti allegati | file scelti solo dal dialogo del main, limiti di dimensione prima della lettura e di testo, controllo anti zip bomb sul DOCX, ogni errore di parsing tradotto senza crash, pdf.js senza eval e senza caricare font, HTML letto con linkedom (niente script/rete) |
| Esfiltrazione / SSRF | URL inventati dal modello, redirect | fetch solo di URL da ricerca/utente, blocco IP privati/localhost anche dopo redirect, limiti di dimensione/timeout, niente cookie (pianificato: arriva col fetch delle pagine) |
| Mini-app malevole | codice generato dal modello | iframe `sandbox="allow-scripts"` senza `allow-same-origin`, CSP `connect-src 'none'`, `postMessage` a schema fisso (pianificato: Fase 7) |
| Segreti nel repo | errori umani | `.gitignore`, gitleaks pre-commit e in CI, secret scanning e push protection di GitHub (repo pubblico) |
| Dipendenze vulnerabili | supply chain | dipendenze minime, `npm audit` in CI, Electron aggiornato a ogni fase, action CI fissate per SHA |
| Exe usato come runtime Node | malware che sfrutta un binario firmato | Electron fuses: RunAsNode / NODE_OPTIONS / `--inspect` disabilitati, integrità asar |

## Checklist (rieseguire a ogni fase)
- [ ] Fuses attivi sull'exe impacchettato (`npx @electron/fuses read --app "dist/win-unpacked/LearnAIng.exe"`): RunAsNode, NodeOptions, NodeCliInspect disabilitati; AsarIntegrity e OnlyLoadAppFromAsar abilitati.
- [ ] `webPreferences` invariati: `contextIsolation`, `sandbox`, `!nodeIntegration`, `webSecurity`.
- [ ] CSP di produzione senza `unsafe-inline`/`unsafe-eval`/origini remote (`grep unsafe out/renderer/index.html` → vuoto).
- [ ] Ogni nuovo canale IPC passa da `handle()` con validatore; il preload non espone `ipcRenderer`.
- [ ] E2E verde: niente `require`/`process` nel renderer, script inline bloccati, navigazione e `window.open` bloccati.
- [ ] Nessuna chiave in IPC, log o export (test dedicati dalla Fase 2).
- [ ] Contenuti esterni delimitati nei prompt; output modello validato.
- [ ] `npm audit --audit-level=high` pulito; Electron all'ultima versione stabile.
- [ ] gitleaks attivo (`git config core.hooksPath` → `.githooks`).
- [ ] `security-review` eseguita nelle fasi 0, 2, 4, 7, 8.

## Note
- In dev la CSP consente `unsafe-inline` per script e stili (preamble React Refresh e CSS di Vite): plugin `dev-csp` in `electron.vite.config.ts`, applicato solo al dev server.
- Fase 1: `LEARNAING_DATA_DIR` (cartella dati alternativa per gli E2E) è letta solo se l'app non è impacchettata, come `ELECTRON_RENDERER_URL`. Le impostazioni via IPC accettano solo chiavi e valori in whitelist (`isSetting`), robusta anche a `__proto__`/`constructor`. Il Markdown passa da DOMPurify; i link ricevono `target="_blank"` e quindi escono solo tramite `setWindowOpenHandler` (conferma, solo http(s)). Gli E2E verificano che `<script>` e `onerror` iniettati non arrivino al DOM.
- Fase 2 (ADR 008): la chiave si decifra solo in `connection()` (`src/main/index.ts`) al momento della richiesta; `providers:list` restituisce solo `has_key`, `providers:setKey` è in sola scrittura. Validatori: `isEndpoint` (http(s), niente credenziali/query/fragment nell'URL), `isApiKey` (ASCII stampabile, niente CR/LF: niente header injection), `isProviderInput`/`isModelMeta` con chiavi esatte. L'E2E `e2e/providers.spec.ts` verifica con un provider mock che la chiave arriva al server ma non al DOM, alle risposte IPC, a stdout/stderr del main, alla console del renderer né in chiaro nei file della cartella dati (DB e profilo Chromium), anche quando il server la rimanda in un errore. Il test è stato provato togliendo il mascheramento: fallisce.
- `safeStorage` è usato nelle varianti asincrone (`encryptStringAsync`/`decryptStringAsync`); se Windows segnala che una chiave va ricifrata (`shouldReEncrypt`), il main la riscrive. `models:check` accetta solo un id intero e manda al provider un prompt fisso; il motivo salvato in `check_error` passa dallo stesso mascheramento degli altri errori.
- Fase 3 (ADR 009): `docs:add` apre il dialogo di sistema nel main; il renderer non può indicare percorsi né mandare byte. I limiti (20 MB, 2 milioni di caratteri, 20 file, 100 MB dichiarati nello ZIP del DOCX) sono controllati prima del parsing; file corrotti, cifrati, scansionati o di tipo sbagliato diventano un messaggio per file (test unitari e E2E con fixture sintetiche generate in memoria, `src/main/test-fixtures.ts`). La query FTS5 contiene solo parole tra virgolette. Gli estratti vanno al modello come dati dichiarati non affidabili; il testo non può chiudere il blocco `<excerpt>`. I numeri `[n]` della risposta diventano citazioni solo se corrispondono a un estratto fornito; nel renderer diventano pulsanti dopo DOMPurify, e l'HTML risultante è sanitizzato di nuovo. Il pannello evidenze mostra il passaggio come testo semplice. Limiti noti: il controllo zip bomb si fida delle dimensioni dichiarate; il parsing gira nel main process (un file enorme o ostile blocca l'IPC finché dura). `@napi-rs/canvas` (nativa, facoltativa per pdf.js) è esclusa dal pacchetto.
- Dopo la Fase 3 (ADR 010): il parsing gira in un worker thread con heap massimo di 1,5 GB e timeout di 120 s, poi viene terminato (errore `heavy`); il main non si blocca più. Il limite di heap non copre i Buffer, quindi uno ZIP che mente sulle dimensioni è fermato solo dal timeout. La riscrittura della domanda per la ricerca manda al modello le ultime 6 battute delimitate come dati non affidabili (`<conversation>`/`<turn>`/`<question>`, tag non chiudibili dal testo); la sua risposta diventa solo parole chiave tra virgolette tramite `ftsQuery`, mai sintassi FTS5, e non entra nel prompt della risposta. Il prompt injection resta un rischio sul contenuto delle parole chiave, ma l'effetto massimo è una ricerca peggiore.
- La chiave viene mascherata prima di tagliare il dettaglio dell'errore (300 caratteri): con l'ordine inverso una chiave a cavallo del taglio usciva in parte (trovato dalla security review di Fase 2, test di regressione in `providers.test.ts`).
- Limite noto: un renderer compromesso (serve prima un'XSS, bloccata da DOMPurify e CSP) potrebbe creare un provider verso un host qualsiasi e usare il main come proxy di rete, aggirando `connect-src`. Non ottiene chiavi esistenti. È intrinseco agli endpoint configurabili; la ricerca dei server locali sonda solo gli URL fissi dei preset.
- L'`eval` non è verificabile in E2E: `page.evaluate` di Playwright passa da CDP e ignora la CSP. Si verifica invece il blocco di uno script inline iniettato.
- Firma: un certificato self-signed non soddisfa Smart App Control (serve una radice del programma Microsoft). Prima della distribuzione serve un certificato di una CA riconosciuta. Se il certificato self-signed di prova resta tra le radici attendibili dell'utente, la sua chiave privata (non esportabile) non va mai copiata né committata.
