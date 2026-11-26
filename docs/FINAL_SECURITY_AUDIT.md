# Audit di sicurezza finale — LearnAIng 1.0.0

- **Data:** 2026-11-24
- **Commit analizzato:** `b91bf6d` (Fase 8, versione 1.0.0). Albero di lavoro pulito, a parte quattro report QA non tracciati.
- **Modalità:** sola lettura. Nessun file del progetto modificato tranne questo report. Nessun commit, push, tag, build o installazione.
- **Esito in breve:** nessuna vulnerabilità **critica** o **alta**. Quattro problemi **medi** confermati e una ventina di problemi **bassi**. Il rilascio **non è bloccato** dai criteri di sicurezza, ma i quattro problemi medi andrebbero corretti prima della 1.0.0: sono tutti piccoli.

---

## 1. Subagenti e aree analizzate

12 subagenti Claude Haiku in parallelo, ciascuno su un'area separata e in sola lettura. L'agente principale (Opus) ha letto di persona i file ai confini di fiducia: `index.ts`, `security.ts`, `learn.ts`, `web.ts`, `backup.ts`, `preload/index.ts`, `markdown.ts`, `Lesson.tsx`, `miniapp.ts`, `router.ts` e `index.html`. Ha poi ricontrollato nel codice ogni finding medio e ogni finding contestabile.

| # | Area | File principali |
|---|---|---|
| 1 | IPC e preload | `preload/index.ts`, `handle()` e i 47 canali di `index.ts`, validatori di `security.ts` |
| 2 | Hardening Electron e protocolli | `BrowserWindow`, sessione, permessi, navigazione, `learnaing://`, `learnaing-app://`, CSP, fuse, build in `out/` e `dist/` |
| 3 | Isolamento delle mini-app | `learn.ts`, `shared/miniapp.ts`, `shared/lesson.ts`, `Lesson.tsx` |
| 4 | Database SQLite | `store.ts`, `retrieval.ts`, `stem.ts`, query FTS5, migrazioni |
| 5 | Export e import | `backup.ts`, handler `data:*` |
| 6 | Chiavi API, provider e router | `providers.ts`, `shared/router.ts`, `presets.ts`, `safeStorage`, mascheramento |
| 7 | Ricerca web e SSRF | `web.ts`, `search.ts`, `web-worker.ts`, blocco degli IP |
| 8 | Prompt injection e output LLM | `research.ts`, `verify.ts`, `task.ts`, `ultra.ts`, `study.ts`, `retrieval.ts` |
| 9 | XSS lato renderer | `markdown.ts`, `math.ts`, `ui.tsx`, `App.tsx`, `Evidence.tsx`, `Course.tsx`, `Ultra.tsx`, `blocks.ts` |
| 10 | Documenti, file system, portable | `docs.ts`, `parse-worker.ts`, `worker-run.ts`, cartella dati, launcher portable |
| 11 | Dipendenze, build e release | `package*.json`, `npm audit`, workflow GitHub, `electron-builder.yml`, `signing/`, hook gitleaks, asar ed exe in `dist/` |
| 12 | Logging, errori, privacy, esaurimento risorse | tutto `src/main` e `src/shared` |

Test non distruttivi eseguiti: `npm audit` (completo e `--omit=dev`); lettura dei fuse dall'exe in `dist/win-unpacked`; ispezione dell'asar; prove su regex e classificatori IP con `node -e`; due riproduzioni con server locale per lo stallo gzip (subagente 7 e, in modo indipendente, l'agente principale). Non eseguiti: Vitest, E2E, build, app avviata.

## 2. Superficie di attacco esaminata

- **Renderer** (`learnaing://app`): mostra Markdown scritto dal modello, testo di pagine web e documenti, dati importati. Difese: CSP senza `unsafe-*`, DOMPurify, sandbox, `contextIsolation`, niente Node.
- **IPC:** 47 canali, tutti registrati con `handle()`, con controllo del frame principale e validatori scritti a mano.
- **Mini-app** (`learnaing-app://`): HTML e JS scritti dal modello, trattati come ostili. Difese: iframe `sandbox="allow-scripts"`, CSP `default-src 'none'` sia in header sia in `<meta>`, filtro `webRequest`, proxy WebRTC inesistente, `postMessage` a schema fisso.
- **Rete in uscita dal main:** provider LLM (endpoint confermati, chiave solo su https o loopback, `redirect: 'error'`), motore di ricerca, download delle pagine (guard SSRF a ogni connessione e a ogni redirect).
- **Input da file:** documenti allegati (PDF, DOCX, HTML, TXT, MD) letti in un worker; file di import `.learnaing` (un database SQLite scritto da altri).
- **Dati a riposo:** `learnaing.db` non cifrato per scelta (documentato), chiavi protette con DPAPI.
- **Supply chain e release:** dipendenze npm, GitHub Actions, packaging NSIS e portable, fuse.
- **Non applicabile:** autenticazione e sessioni utente. L'app è locale e mono-utente: non ha account, login né server. Le "sessioni" sono quelle di Chromium (permessi, proxy, filtro delle richieste), analizzate al punto 2.

## 3. Vulnerabilità confermate

### MEDIA-1 — Una pagina con gzip che si blocca appende la ricerca per sempre

- **File:** `src/main/web.ts:84-97` (`readBody`)
- **Descrizione:** il corpo compresso viene letto con `res.pipe(createGunzip())` (lo stesso vale per `br` e `deflate`). `pipe()` non propaga al decompressore l'errore né la chiusura della sorgente. Quando scatta il timeout di 15 s o lo Stop, la richiesta viene distrutta, ma il decompressore non riceve mai `end` né un errore. `for await` resta in attesa per sempre e `fetchPage` non si risolve né fallisce. `Reader.read` (`research.ts:569-590`) non mette in corsa la lettura con il segnale, e il timeout di ricerca di 30 minuti abortisce solo lo stesso segnale.
- **Scenario di attacco:** una pagina tra i risultati di ricerca, oppure un URL incollato dall'utente, risponde `200` con `Content-Encoding: gzip`, invia pochi byte e poi tace. Può succedere anche con una rete instabile, senza nessun attaccante.
- **Impatto:** la ricerca non termina. Il `finally` che libera `running` (`index.ts:705-707`) non viene mai eseguito, quindi la chat risponde "occupata" a ogni messaggio. "Interrompi" non la sblocca: serve riavviare l'app. Lo stesso vale per Conoscenza Ultra (il run resta `running` fino al riavvio). Niente perdita di dati, niente esecuzione di codice.
- **Riproduzione:** server HTTP locale che invia `Content-Encoding: gzip` e i primi 50 byte di un corpo gzip, poi tace; client con lo stesso schema di `readBody` (`agent: false`, `signal: AbortSignal.timeout(1000)`, `res.pipe(createGunzip())`, `for await`).
- **Evidenza:** riproduzione dell'agente principale: `HUNG after 4003 ms (abort fired at 1000ms)`. Il subagente 7, in modo indipendente: `/plain` rifiutato a 1011 ms, `/gzip` ancora appeso dopo 4012 ms. Con `pipeline()` la richiesta viene rifiutata a 1013 ms. `web.test.ts` copre solo corpi completi.
- **Soluzione:** `stream.pipeline(res, createGunzip(), () => {})` (o `pipeline` di `node:stream/promises`) per tutti e tre i decompressori, più un test con un server gzip parziale che resta aperto.

### MEDIA-2 — Un file importato può aggirare il budget di Conoscenza Ultra

- **File:** `src/main/store.ts:796-797` (`isUsed`), `src/main/backup.ts:142-153, 179-190`, `src/shared/ultra.ts:71-84` (`priceOf`), `src/main/ultra.ts:120-127` (`Meter.left`), `src/main/index.ts:426, 438`
- **Descrizione:**
  1. `isUsed` accetta qualsiasi numero finito, quindi anche i negativi. L'import valida solo `limits` dei run, non `used` né `state`. Alla ripresa, `Meter.left()` calcola `limits − used`: con un `used` negativo il margine supera il limite scelto.
  2. Per i modelli importati, `cost_in` e `cost_out` non passano da `isCost` (usato solo per l'IPC). Un modello importato con prezzo 0 fa restituire a `priceOf` `{in: 0, out: 0}`, e il limite di costo non scatta più. Una chat importata fissata su quel modello (`chats.model_id` rimappato) lo usa.
- **Scenario di attacco:** l'utente importa un `.learnaing` ricevuto da terzi. Il file contiene un run Ultra `interrupted` con `used = {"tokens":-1e12,"micros":-1e12,...}` e limiti visibili bassi (es. 0,50 $), oppure un modello OpenAI (endpoint preset, quindi accettato) con prezzo 0 fissato nella chat. L'utente ha già una chiave OpenAI e riprende o avvia il run.
- **Impatto:** spesa API oltre il limite mostrato all'utente, sulla sua chiave. Restano solo i tetti di iterazioni (≤ 10) e di fonti (≤ 100). Contraddice il testo della UI "i limiti non vengono mai superati" (`ultra.estimateNote`).
- **Riproduzione:** creare un export, modificarne con sqlite3 `ultra_runs.used` (valori negativi) o `models.cost_in/cost_out = 0`, importarlo e riprendere il run.
- **Evidenza:** codice citato sopra, letto dall'agente principale. Trovato in modo indipendente dai subagenti 4 e 5. Non eseguito end-to-end: serve una chiave a pagamento.
- **Soluzione:** `isUsed` con valori interi `>= 0`. All'import, validare `used` e `state` con le stesse funzioni della lettura (oppure portare a `cancelled` i run non terminati) e far passare le righe di `models` da `isModelMeta`.

### MEDIA-3 — L'import abilita modelli, con metadati scelti dal file, sui provider con chiave dell'utente

- **File:** `src/main/backup.ts:177-191`, `src/shared/router.ts:46-60`
- **Descrizione:** un provider importato con endpoint preset viene unito al provider locale con lo stesso `kind` e `base_url`, che può avere una chiave. I modelli nuovi entrano con `enabled`, `context`, `cost_in`, `cost_out`, `json`, `checked_at` e `check_error` presi dal file. Il router mette prima i modelli già verificati, poi il cloud, poi **il prezzo più alto**.
- **Scenario di attacco:** il file contiene, per il preset OpenAI, un modello reale e molto costoso con `enabled=1`, `checked_at` valorizzato e un prezzo alto. Dopo l'import, "Automatico" lo sceglie come primo candidato per tutte le chat e lo paga con la chiave dell'utente, che non l'ha mai abilitato.
- **Impatto:** costi API e cambio silenzioso del modello usato. La chiave non va a un host estraneo (solo preset o loopback), quindi non c'è esfiltrazione.
- **Riproduzione:** export con una riga in `models` (provider preset, `enabled=1`, `checked_at` non nullo, prezzo alto). Importarlo in un profilo con lo stesso provider e una chiave, poi aprire Impostazioni → modello di "Automatico".
- **Evidenza:** `backup.ts:186-189` copia `m.enabled` e gli altri campi del file. `router.ts:53-59` ordina come descritto. Trovato dai subagenti 5 e 6.
- **Soluzione:** importare i modelli con `enabled = 0` e `checked_at`/`check_error` a NULL, validare con `isModelMeta`, e far passare i provider da `isProviderInput`.

### MEDIA-4 — Zip bomb DOCX fuori dall'heap del worker (scorciatoia nota, impatto sottostimato)

- **File:** `src/main/docs.ts:203-232` (`zipDeclaredSize`, `parseDocx`), `src/main/index.ts:964-968`
- **Descrizione:** il controllo dei 100 MB si fida delle dimensioni dichiarate nella central directory. JSZip, dentro mammoth, decomprime ogni voce per intero in `Uint8Array`, cioè fuori dall'heap V8. Il tetto `maxOldGenerationSizeMb: 1536` non li conta e il timeout è di 120 s.
- **Scenario di attacco:** l'utente allega un DOCX da ≤ 20 MB che dichiara dimensioni basse e si espande a decine di GB.
- **Impatto:** il processo di Electron (il worker condivide il processo) esaurisce la RAM e va in crash, con un possibile rallentamento di tutto il PC. Il database è transazionale: nessuna perdita di dati attesa.
- **Evidenza:** il commento `shortcut:` in `docs.ts:204-205` e `docs/SECURITY.md` dichiarano solo il timeout. Il codice di JSZip (`compressedObject.js`) controlla la dimensione a fine flusso. Non misurato.
- **Soluzione:** decomprimere le voci con un tetto reale (`zlib.inflateRawSync(..., { maxOutputLength })`) prima di mammoth, oppure processo figlio con memoria limitata. Aggiornare `SECURITY.md`.

### Problemi bassi confermati

| ID | File | Problema | Impatto | Soluzione |
|---|---|---|---|---|
| B-1 | `index.ts:126, 337, 781`; `router.ts:50-53`; `PRIVACY.md` | In una chat con documenti, un errore `server` (5xx) del modello locale lo esclude (`check_error`). Dal messaggio dopo, "Automatico" passa al cloud con estratti e cronologia. PRIVACY.md cita solo "modello non trovato, risposta vuota o non valida". | Documenti privati al cloud dopo un errore transitorio, senza un'azione dell'utente. Privacy, nessun attaccante necessario. | Escludere `server` dalla marcatura, oppure non uscire dal locale con documenti. Allineare PRIVACY.md. |
| B-2 | `store.ts:799-805`, `862-863`; `Ultra.tsx:105-117`; `verify.ts:154-160` | `isState` e `parseEvidence` controllano solo che i campi siano array, non gli elementi. Un `state` importato con `sources: [null]` fa fallire `ultra:get`; `gaps` non stringa arriva a React come figlio. | DoS persistente della chat importata. Probabile pagina bianca, perché non c'è un error boundary (non provato). | Validare gli elementi (stringhe, URL http(s), lunghezze). |
| B-3 | `verify.ts:125-138` | "Verificata" significa solo che ogni passaggio citato compare nella pagina, non che il passaggio sostenga l'affermazione (es. "15%" con una citazione vera che dice "5%"). | Integrità: un'affermazione falsa può comparire come verificata. | Richiedere che numeri e date dell'affermazione compaiano nel passaggio, oppure chiamare l'etichetta "citazione trovata". |
| B-4 | `research.ts:719, 754`; `ultra.ts:466` | In Ricerca profonda e in Ultra, `unsupportedNumbers` confronta il report con i fatti estratti dal modello, non con il testo delle pagine. | Integrità: un numero inventato dall'estrattore supera il controllo. | Passare i passaggi delle pagine. |
| B-5 | `parse-worker.ts:18`; `index.ts:973, 1093, 1106` | Gli errori del file system (EBUSY, EPERM) arrivano grezzi al renderer, con il percorso completo e quindi il nome utente Windows. | Fuga di informazioni locale, minima. | Messaggi tradotti per gli errori che non sono `DocError` o `ImportError`. |
| B-6 | `renderer/src/math.ts:40-41`; `shared/reply.ts:13` | Regex con lazy quantifier quadratiche sull'output del modello (circa 1 s per 120 KB di `\(` non chiusi, misurato sul regex isolato). Il rendering avviene a ogni frame di streaming e a ogni apertura. | Blocco temporaneo dell'interfaccia. | Limitare la lunghezza del lazy o escludere gli opener annidati. |
| B-7 | `markdown.ts:26-30, 63` | DOMPurify lascia passare `<style>` e l'attributo `style`. In produzione li blocca solo la CSP (`style-src 'self'`); in dev la CSP ha `unsafe-inline`. | Difesa in profondità (UI redress se la CSP cambiasse). | `style` in `FORBID_TAGS` e `FORBID_ATTR`. |
| B-8 | `security.ts:158-161`; `index.ts:265-267` | Gli endpoint loopback non preset non chiedono conferma. Un renderer compromesso (serve prima un'XSS) può usare il main come proxy verso servizi locali, con percorsi fissi. | Basso, serve un'XSS che oggi non esiste. | Conferma anche per loopback non preset, oppure documentarlo in SECURITY.md. |
| B-9 | `index.ts:598` | `setProxy` (il freno a WebRTC/TURN delle mini-app) non è atteso e un suo rifiuto viene ignorato. | Teorico: Electron non dovrebbe rifiutare regole statiche valide. | `await` prima di `createWindow()`, con uscita in caso di errore. |
| B-10 | `index.ts:585-586` | Manca `setDevicePermissionHandler` (HID, USB, seriale). | Difesa in profondità: serve script nell'origine dell'interfaccia. | `setDevicePermissionHandler(() => false)`. |
| B-11 | `index.ts:534-537`; `learn.ts:333-344` | Una mini-app può navigare il proprio frame verso la mini-app di un'altra lezione. I report restano legati al frame originale. | Solo visualizzazione, nessuna scrittura tra lezioni. | Consentire al frame solo la propria rotta. |
| B-12 | `docs.ts:250` (`fence`) | `&` non viene escapato: `&lt;/excerpt&gt;` scritto in un documento arriva al modello identico a un delimitatore codificato. Nessun tag reale si può chiudere. | Efficacia della prompt injection leggermente maggiore, a seconda del modello. | Escapare `&` prima di `<`, oppure tag con un nonce per richiesta. |
| B-13 | `index.ts:746`; `learn.ts:71-97` | La cronologia della Chat e gli input delle lezioni vanno al modello senza delimitazione "dati non affidabili". | Un'istruzione iniettata resta nei turni successivi. Nessun side effect, perché non ci sono tool. | Usare `conversation()`/`fence` e l'avviso UNTRUSTED anche lì. |
| B-14 | `providers.ts:221`; `index.ts:781` | Fino a 200 caratteri di una riga SSE malformata (testo del modello) finiscono in `models.check_error`, salvato e incluso negli export. | Privacy, minimo. | Messaggio fisso in `parse()`. |
| B-15 | `backup.ts:137, 134-167`; `index.ts:1093, 1104` | L'import non ha un tetto di dimensione ed export e import sono sincroni nel main. | File enorme: disco pieno nella cartella dati e finestra bloccata. Serve che l'utente scelga il file. | `statSync().size` con un limite. Worker in seguito. |
| B-16 | `shared/ultra.ts:41-42` | Ultra stima 3 caratteri per token. Il testo CJK vale circa 1 carattere per token, quindi l'input è sottostimato fino a 3 volte. | Limite di costo superabile con fonti CJK (l'output resta limitato da `max_tokens`). | Contare i caratteri non latini come un token ciascuno. |
| B-17 | `.github/workflows/release.yml` | `SHA256SUMS.txt` nasce nello stesso job che esegue `npm ci` e i test. Non c'è attestazione di provenienza né un environment con reviewer per `publish`. | Supply chain: una dipendenza compromessa potrebbe alterare gli exe e i loro checksum. | `actions/attest-build-provenance` (SHA pinnato), environment protetto. |
| B-18 | `.githooks/pre-commit` | Nell'indice ha modo `100644`: sui cloni Linux e macOS gitleaks non parte. Su Windows nessun effetto. | Igiene dei segreti. | `git update-index --chmod=+x`. |
| B-19 | `electron-builder.yml` | 230 file `.map` e sorgenti `.ts` di dipendenze (linkedom e simili) finiscono nell'asar. `app-update.yml` viene generato perché manca `publish: null`. Nessun updater attivo. | Informativo. | `'!**/*.map'` e `publish: null`. |
| B-20 | `node_modules` (catena electron-builder) | `npm audit`: 6 moderate (minimatch GHSA-g3hv-75wg-m249), solo build-time. `--omit=dev`: 0. | Nessuno a runtime. | `overrides` di minimatch ≥ 11.0.1. **Non** il downgrade di electron-builder proposto da npm. |
| B-21 | Exe impacchettato | `--remote-debugging-port` non è bloccato dai fuse (lo usa anche `e2e/portable.spec.ts`). | Solo locale e stesso utente: nessuna escalation. | In packaged, uscire se ci sono switch CDP. |
| B-22 | `scripts/verify-signature.ps1:11` | Controlla `Valid` e il timestamp, non il soggetto del certificato. | Una firma valida di un altro editore passerebbe. | Confrontare `SignerCertificate.Subject`. |

## 4. Problemi non confermati (dubbi)

| Problema | Perché resta dubbio | Verifica proposta |
|---|---|---|
| Esfiltrazione da mini-app con `<link rel="dns-prefetch">`/`preconnect` | CSP e `webRequest` non coprono la risoluzione DNS. Con il proxy fisso Chromium probabilmente non risolve in locale, ma non è provato. Il dato esfiltrabile è solo ciò che lo studente digita nella mini-app. | Sonda E2E con un resolver DNS locale. |
| FTS5 su tabelle shadow ostili all'import | Le `chunks_fts_*` sono escluse dal confronto di schema e dal controllo dei tipi. `integrity_check` (con SQLite ≥ 3.44, `xIntegrity`) e il `DELETE` su `imp` le leggono prima di ogni validazione. Un crash è possibile; una corruzione di memoria richiederebbe un bug di SQLite. | Leggere `sqlite_version()` di Electron 45, calcolare lo schema prima di `integrity_check`, fuzzing con shadow corrotte. |
| File temporanei di SQLite in `%TEMP%` | Non c'è `PRAGMA temp_store = MEMORY`: ordinamenti grandi e tabelle temporanee possono finire su disco in chiaro, contro quanto dice PRIVACY.md. | Process Monitor durante un import grande. In alternativa impostare `temp_store`. |
| DLL hijacking del portable | Lo stub estrae in `%TEMP%\nsXXXX`. La CWD dovrebbe restare lì. | Process Monitor (NAME NOT FOUND sul percorso USB). |
| Espansione di entità interne in @xmldom (DOCX) | Nessuna risoluzione di entità esterne (niente XXE). Il DoS da entità interne non è stato misurato. | Fixture con un "billion laughs" nel worker. |
| Proxy da variabili d'ambiente (`NODE_USE_ENV_PROXY`) sul `fetch` dei provider | Non riprodotto su loopback in Node 24. Non provato in Electron 45. | Prova con proxy di debug. |
| Lookalike Unicode di `<` (`‹`, `〈`, `﹤`) nei delimitatori | Dipende solo dall'interpretazione del modello, non da un parser. | Accettare come limite della prompt injection. |

## 5. Falsi positivi esclusi

| Segnalazione | Motivo dell'esclusione |
|---|---|
| "Il loopback è escluso dal proxy in produzione" (`proxyBypassRules: '<-loopback>'`) | La sintassi `<-loopback>` di Chromium **toglie** l'esclusione implicita del loopback: anche il loopback passa dal proxy inesistente. È il comportamento voluto, verificato dall'E2E con TURN su 127.0.0.1. |
| "`window.api` esposto nei frame delle mini-app" | Il preload gira solo nel frame principale (`nodeIntegrationInSubFrames` non è attivo). Il frame ha anche origine opaca, `handle()` rifiuta i frame non principali e `isTrustedSender` rifiuta lo schema `learnaing-app:`. |
| "La ripresa di Ultra scarica gli URL di `state.visited` scelti dal file" | `Reader.take(visited)` (`research.ts:535-551`) segna gli URL come già visti e il risultato viene scartato: niente viene scaricato. Al massimo un file ostile riduce la quota per host (qualità della ricerca, non sicurezza). |
| "`isTrustedSender` accetta ogni pagina del dev server" | Vale solo con `ELECTRON_RENDERER_URL`, letto solo se `!app.isPackaged`. |
| "Cartella dati dirottabile con `PORTABLE_EXECUTABLE_*` in produzione" | È voluto e validato (l'exe deve esistere nella cartella annunciata). Chi controlla l'ambiente del processo ha già il controllo dell'utente. |
| "Nessun rate limit su `messages:send` e `ultra:start`" | Richiede un renderer già compromesso. Il budget di Ultra è applicato nel main. |
| "Il journal dell'export conserva i blob DPAPI" | Il file esportato nasce da `VACUUM` dopo il `DELETE` con `secure_delete` e non contiene chiavi (test in `backup.test.ts`). Il temporaneo sta nella cartella dati, sullo stesso disco delle chiavi. |
| "`learnaing://app/CON` apre un device Windows" | Richiede uno script nell'origine dell'interfaccia (bloccato dalla CSP). L'effetto massimo è una richiesta fallita. |
| "Re-salvare il motore di ricerca cancella la chiave" | Comportamento funzionale, non di sicurezza. Anzi, è conservativo. |

## 6. Componenti non verificabili in questo audit

- Comportamento runtime: E2E, Vitest e l'app non sono stati eseguiti (vincolo di sola lettura). Le protezioni della mini-app sono verificate dal codice e dagli E2E esistenti, non rieseguiti.
- Versione di SQLite inclusa in Electron 45 e comportamento di FTS5 su dati corrotti.
- Traffico interno di Chromium (servizi di rete del browser process): servirebbe un netlog.
- Corrispondenza tra gli SHA delle GitHub Actions e i tag dichiarati, versione di npm in CI e visibilità del repository: servirebbe l'accesso a GitHub.
- Firma del codice: gli exe non sono firmati (noto, ADR 006). Non è una vulnerabilità del codice, ma un limite di distribuzione (SmartScreen, Smart App Control).
- `dist/` contiene portable di versioni 0.x e una cartella `LearnAIng-data` di prova: non analizzati e non tracciati da git.

## 7. Cosa è stato verificato e risulta solido

- **Electron:** `contextIsolation`, `sandbox`, `!nodeIntegration`, `webSecurity`. Navigazione, webview, `window.open` e download bloccati. Permessi negati. Fuse attivi letti dall'exe (RunAsNode, NodeOptions e NodeCliInspect spenti; AsarIntegrity, OnlyLoadAppFromAsar e CookieEncryption accesi; GrantFileProtocolExtraPrivileges spento). Variabili di sviluppo condizionate a `isPackaged`. DevTools bloccati in packaged.
- **Protocolli:** `rendererFile` resiste a traversal, `%2e%2e`, `%5c`, `%00` e UNC. `appRoute` usa una regex stretta. Nessuno schema ha `bypassCSP` o `corsEnabled`.
- **IPC:** un solo punto di registrazione, controllo del frame principale, numero di argomenti esatto, validatori con chiavi esatte, robusti a `__proto__`. Nessuna chiave né percorso restituiti. File solo dai dialoghi del main.
- **Chiavi:** DPAPI senza fallback in chiaro, decifrate per singola richiesta, mai nel renderer, nei log o negli export. Mascheramento prima del troncamento. `redirect: 'error'`. Endpoint immutabili. Chiave solo su https o loopback.
- **SSRF:** controllo dell'indirizzo al momento della connessione (anche contro il DNS rebinding) a ogni hop. Forme numeriche e mapped IPv4/IPv6 normalizzate. Downgrade bloccato. Limiti contati dopo la decompressione. Niente cookie. URL solo da ricerca o utente.
- **SQL:** solo parametri. FTS5 con parole tra virgolette. Migrazioni transazionali. `secure_delete`.
- **Import:** `application_id`, versione, `integrity_check`, schema identico alle migrazioni, chiavi esterne, tipi e intervalli degli interi. Copia privata. Endpoint solo preset o loopback. Impostazioni filtrate.
- **Renderer:** ogni sink HTML passa da DOMPurify, compresa la seconda passata dopo le citazioni. KaTeX con `trust: false`. Parser delle espressioni senza `eval`. CSP senza `unsafe-*` nel build.
- **Mini-app:** sandbox senza `allow-same-origin`, CSP prima del contenuto del modello, `postMessage` con controllo di `source` e `origin` e schema fisso rivalidato nel main.
- **Dipendenze:** `npm audit --omit=dev` pulito. Electron 45.4.1 è l'ultima 45.x. Lockfile con integrity, solo dal registry npm. Actions pinnate per SHA, `permissions` minimi, niente `pull_request_target` né interpolazioni non fidate in `run:`. Nessun segreto tracciato.

## 8. Valutazione complessiva del rischio

**Rischio complessivo: BASSO-MEDIO.**

Le difese principali reggono a ogni prova fatta: confini tra i processi, isolamento delle mini-app, chiavi, SSRF, XSS. Nessun attaccante remoto ottiene esecuzione di codice, accesso al file system, le chiavi API o i dati di altre chat.

I problemi residui hanno due origini:
1. **Disponibilità:** MEDIA-1 si attiva da remoto con una sola pagina web, o per caso con una rete instabile. È il problema più probabile in uso reale. MEDIA-4 richiede un file scelto dall'utente.
2. **File di import ostili** (MEDIA-2, MEDIA-3, B-2): l'import valida bene la *struttura* del database, ma non i *valori* che decidono costi e instradamento. Serve che l'utente importi un file ricevuto da terzi. L'effetto è economico (spesa API), non tecnico.

## 9. Condizioni per il rilascio

- **Vulnerabilità critiche o alte: nessuna.** Dal punto di vista della sicurezza il rilascio della 1.0.0 **non va sospeso**.
- **Consigliato prima della 1.0.0** (correzioni piccole e locali): MEDIA-1 (`pipeline` in `web.ts`), MEDIA-2 e MEDIA-3 (validazione dei valori all'import: `isUsed ≥ 0`, `isModelMeta`, modelli importati disabilitati), B-1 (allineare il comportamento o PRIVACY.md).
- **Accettabile come limite noto, da documentare:** MEDIA-4 (aggiornare `SECURITY.md`), B-3 e B-4 (significato di "Verificata").
- Il resto può andare nelle versioni successive.

Nessuna correzione è stata applicata. Si attende l'approvazione prima di ogni intervento.
