# Progresso

Piano completo: `C:\Users\ilgra\.claude\plans\pasted-content-id-31c7-voglio-progettar-sparkling-mist.md` (sintesi in `docs/ARCHITECTURE.md`).

## Fase corrente
**Nome app: LearnAIng** (rinominata il 2026-11-20 da "AI Research & Learning": appId `app.learnaing.desktop`, export `.learnaing`).

**Rilascio 1.1.1 per il Microsoft Store: pronto, non inviato** (2026-12-01, branch `fase8`, unito in `main`). Pacchetto `dist/learnaing-1.1.1-store.appx` provato in CI (installazione reale), listing, screenshot, logo e **stato dell'invio** in `docs/store/LISTING.md`. Manca solo Partner Center, che fa il proprietario dell'account (vedi "Pubblicazione su GitHub e CI" sotto). Tag `v1.1.1` pushato (release GitHub da `release.yml`).

**Fase 8 — Dati e rilascio: completata** (2026-11-24, versione **1.0.0**, branch `fase8`, ADR 020). Export `.learnaing` con `VACUUM INTO` senza chiavi API; import con validazione di schema e versione e merge in transazione; modello per fase in Impostazioni (override per chat e per fase); radice della chiavetta USB per il portable; README utente IT/EN; `/security-review` e `/ponytail-audit` eseguiti e corretti. Verifica: vedi la sezione "Fase 8" sotto. Tag `v1.0.0` (locale, **non pushato**: il push del tag pubblica la release, solo dopo la conferma dell'utente).

**Fase 7.5 — Massive Testing & Multi-Agent QA: completata** (2026-11-23, branch `fase7.5`, versione invariata 0.9.0, nessun tag). 121 agenti Haiku (15 tester per area + 106 verificatori) con provider mock: 99 segnalazioni confermate (93 problemi distinti); corretti tutti i critici (1) e gli alti (6), più 20 medi e 6 bassi, ognuno con test di regressione. Restano aperti 15 medi e 51 bassi. Report completo: `docs/QA_REPORT.md`.

**Fase 7 — Lezioni interattive: completata** (2026-11-23, versione 0.9.0, branch `fase7`, ADR 019). Lezioni da piano JSON validato con spiegazioni, grafici, quiz con feedback sull'errore e fino a tre mini-app generate (simulazioni, diagrammi, esercitazioni) isolate in iframe sandbox; stato e risultati salvati e ripristinati; livello adattivo e ripasso degli errori nella lezione successiva. SEC-03 chiuso (UI da `learnaing://`). Verifica completa verde (vedi la sezione sotto). Verificato con i mock; prova con modelli reali ancora da fare. Tag `fase7` (locale, non pushato).

**Fase 6 — Conoscenza Ultra: completata** (2026-11-22, versione 0.8.0, branch `fase6`, ADR 018). Ricerca iterativa (lacune → query → lettura → report → verifica) con limiti di iterazioni, fonti, token, costo e tempo, stima e conferma prima dell'avvio, budget controllati anche durante le chiamate, annullamento, stato nel DB a ogni iterazione e ripresa dopo un crash, pannello di avanzamento. Verifica completa verde (vedi la sezione sotto). Verificato con i mock; prova con modelli reali ancora da fare. Tag `fase6` (locale, non pushato).

**Fase 5 — Verification Engine: completata** (2026-11-22, versione 0.7.0, branch `fase5`, ADR 017). Dopo ogni Ricerca e Ricerca profonda: affermazioni estratte e classificate (fatto, ipotesi, incerto), citazioni accettate solo se il passaggio è una sottostringa normalizzata della pagina scaricata, contraddizioni tra fonti, pannello di verifica con citazioni cliccabili che portano al passaggio. Verifica completa verde (vedi la sezione sotto). Verificato con i mock; prova con modelli reali ancora da fare. Tag `fase5` (locale, non pushato).

**Fase 4.5 — Core Experience: completata** (2026-11-22, versione 0.6.0, branch `fase4.5`, ADR 016). Modalità Automatica con motore dei compiti, risposte strutturate per tipo di richiesta, grafici SVG ed esercizi interattivi salvati, azioni di studio contestuali. Verifica completa verde (vedi la sezione sotto). Verificato con i mock; prova con modelli reali ancora da fare. Tag `fase4.5` (locale, non pushato).

**Studio e Ricerca (blocchi 2–4): completato** (2026-11-21, versione 0.5.0, branch `studio-ricerca`). Qualità e resa (ADR 013), Ricerca profonda multi-agente (ADR 014), percorsi di studio (ADR 015). Verifica completa verde: `npm run lint`; `npm test` 305 passati; `npm run test:e2e` 18 passati, 3 saltati; `npm run dist:local` verde. Verificato con i mock; prove dal vivo con modelli reali ancora da fare (vedi Prossimi passi). Tag `v0.5.0` (locale, non pushato).

**Fase 4 — Research Engine: completata** (2026-11-21, versione 0.4.0, branch `fase4`). Verifica di fine fase verde (vedi "Verifica di chiusura Fase 4"). Chiusa con limiti noti (`docs/fase4-problemi-aperti.md`). Tag `v0.4.0-fase4` (locale, non pushato). Prossimo: piano "Studio e Ricerca" (qualità e resa → Ricerca profonda multi-agente → sistema di apprendimento).

**Fase 3 — Documenti: completata** (2026-11-21, versione 0.3.0, branch `fase3` creato da `verify/store-msix`). Verifica di fine fase verde (vedi "Verifica di chiusura Fase 3"). Tag `v0.3.0-fase3` (locale, non pushato). Prossima: **Fase 4 — Research Engine (Normale, Profonda)**.

**Fase 2 — Provider reali e API key: completata** (2026-11-21, versione 0.2.0, branch `verify/store-msix`). Verificata con un modello locale (Ollama) e con modelli cloud raggiunti dal gateway locale FREELLMAPI con la chiave dell'utente (non ancora con un endpoint `https` diretto). Verifica di fine fase del 2026-11-21 verde (vedi "Verifica di chiusura Fase 2"). Chiusa con il limite noto (decisione dell'utente del 2026-11-21): endpoint `https` diretto e adapter `anthropic` non provati dal vivo, vedi "Problemi aperti". Tag `v0.2.0-fase2`. Prossima: **Fase 3 — Documenti**.

**Fase 1 — Storage, chat UI, i18n: completata** (tag `v0.1.0-fase1`, 2026-11-20).

**Distribuzione firmata: Microsoft Store** (deciso il 2026-11-20 dopo il rifiuto di SignPath; ADR 006). Exe setup/portable su GitHub non firmati. Passi in "Firma del codice" → Microsoft Store. Identità Partner Center in `signing/store.yml`; installazione MSIX verificata in CI (vedi "Verifica pacchetto Microsoft Store"). **Prima dell'invio: versione ≥ 1.0.0** (vedi "Problemi aperti").

**Bypass temporaneo firma (deciso il 2026-11-20, finché non arriva la firma):** in locale la verifica di fine fase usa `npm run dist:local` (solo exe portable) al posto di `npm run dist`, perché Smart App Control blocca il passo NSIS (electron-builder esegue l'installer non firmato per generare l'uninstaller → `spawn UNKNOWN`). Setup NSIS + portable restano costruiti in CI (`release.yml`, runner senza SAC). Quando arriva la firma: tornare a `npm run dist` in locale e togliere la nota da `CLAUDE.md`.

## Pubblicazione su GitHub e CI (2026-12-01, branch `fase8`)
Su conferma dell'utente: `fase8` pushato e unito in `main` (avanti veloce: l'informativa privacy pubblica ora è quella aggiornata), stesso commit su `verify/store-msix` per il test MSIX, tag `v1.1.0` pushato. Prima del push: gitleaks sui 51 commit non pushati, nessun segreto.

**Prima CI dopo la 0.1.0: tutto rosso**, tre cause distinte, corrette:
- Unit test: `backup.test.ts` (import rifiutati) e `docs.test.ts` (PDF) oltre i 5 s sul runner Windows (in locale 1-1,5 s; i test falliti cambiavano da un run all'altro). `npm test` con `--testTimeout=30000`.
- Test MSIX (`e2e/store.spec.ts`): senza un modello Invio non manda niente (QA #92, già gestito in `portable.spec.ts` ma non qui) → provider finto.
- `npm audit --audit-level=high`: `cross-spawn` 7.0.6 critico (GHSA-ghv9-86vm-4v8m, nuovo), solo strumenti di build ed ESLint → 7.1.2 con `npm audit fix` (senza `--force`). Restano 6 moderati di `minimatch` via electron-builder (B-20, solo build).

La release `v1.1.0` è fallita senza pubblicare niente; su scelta dell'utente nuova versione **1.1.1** (stessa app, solo correzioni di build) invece di spostare il tag.

**Verifica**: CI verde su `main` (lint, 608 unit test, E2E, audit); `Store package` verde: l'appx si installa, parte con l'identità dello Store, conserva i dati al riavvio e si disinstalla. In locale: `npm run lint` e `npm test` verdi, `npm run dist:store` → manifest `ginafi.LearnAIng` 1.1.1.0, `MinVersion` 10.0.17763.0, solo `runFullTrust`, nessun percorso locale in `out/main`.

**Prossimi passi (proprietario dell'account)**: Partner Center, passi 2-9 di "Passi per l'invio" in `docs/store/LISTING.md`.

## Preparazione dell'invio allo Store (2026-11-30 sera, branch `fase8`)
Sessione autonoma con l'obiettivo di pubblicare. **Invio non fatto**: in questa sessione non c'era nessuno strumento per usare un browser (né Claude in Chrome né computer use) e nessuna credenziale dell'API di invio di Partner Center (`msstore` non configurato). Nessuna azione verso l'esterno: niente push, niente tag remoti.

**Trovati e corretti** (ognuno con un test rosso senza la correzione, verificato per mutazione):
- Pacchetto: `out/main/index.js` conteneva `C:/Users/<utente>/Desktop/Progetto/...` (commenti di modulo di Rolldown sugli id `?nodeWorker&importer=` di electron-vite). Plugin `strip-local-paths` in `electron.vite.config.ts`; E2E `app.spec.ts` controlla `out/main` e `out/preload`.
- Verifica (ADR 017): con `qwen2.5:7b` il pannello mostrava affermazioni inventate in inglese ("The study was funded by the National Institutes of Health") sotto un report in italiano, e una contraddizione senza passaggi. `toEvidence` riceve il report: scarta le affermazioni con meno di metà delle parole nel report e le contraddizioni senza passaggi trovati (unit test in `verify.test.ts`; fixture di `research.test.ts` e `ultra.test.ts` allineate).

**Aggiunto**: logo dello Store (`docs/store/art/`: icona 300×300, poster 2:3, box art 1:1, dalle stesse regole di `render-icons.mjs`, testo fuori dal terzo inferiore come chiede Microsoft); screenshot `08-ricerca` e `09-ricerca-profonda` con un modello locale reale e il web reale (test `Store screenshots: research`, variabile `OLLAMA_LIVE`); stato dell'invio e bloccanti in `docs/store/LISTING.md`.

**Verifica**: `npm run lint` verde; `npm test` **608 passati**; `npm run test:e2e` **61 passati, 8 saltati** (locali/exe), 0 falliti; `npm run dist:store` verde. Pacchetto: `makeappx unpack` riuscito (blockmap e file integri), manifest `ginafi.LearnAIng` 1.1.0.0 x64, `MinVersion` 10.0.17763.0, solo `runFullTrust`; nessun segreto, percorso o email personale nei file (asar estratto e binari); fuse attivi (`RunAsNode` off, integrità dell'asar on). SHA256 e dimensione in `docs/store/LISTING.md`.

**Non verificato qui**: installazione e avvio dell'appx (serve un certificato di test fidato a livello di macchina o la modalità sviluppatore: account senza diritti di amministratore, Smart App Control attivo). Lo fa il workflow `msix.yml` al push di `verify/store-msix` (non fatto: azione verso l'esterno). L'ultima prova in CI (run 44784470559, 2026-11-20, verde) era sulla 0.1.0: senza SearXNG, Gemini e le fasi successive.

**Prossimi passi (proprietario dell'account)**: vedi "Stato dell'invio" e "Passi per l'invio" in `docs/store/LISTING.md`.

## Rilascio 1.1.0 e audit di rilascio (2026-11-30, branch `fase8`)
Sessione autonoma: completare, verificare e preparare l'invio allo Store. Sei agenti Haiku in sola lettura (Electron/IPC, provider, SearXNG/MSIX, UI/accessibilità, ricerca/lezioni, requisiti Store su learn.microsoft.com); ogni rilievo riverificato sul codice prima di correggerlo.

**Committato prima**: il lavoro già presente e verificato (Gemini, audit del 29/11), commit separato.

**Corretti** (con test dove la logica non è banale):
- Store, policy 11.16 (AI generativa): mancava un modo per segnalare i contenuti → "Segnala contenuto" sotto ogni risposta (issue GitHub con versione e modello, mai il testo; E2E in `chat.spec.ts`).
- Provider: `content_filter` (OpenAI) e `refusal` (Anthropic) erano accettati come risposte complete → errore `request` (unit test); `null` in elenchi/parti Gemini; "Cerca server locali" con un elenco vuoto cancellava tutti i modelli del provider.
- Ricerca: una pagina che non si scarica consumava il posto del suo sito (Ricerca normale = 1 per sito → nessuna fonte) (unit test); la Ricerca profonda ora dichiara ciò che le fonti non coprono.
- Lezioni: in Automatica un piano non valido dava solo un errore → spiegazione normale con avviso (E2E); contatori delle mini-app da un import non validi → niente `RangeError` (unit test).
- UI: finestra vuota se le impostazioni non si caricano; messaggi della chat precedente sotto il titolo di un'altra dopo un errore; avviso "modello piccolo" nascosto sotto 760 px; focus perso chiudendo l'errore; benvenuto sovrapposto alla conferma di Conoscenza Ultra (trovato negli screenshot, E2E in `ultra.spec.ts`); tooltip su titoli e modelli troncati; URL lunghi in Ultra; colori fuori tema; "Prosegui l'analisi" → "Passo successivo", "Models per phase".
- SearXNG integrato mancante in un'app installata: messaggio che indica la causa invece di "nessun motore configurato".
- Conoscenza Ultra: report tagliato dal proprio tetto di output (provider che scrive oltre `max_tokens`) ora `truncated`; un'analisi delle lacune non valida dopo la prima iterazione chiude con il nuovo motivo `plan` ("il modello non è riuscito a indicare cosa manca ancora") invece di `complete` (unit test, rossi senza correzione).
- Provider: un server che ignora `stream: true` e risponde con un JSON unico → `badResponse` (prima `network`, "connessione caduta") (unit test).
- Menu del modello della chat riportato al valore salvato se il salvataggio fallisce.
- MSIX: `MinVersion` 10.0.17763.0 (Windows 10 1809, minimo dello Store per MSIX) e `MaxVersionTested` 10.0.26100.0 al posto del default 10.0.14316 di electron-builder.

**Prova dal vivo** (`e2e/ollama-live.local.spec.ts`, Ollama `qwen2.5:0.5b` + SearXNG integrato, web reale): "Cerca server locali" trova Ollama, il modello si attiva e passa la verifica, la Chat risponde in streaming, la Ricerca trova 4 fonti reali (Wikipedia it/en, Britannica…). Il testo delle risposte del modello da 0,5B è sbagliato e ripete la risposta precedente: limite del modello (l'app avvisa che è piccolo), non verificato con un modello grande.

**Verifica finale** (codice di `v1.1.0`): `npm run lint` verde, `npm test` 607/607, `npm run test:e2e` 60 passati, 7 saltati (prove locali `*.local.spec.ts` e test dell'exe), 0 falliti; `dist:store` e `dist:local` verdi. Manifest dell'appx: `Version="1.1.0.0"`, `MinVersion="10.0.17763.0"`, `MaxVersionTested="10.0.26100.0"`, solo `runFullTrust`, `app/resources/searxng/python/python.exe` presente.
- `dist/learnaing-1.1.0-store.appx` (205 855 572 byte, non firmato: lo firma lo Store) SHA256 `1b6bec8c4ba22a0d7b290cd829146a2dc5af15950fd666d6ecab37ec4e7d6608`
- `dist/learnaing-1.1.0-portable.exe` (199 014 251 byte, non firmato) SHA256 `864b0c0d8911eaff595fb1a073c53868e9fd5e3110310cdb1d2e196dcfe45fc6`
- Non costruiti in locale: setup NSIS (Smart App Control; lo fa `release.yml` in CI). Non provati: installazione dell'appx (serve un certificato di test e i diritti di amministratore), avvio del portable costruito.

**Rilievi respinti dopo verifica**: salvataggio delle mini-app "con debounce" (è un throttle con salvataggio all'uscita, `Lesson.tsx`).

**Non corretti (aperti)**: verifica: una citazione di 12 caratteri basta (soglia, vedi B-3); pagine indicate dall'utente soggette al limite per sito; debounce del salvataggio delle mini-app; `.pyd` non firmati del bundle (SAC li ha accettati su questo PC); il test MSIX in CI non esercita SearXNG.

## Audit di sicurezza autonomo (2026-11-29, branch `fase8`, committato il 2026-11-30 in `5857d68`)
Ripresi i rilievi ancora aperti di `docs/FINAL_SECURITY_AUDIT.md` (MEDIA-1/2/3 e B-1 erano già corretti) e rivisto il codice scritto dopo quell'audit (SearXNG integrato, adapter Gemini, migrazione 15): nessun problema nuovo nel codice di confine. Le modifiche di questa sessione sono separate da quelle Gemini già presenti nell'albero (diff iniziale salvato fuori dal repo).

**Corretti** (ognuno con un test che fallisce senza la correzione, verificato per mutazione dove indicato):
- MEDIA-4 zip bomb DOCX: `zipUnzippedSize` (`docs.ts`) decomprime davvero ogni voce con un tetto (`inflateRawSync` + `maxOutputLength`) prima di mammoth.
- B-2: `isEvidence` (`verify.ts`) e `isState` (`store.ts`) controllano ogni elemento; un import ostile non manda più in crash il renderer.
- B-16: `tokensIn` (`shared/ultra.ts`): CJK un token per carattere. Mutazione: senza, il contatore vedeva 15 332 token contro 35 132 fatturati.
- B-11: `will-frame-navigate` (`index.ts`): una mini-app non trasforma il proprio frame in un'altra (E2E `lessons.spec.ts`, pulsante "Cambia" della sonda; mutazione verificata).
- B-7 (`style` vietato da DOMPurify, E2E `chat.spec.ts`), B-9 (finestra dopo `setProxy`), B-10 (`setDevicePermissionHandler`), `temp_store = MEMORY` (`store.ts`, `backup.ts`).

**Verifica**: `npm run lint` verde; `npm test` 601 passati (erano 596); `npm run test:e2e` 58 passati, 5 saltati, 0 falliti.

**Restano aperti** (bassi, non toccati): B-3/B-4 (significato di "Verificata"), B-6 (regex quadratiche sul Markdown), B-8, B-12/B-13 (delimitazione dei prompt), B-14, B-15 (tetto di dimensione all'import), B-17 (attestazione in CI), B-18 (modo del hook: cambierebbe l'indice git), B-19, B-20 (minimatch, solo build), B-21, B-22. SearXNG riceve tutto l'ambiente del processo (`...process.env`): stesso utente, nessun guadagno reale nel restringerlo, solo annotato.

## Provider Google Gemini (2026-11-26, ADR 022, branch `fase8`, committato il 2026-11-30 in `5857d68`)
Gemini integrato come terzo protocollo nativo (`gemini` in `src/main/providers.ts`), non tramite l'endpoint compatibile OpenAI. Riferimento: documentazione ufficiale letta il 2026-11-26 (generateContent/streamGenerateContent, models.list, errori, thinking, prezzi).

**Fatto**:
- Adapter: `streamGenerateContent?alt=sse`, chiave solo nell'header `x-goog-api-key`, `systemInstruction`, ruolo `model`, `maxOutputTokens`, JSON con `responseMimeType`; parti `thought` nascoste; `MAX_TOKENS`/`CONTINUATION` = troncata, altri motivi di fine e `promptFeedback.blockReason` = errore `request`; stream senza motivo di fine = `network`; 400 "API key not valid" = `auth`; 429/5xx riprovati 2 volte (1 s, 2 s), interrompibili.
- Modelli: `models.list` paginato (max 10 pagine), solo `generateContent`, contesto = `inputTokenLimit`; prezzi sconosciuti (l'API non li dà, non scritti nel codice).
- Token: `usageMetadata` (output + ragionamento) → `onOutputTokens` → Conoscenza Ultra lo usa al posto della stima dell'output (entro `maxTokens`, nessun doppio conteggio).
- Migrazione 15: `providers` ricostruita per il nuovo `CHECK`; `migrate()` spegne le chiavi esterne durante le migrazioni e controlla `foreign_key_check` prima di ogni commit.
- UI: preset "Google Gemini" (endpoint ufficiale) nel modulo esistente; chiave, verifica dei modelli, stato ed errori come gli altri provider.
- Test: 16 unit nuovi (adapter, migrazione, FK, Ultra); E2E: ponte Gemini nel mock + progetto Playwright `gemini` che ripete chat, documenti, Automatica, Ricerca, Ricerca profonda, Ultra (crash e ripresa), percorsi, lezioni, provider e chiavi sul protocollo Gemini, più `e2e/gemini.spec.ts` (header della chiave, filtro dei modelli, stop, chiave errata).

**Verifica**: `npm run lint` verde; `npm test` **594 passati** (erano 578); `npm run test:e2e` **58 passati, 4 saltati** (locali/exe), 0 falliti (34 OpenAI-compatibili + 24 Gemini). Non provato con una chiave Gemini reale.

**Verifica finale prima del commit (2026-11-26, sera)**:
- Migrazione 15 su **copie** dei due database reali (`%APPDATA%\LearnAIng`: v14, 2 provider, 1 chiave, 319 modelli, 117 attivi, una chat con modello fissato; `dist\LearnAIng-data`: v6, vuoto): contenuto identico tabella per tabella (BLOB delle chiavi compresi), `integrity_check` ok, nessuna violazione di chiave esterna, schema uguale a un database nuovo, `gemini` accettato e altri tipi rifiutati, export → import riuscito. Errore a metà della migrazione: tutto annullato (v14, schema e righe invariati), l'avvio successivo la completa. Processo ucciso a metà ricostruzione (journal attivo su disco): al riavvio v14 intatta, poi migrata a v15 senza perdite. App vera (sorgente e `app.asar` del bundle) avviata su una copia: v15, chiave di FREELLMAPI ancora decifrabile con `safeStorage`. Originali mai aperti (hash SHA-256 invariati), copie cancellate. Due test di regressione permanenti con dati sintetici in `store.test.ts` (errore a metà, processo ucciso).
- `npm run dist:local` → `learnaing-1.0.0-portable.exe` (199,0 MB); `app.asar` contiene adapter Gemini, preset e migrazione 15. L'exe stesso non si avvia qui (Smart App Control blocca gli exe non firmati); `portable.spec` richiede che `%APPDATA%\LearnAIng` non esista (precondizione della CI).
- Regressione: `npm run lint` verde; `npm test` **596 passati**; `npm run test:e2e` **58 passati, 5 saltati, 0 falliti**.
- **Gemini reale non verificato**: nessuna chiave disponibile in questa sessione. Prova pronta: `e2e/gemini-live.local.spec.ts` (elenco modelli, verifica, chat in streaming, Ricerca profonda sul web reale con il SearXNG integrato, Ultra di un'iterazione, token fatturati dall'adapter contro la stima). Da lanciare in un proprio terminale: `npm run searxng; npm run build; $env:GEMINI_API_KEY='…'; npx playwright test gemini-live` (la chiave non viene stampata; la cartella dati di prova viene cancellata).

## Completamento e QA finale (2026-11-26, branch `fase8`, committato il 2026-11-30 in `5857d68`)
Verifica dello stato reale rispetto ai documenti, correzioni con test di regressione, QA indipendente (8 agenti Haiku in sola lettura, ogni rilievo riverificato sul codice prima di correggerlo). Decisione dell'utente del 2026-11-26: resta l'ADR 021 (SearXNG integrato con Python embeddable), niente Docker. Report: `docs/QA_FINALE_2026-11-26.md`.

**Verificato senza difetti**: nessun doppio conteggio di token o costi (ripresa, ritentativi, streaming, riserve rilasciate); numerazione delle iterazioni alla ripresa; chiavi i18n complete in it/en; flag di attesa azzerati in ogni esito.

**Corretti** (ognuno con un test che falliva prima):
- Ricerca: "Interrompi" non aspetta più l'avvio di SearXNG (fino a 60 s); dopo un avvio fallito le ricerche falliscono subito per 30 s invece di riaspettare 60 s ciascuna; corpo della risposta interrotto → errore `network` (riavvio, ripiego) invece di un `TypeError` grezzo.
- Modello nelle ricerche: timeout per inattività invece che sulla durata totale (`idleTimeout`): un report lungo da un modello locale lento non viene più perso dopo 300 s.
- Pagine con redirect non lette due volte (fonte duplicata, anche alla ripresa di Ultra).
- Ultra: tempo di ricerca/lettura salvato anche con Interrompi; run nuova sostituisce l'interrotta della stessa chat; spesa illeggibile = budget esaurito (#80); limiti illeggibili → `failed` (#86); stato `running` scritto dentro il `try`.
- Lezioni: quiz senza feedback sulle opzioni sbagliate scartato dal piano (#70), lezioni salvate invariate.
- UI: indicatore di attesa durante il ragionamento `<think>`; nessun salto al percorso appena creato se l'utente è andato altrove; nota di Automatica corretta quando il motore non è disponibile.
- Privacy: motori SearXNG che salvavano la query in chiaro nella cache su disco tolti da `settings.yml`.
- Documenti: ADR 014 (filtro dopo QA-010), ADR 021, CHANGELOG, PRIVACY, SECURITY, ARCHITECTURE, `fase4-problemi-aperti.md`, `QA_REPORT.md`.

**Verifica**: `npm run lint` verde; `npm test` **578 passati** (erano 573); `npm run test:e2e` completo ripetuto due volte (`--repeat-each=2`): **68 passati, 8 saltati, 0 falliti**; `SEARXNG_LIVE=1 npx playwright test searxng` verde (11 fonti reali, riavvio dopo crash, nessun processo residuo); `npm run dist:local` → `learnaing-1.0.0-portable.exe` (199,0 MB) con il nuovo `settings.yml`.

**Non fatto (deciso o da decidere)**: vedi "Problemi aperti" e il report.

## SearXNG integrato (2026-11-24, ADR 021, branch `fase8`, committato il 2026-11-30 in `5857d68`)
Richiesta dell'utente: ricerca web funzionante su un Windows pulito, senza Docker, WSL, Python, Brave né passaggi manuali. Prima di questa modifica, l'indirizzo precompilato `127.0.0.1:8888` dava `ECONNREFUSED` su ogni PC senza un SearXNG avviato a mano.

**Cosa è stato fatto**
- Bundle `vendor/searxng`, costruito da `scripts/searxng/fetch.mjs` (`npm run searxng`, incluso negli script `dist*` e nei workflow `release`/`portable`). Contiene Python 3.14.10 embeddable, SearXNG `a7163d0` e 36 wheel bloccate con hash. Viene copiato in `resources/searxng`.
- Il gestore del processo è `src/main/searxng.ts`: porta libera su 127.0.0.1, avvio anticipato, riavvio dopo un crash o un blocco, arresto all'uscita. Il lanciatore esce da solo se l'app muore.
- `webSearch()` in `index.ts` è comune a Ricerca, Ricerca profonda e Ultra.
- Il motore integrato è il predefinito in Impostazioni.
- La migrazione 14 non cambia nulla: il vecchio indirizzo precompilato `127.0.0.1:8888` resta (può essere il SearXNG dell'utente) e, se non risponde, l'app lo spiega (`isOldSearxngDefault`).
- Nuovo codice d'errore `search.local`.

**Verifica**
- `npm run lint`: verde.
- `npm test`: **571 passati**. Include `searxng.test.ts`: allora 10 test su un server finto e 3 sul bundle reale (JSON attivo, CSV rifiutato; uscita alla chiusura di stdin).
- `npm run test:e2e`: **31 passati, 4 saltati** (QA del 2026-11-24 sera). Il fallimento precedente di `startup.spec.ts` era un bug vero, non solo ambientale: se la cartella dati portable non si crea, `setPath` viene saltato e il blocco d'istanza singola si prende sulla cartella predefinita (`%APPDATA%\LearnAIng`); con un'altra istanza aperta lì (allora un `electron .` di sviluppo) l'app usciva in silenzio senza mostrare l'errore. Riprodotto anche con `--repeat-each=3` (1 passato, 2 falliti). Corretto in `index.ts`: con la cartella fallita il blocco non si prende (l'app mostra l'errore ed esce senza aprire il DB). Dopo: 5/5 in parallelo.
- Prova dal vivo `SEARXNG_LIVE=1 npx playwright test searxng`: **verde**.
  - Ricerca, Ricerca profonda e Conoscenza Ultra con web reale e modello mock: 11 fonti reali.
  - Dopo `taskkill` del Python, la ricerca successiva lo riavvia.
  - Alla chiusura dell'app non resta nessun processo.
- `npm run dist:local`: portable da **192,2 MB** (prima 150,4).
- L'app impacchettata, avviata in modalità portable su questa macchina (Smart App Control attivo):
  - avvia `resources\searxng\python\python.exe` in ascolto solo su `127.0.0.1`;
  - `/healthz` risponde OK;
  - nessun processo resta dopo la chiusura.

**Limiti e note legali**: vedi ADR 021.
- Non provati: NSIS e MSIX con il bundle (si costruiscono in CI), proxy di sistema, ARM64.
- Il server è quello di sviluppo di Werkzeug, solo su loopback.
- AGPL rispettata con il sorgente incluso; termini di servizio dei motori dichiarati in PRIVACY.md.

## Modalità di studio, velocità e pulizia test (2026-11-21, sera, ADR 012)
Fase 4 ancora aperta (problemi residui in `docs/fase4-problemi-aperti.md`). Nessuna migrazione, nessuna nuova dipendenza, nessun nuovo canale IPC.
- **Tre modalità realmente diverse** nello stesso `messages:send` e nella stessa pipeline (`research.ts`): **Chat** (1 chiamata in streaming, nessun web, prompt "tutor" in `index.ts`); **Ricerca** (`normal`: domanda autonoma cercata così com'è, query in parallelo, ≤ 4 pagine, `passages()` sceglie le righe per radici condivise con la domanda al posto dell'estrazione via modello, risposta Markdown in streaming: 1 chiamata, 2 nei seguiti); **Ricerca profonda** (`deep`: pianificazione, estrazione, due giri, report JSON per lo studio con "## Ripasso" e analisi stabilito/incerto/inferito). Nomi in UI: Chat, Ricerca, Ricerca profonda.
- **Studio**: azioni sotto l'ultima risposta (Approfondisci, Esempi ed esercizi, Riassunto per il ripasso) inviate in modalità Chat con tutto il contesto; la bozza nel composer non viene toccata.
- **Router**: `extract` (e `plan`) usano il modello migliore; tolti la preferenza "cheap" e il vincolo JSON, rimasti senza uso. Test del router aggiornato.
- **Menu**: `Menu.setApplicationMenu(null)` ora tranne che nel dev server, così anche gli E2E vedono l'interfaccia distribuita (nuovo E2E: nessun menu, barra non visibile).
- **Test**: E2E `data-message`/`data-cite`/`data-source` rimossi dal Markdown (prova per mutazione: senza la regola fallisce); E2E tutor + azioni di studio; E2E ricerca riscritto (Ricerca: 1 sola richiesta al modello, testo visibile prima della fine; Ricerca profonda: piani per giro, estrazione, analisi ripiegata). Unit: pipeline veloce, `passages()`, deep. `e2e/theme-shots.local.spec.ts` eliminato; `real-research.local.spec.ts` tenuto come prova manuale (ora registra modello, tempo al primo testo, non si blocca sugli errori; accetta `REAL_MODE=chat`).
- **Verifica:** `npm run lint` verde; `npm test` **277 passati**; `npm run test:e2e` **13 passati, 3 saltati** (portable, Store, prova reale); `npm run dist:local` → `learnaing-0.3.2-portable.exe` (150,2 MB), `app.asar` con menu rimosso, prompt tutor e risposta veloce.
- **Prova dal vivo** (copia dei dati reali, gateway FREELLMAPI + SearXNG locale, domanda sull'effetto fotoelettrico): Chat con `gpt-oss-120b` 4,0 s, risposta strutturata (idea di base, passi, stabilito/incerto, esempio, esercizio); Ricerca con `gpt-oss-120b` primo testo 2,5 s, totale 3,8 s, 4 fonti, 11 citazioni corrette, in italiano; Ricerca profonda 101 s, 8 fonti, due giri, ma solo con il ripiego su `qwen2.5:0.5b` perché il gateway ha esaurito i limiti (503). Prima prova invalida: copia senza `Local State` → chiave illeggibile → ripiego silenzioso sul modello da 0,5B (ora documentato in `CLAUDE.md` e tra i problemi aperti).
- **Limiti:** Ricerca veloce senza giudizio di pertinenza (pagine fuori tema restano tra le fonti); `passages()` senza sinonimi e senza parole di 3 lettere; formule LaTeX mostrate come testo; nessuna verifica automatica delle affermazioni; Ricerca profonda con modello grande non provata dal vivo; exe non avviabile qui (Smart App Control).

## Correzioni dell'audit di sicurezza e privacy (2026-11-21)
Metodo: audit di sicurezza e privacy sul commit `38952cb` (wip Fase 4), 25 finding (SEC-01..13, PRIV-01..12). Sette agenti Haiku, ognuno in un proprio worktree con file assegnati in esclusiva; il coordinatore ha unito e verificato. Decisioni dell'utente: PRIV-05 "locale prima"; SEC-03 rinviato alla Fase 7; PRIV-10 solo dichiarato in PRIVACY.md (nessuna opzione di cancellazione nell'app).

Correzioni nel codice:
- SEC-01: Readability in un worker thread con timeout 15 s e heap 1,5 GB (`web-worker.ts`).
- SEC-02: menu predefinito rimosso e DevTools/ricarica bloccati nell'app impacchettata.
- SEC-05: conferma dei link con URL normalizzato; si apre esattamente quello mostrato.
- SEC-06: `::ffff:0:0:0/96` non più pubblico in `isPublicAddress`.
- SEC-07: redirect https→http rifiutato (`downgrade`).
- SEC-08: conferma nativa per endpoint non locali e non preset; link-local rifiutati.
- SEC-09: `fence()` neutralizza ogni `<` e `＜`.
- SEC-10: regex degli URL utente con lunghezza massima e senza backtracking quadratico.
- SEC-11: `release.yml` diviso in `build` e `publish`; `persist-credentials: false` su tutti i checkout.
- SEC-12: DOMPurify vieta form, input, id, name e class nel Markdown.
- SEC-13: istanza singola per cartella dati; `.claude/settings.local.json` in `.gitignore`.
- PRIV-01/02/03: `secure_delete` su ogni connessione, ottimizzazione FTS dopo le cancellazioni, VACUUM una tantum (migrazione 7).
- PRIV-05: "Automatico" nelle chat con documenti usa solo modelli locali se ne esiste uno utilizzabile.
- PRIV-09: `PORTABLE_EXECUTABLE_DIR` accettata solo con `PORTABLE_EXECUTABLE_FILE` coerente ed esistente.
- PRIV-12: dettagli d'errore senza query string e tagliati a 200 caratteri.

Solo documentazione: PRIV-04 (DB in chiaro, BitLocker consigliato; SQLCipher non approvato), PRIV-06 (citazioni che sopravvivono al documento), PRIV-07 e PRIV-08 (PRIVACY.md e SECURITY.md allineati al codice), PRIV-10 (dati dopo la disinstallazione), PRIV-11 (IP e User-Agent verso i siti; http in chiaro), SEC-03 (rinviato), SEC-04 (nono fuse al default).

Limiti:
- PRIV-01/03: il file `-journal` e i blocchi liberati da NTFS possono conservare copie; le chiavi restano decifrabili dallo stesso utente Windows (DPAPI).
- PRIV-05: un errore di rete del modello locale (server spento) non lo esclude da "Automatico": la risposta fallisce finché il server non torna su, senza ripiego sul cloud.
- SEC-08: un nome DNS che risolve in link-local passa solo dalla conferma.
- SEC-09: altri sosia di `<` (`﹤ ‹ 〈`) non neutralizzati.

Verifica (sul branch unito `fix/security-audit`): `npm run lint` verde; `npm test` **262 passati** (erano 234); `npm run test:e2e` **11 passati, 2 saltati** (portable e Store); `npm run dist:local` → `learnaing-0.3.2-portable.exe` (150,2 MB), `web-worker` presente in `app.asar`. Non verificati: avvio dell'exe con il menu rimosso e i tasti DevTools bloccati, aspetto dei dialoghi nativi, job `publish` di `release.yml`.

## Completato dopo la chiusura della Fase 3 (0.3.2, 2026-11-21, ADR 011)
- Richiesta dell'utente: risolvere gli ultimi due limiti (stemming, segmentazione CJK) con agenti Haiku in parallelo (uno per area, in worktree; uniti, corretti e verificati dal modello principale; worktree e branch degli agenti rimossi).
- Stemming (`src/main/stem.ts`): Snowball italiano + inglese (Porter2) e variante -zione ↔ -tto; `ftsQuery` cerca ogni radice di almeno 4 lettere come prefisso. Verificato contro i vocabolari ufficiali `snowball-data` (37.427 IT, 42.650 EN): 0 differenze esclusi i token con apostrofo. La verifica ha trovato un bug nel port dell'agente (step 0, pronomi attaccati: «acquietarla» → «acqui» invece di «acquiet», 116 parole), corretto.
- CJK: `Intl.Segmenter` (ICU 78 in Electron 45, provato con `ELECTRON_RUN_AS_NODE`) divide cinese e giapponese in parole; ogni parola è una frase dei suoi caratteri; per il coreano si toglie una particella finale. Solo lato query: indice e migrazioni invariati.
- Test: 149 unit (+27: radici IT/EN, pronomi attaccati, «eruzione» → «eruttato» e «protetto» → «protezione» in ricerca reale, output esatto per cinese, giapponese, coreano e misto, parola dentro un composto cinese, particella coreana diversa). E2E 10 verdi (+2 saltati senza exe/pacchetto). `dist:local` verde.
- Non eseguito in locale: `e2e/portable.spec.ts` con l'exe vero, perché la sua precondizione richiede che `%APPDATA%\LearnAIng` non esista e su questa macchina c'è il profilo dell'app installata (non toccato).

## Completato dopo la chiusura della Fase 3 (0.3.1, 2026-11-21, ADR 010)
- Richiesta dell'utente: risolvere i 4 limiti noti della Fase 3, con agenti Haiku in parallelo (uno per area, ognuno in un worktree; uniti e verificati dal modello principale).
- Ricerca contestuale e semantica (`src/main/retrieval.ts`): parole chiave scritte dal modello dalla conversazione (sinonimi e parafrasi), fuse con la ricerca letterale (RRF); ripiego deterministico sulla domanda precedente. Il provider mock E2E risponde alle riscritture.
- Parsing in worker thread (`?nodeWorker`), heap 1,5 GB, timeout 120 s, errore `docs.heavy`.
- PDF CJK: `cMapUrl` + `cmaps/` nel pacchetto; indice con un token per carattere CJK e query a bigrammi (migrazione 5, FTS5 contentless con `index_text()` registrata in `migrate()`).
- Test: 122 unit (+17: retrieval con sinonimi, domande di seguito, ripiego, injection nel recinto, fusione; worker con successo, errori, timeout, memoria esaurita, uscita senza risposta; PDF in giapponese, cinese e coreano, ricerca CJK in tre lingue, ricostruzione dell'indice da un DB alla versione 4). E2E documenti esteso (sinonimo tramite riscrittura, PDF giapponese caricato e trovato), passato anche contro l'`app.asar` impacchettato. Portable 150,2 MB (+0,9 MB).
- Non provato con un modello reale: qualità delle parole chiave della riscrittura (il mock è deterministico).

## Completato (Fase 3)
- Upload dal dialogo di sistema aperto dal main (`docs:add`; il renderer non passa percorsi né byte): PDF (`pdfjs-dist` 6.5, build `legacy`), DOCX (`mammoth` 1.13), TXT/MD, HTML (`linkedom`). Più file per volta (max 20); senza chat aperta ne crea una col nome del primo file valido. Canali `docs:list`, `docs:add`, `docs:delete`, tutti via `handle()`.
- Limiti: 20 MB per file (controllato con `stat` prima di leggere), 2 milioni di caratteri, 100 MB dichiarati nello ZIP di un DOCX. Errori per file tradotti: tipo, troppo grande/lungo, vuoto, PDF scansionato (niente OCR, messaggio con cosa fare), PDF con password, file danneggiato.
- `src/main/docs.ts`: normalizzazione, chunking (≤ 1.000 caratteri, paragrafi interi quando possibile, i PDF per pagina), query FTS5 (stopword IT/EN, prefissi per le desinenze, solo parole tra virgolette), prompt con 6 estratti `<excerpt>` numerati e delimitati come dati non affidabili.
- Migrazione 4: `documents`, `chunks`, `chunks_fts` (FTS5 a contenuto esterno, trigger anche sulle cascate), `citations` (documento, pagina e testo copiati con la risposta). `Message` ha ora `citations`. ADR 009.
- Risposte: si salvano solo le citazioni `[n]` di estratti davvero forniti; nel renderer `[n]` diventa un pulsante (fuori da codice e link, HTML sanitizzato di nuovo) che apre il pannello evidenze (documento, pagina, passaggio; Esc chiude e riporta il focus). Il pannello copre solo il thread, mai il composer (bug trovato dall'E2E).
- Pacchetto: esclusi da pdf.js build per browser, mappe, font, decoder e `@napi-rs/canvas` (nativa, 39 MB, facoltativa e inutile per il testo; estrazione provata anche con il modulo rimosso). Portable da 146,5 a 149,3 MB.
- Test: 105 unit (+15: parsing dei 5 formati, scansione, file corrotti/troncati/vuoti, zip bomb, chunking, query, recall su 14 domande note con fixture sintetiche in 5 formati, isolamento per chat, indice coerente dopo eliminazioni con `integrity-check`, citazioni che sopravvivono al documento; tabelle della migrazione); 10 E2E (+1 `e2e/documents.spec.ts`: upload con scansione e file rotto spiegati, estratti delimitati inviati al modello, `[1]` apre il passaggio giusto con pagina, `[9]` resta testo, riavvio, rimozione del documento, nessun estratto in un'altra chat). L'E2E dei documenti è passato anche contro l'`app.asar` impacchettato.

## Completato (Fase 2)
- Provider in `src/main/providers.ts` senza SDK (`fetch` + parser SSE scritto a mano): `openai-compatible` (OpenAI, OpenRouter, Ollama, LM Studio, endpoint personalizzati) e `anthropic`. Interfaccia `stream(messages, {model, json?, maxTokens, signal})` + `models()`. Errori `ProviderError` con codice, tradotti nella UI; `redirect: 'error'`; ripiego automatico su `max_completion_tokens` per i modelli OpenAI che rifiutano `max_tokens`. ADR 008.
- API key: tabella separata `provider_keys`, `safeStorage` asincrono (ricifratura se Windows la chiede), decifrata solo in `connection()` nel main. Il renderer riceve solo `has_key`. Chiave salvabile solo su `https` o loopback; mascherata in ogni errore, prima del taglio a 300 caratteri.
- Migrazioni 2 (`providers`, `provider_keys`, `models`, `chats.model_id`) e 3 (`models.checked_at`, `models.check_error`). Da non modificare: sono già applicate ai DB esistenti.
- Nuovi canali IPC (tutti via `handle()` con validatori): `chats:setModel`, `messages:cancel`, evento `messages:delta`, `providers:list/create/delete/setKey/refresh/discover`, `models:list/update/check`. Rimosso `src/main/echo.ts`.
- Impostazioni (`src/renderer/src/Settings.tsx`): provider da preset o endpoint personalizzato, chiave (sola scrittura), modelli scoperti con contesto, costo e JSON modificabili, ricerca dei server locali sulle porte standard, stato di ogni modello con verifica (4 in parallelo) ed eliminazione del provider con conferma in linea.
- Router in `src/shared/router.ts`: per fase `best`/`cheap` e vincoli (JSON, contesto minimo); esclude i modelli che hanno fallito l'ultima verifica e mette i verificati prima dei non verificati. "Automatico" passa al candidato successivo se un modello fallisce prima di scrivere (max 3); un modello fissato per la chat non viene sostituito.
- Chat: streaming, "Interrompi" (la parte ricevuta resta salvata), selettore del modello per chat con stato, eliminazione con conferma in linea nella sidebar (`window.confirm` in Electron lasciava il composer senza focus).
- Corretto: popup degli elenchi a discesa illeggibili in tema scuro (Windows disegna il popup con i colori di `<option>`, lo sfondo traslucido veniva composto sul bianco). Verificato catturando le sole finestre dell'app con `PrintWindow`, prima e dopo la correzione.
- Test: 65 unit (adapter contro server HTTP mock: stream, chunk spezzati, errori, timeout, redirect, abort, chiave mascherata; router; migrazioni; validatori; i18n), 8 E2E (+2 saltati senza exe/pacchetto): chiave mai al renderer, alle risposte IPC, ai log o in chiaro su disco; streaming e stop; verifica, modello guasto escluso e passaggio al successivo; regole di Automatico, modello fissato, errori spiegati. Prove per mutazione: senza mascheramento e senza fallback i test falliscono.
- **Prova reale locale (2026-11-20):** Ollama 0.40.16 installato con winget, `qwen2.5:0.5b`. "Cerca server locali" lo trova, attivazione → verifica "Funziona", Automatico lo sceglie, risposta in streaming, zero errori. Il primo caricamento del modello ha richiesto 46 s: con il limite iniziale di 30 s la verifica falliva, ora il limite è 120 s sugli endpoint loopback.
- **Prova reale cloud: superata tramite gateway (2026-11-21, riferita dall'utente):** chat con la propria chiave attraverso il gateway locale FREELLMAPI (`http://127.0.0.1:31415/v1`), che inoltra a modelli cloud reali; l'app rispondeva. Così è provato l'adapter `openai-compatible` con modelli cloud. **Non provati:** un endpoint `https` diretto (TLS, regola "chiave solo su https") e l'adapter `anthropic`. Il primo tentativo dell'utente passava dal suo gateway locale FREELLMAPI (`http://127.0.0.1:31415/v1`, 126 modelli attivi). Gli errori venivano dal gateway (503 senza chiave di piattaforma, 502 per timeout verso i servizi a monte, 429), non dall'app. La chat di prova era fissata su `agnes-3.0-flash`, che falliva. Ora "Verifica modelli attivi" mostra quali modelli funzionano e "Automatico" usa solo quelli.
- Security review di Fase 2: nessun problema alto o medio. Un problema basso (prefisso della chiave visibile se tagliato prima del mascheramento) è stato corretto, con test di regressione.

## Completato (Fase 1)
- SQLite (`node:sqlite`) in `src/main/store.ts`: migrazioni versionate con `PRAGMA user_version`, ognuna in transazione col bump di versione; rifiuto di DB scritti da versioni più nuove (niente apertura "vuota" al loro posto). Tabelle `chats`, `messages` (FK con `ON DELETE CASCADE`, ruolo vincolato), `settings`. ADR 007.
- Cartella dati: installato → `%APPDATA%\LearnAIng`; portable → `LearnAIng-data` accanto all'exe (`PORTABLE_EXECUTABLE_DIR`, anche il profilo Chromium); solo da non impacchettato `LEARNAING_DATA_DIR` (usato dagli E2E). File `learnaing.db`.
- IPC (tutti via `handle()`, validatori in `security.ts`): `chats:list/create/rename/delete`, `messages:list/send`, `settings:get/set` (chiavi e valori in whitelist). Titoli ≤ 200, messaggi ≤ 100.000 caratteri.
- Provider finto `echo` (`src/main/echo.ts`, async generator come i provider futuri); risposta salvata e restituita a fine generazione (lo streaming verso la UI arriva con i provider reali).
- UI: sidebar con cronologia (rinomina in linea, elimina con conferma), area messaggi, composer (Invio invia, Maiusc+Invio a capo, IME rispettato), tema Sistema/Chiaro/Scuro via `nativeTheme.themeSource` + CSS `light-dark()`, identità grafica rifatta il 2026-11-20 (vedi "Restyling grafico").
- Markdown: `marked` + DOMPurify; i link aprono il browser solo tramite il gestore `window.open` del main (conferma, solo http(s)); immagini remote bloccate dalla CSP.
- i18n IT/EN: dizionari JSON in `src/shared/locales/`, `translate()` condivisa da main (dialoghi) e renderer. Traduzione inglese fatta da un subagent Haiku; un test verifica chiavi e segnaposto. Lingua predefinita dal locale di sistema finché non scelta.
- Test: 21 unit (migrazioni, repository, validatori, i18n), 3 E2E (crea chat → riavvio → presente, continua, rinomina, lingua e tema persistenti, elimina persistente; markdown sanitizzato; baseline di sicurezza). Gli E2E falliscono su qualsiasi errore non gestito nel renderer.
- Bug trovato dagli E2E: in Electron 45 `scrollIntoView()` restituisce una Promise; un effetto React a freccia la restituiva come cleanup e smontava l'intera UI. Corretto (corpo a blocco, commento nel codice).
- Versione 0.1.0. Verifica: `lint`, `test`, `test:e2e`, `dist:local` verdi; fuse invariati, CSP di produzione senza `unsafe`, `npm audit` invariato (6 moderate note).

## Completato (Fase 0)
- Repo git (`main`), hook gitleaks in `.githooks/pre-commit` (attivato da `npm install` via `prepare`).
- Scaffold Electron 45.4.1 + electron-vite 6 + React 19 + TS 6, baseline di sicurezza completa (vedi `docs/SECURITY.md`).
- IPC: helper `handle()` in `src/main/index.ts` (mittente + validazione); unico canale `app:version`.
- ESLint (+ `tsc --noEmit`), Vitest (3 test su `src/main/security.ts`), Playwright E2E (finestra, IPC, niente `require`/`process`, CSP, navigazione e `window.open` bloccati).
- CI GitHub Actions su windows-latest: lint, test, `npm audit --audit-level=high`.
- electron-builder: `dist/ai-research-learning-0.0.0-setup.exe` e `dist/ai-research-learning-0.0.0-portable.exe`.
- ADR 001–005; `node:sqlite` con FTS5 confermato (ADR 005).

## Verifica exe portable Fase 1 (2026-11-20, prima del push)
Nessuna VM disponibile su questo PC (niente Windows Sandbox, Hyper-V, VirtualBox, VMware; hypervisor non attivo). Verifica fatta sull'exe portable reale, smontato, senza modificare SAC né altre impostazioni di Windows:
- Contenuto: `app.asar` estratto dall'exe (7-Zip) identico a `win-unpacked`, contiene solo `out/` + `package.json` + dipendenze di produzione. Hash d'integrità dell'asar incorporato nell'exe = hash reale (altrimenti l'exe crasherebbe all'avvio). Fuse invariati.
- Esecuzione dell'asar estratto sull'Electron ufficiale con `PORTABLE_EXECUTABLE_DIR` come il launcher: `userData` e `learnaing.db` in `<cartella exe>\LearnAIng-data` (anche il profilo Chromium; nient'altro accanto all'exe), versione e titolo corretti, chat e messaggi presenti dopo 2 riavvii e continuabili, nessun journal residuo, zero errori di renderer (pageerror/console) e main (stderr). Ripetuto con cartella contenente spazi, accenti e caratteri CJK.
- **Bug trovato e corretto:** exe portable in una cartella dove `LearnAIng-data` non si può creare (sola lettura, Program Files, share) → eccezione al caricamento del main, stack trace tecnico. Ora passa dal messaggio tradotto "Impossibile aprire il database…" (anche su stderr) ed esce con codice 1. Test di regressione `e2e/startup.spec.ts` (fallisce sul codice vecchio). Limite: in quel caso Chromium crea comunque il suo profilo in `%APPDATA%\LearnAIng` prima dell'uscita.
- E2E di persistenza ora su una cartella dati con spazi, accenti e CJK.
- Exe reale su questo host: **bloccato da Smart App Control** (CodeIntegrity 3077 + 3118), nessun processo avviato. Build verificata: portable SHA256 `B0F25CF818E3BE01BC58364FC082F6466F9EA945835D4FF69967F363309540CC`.
- **Non verificabile qui:** avvio dell'exe vero (launcher NSIS, estrazione in `%TEMP%`, impostazione di `PORTABLE_EXECUTABLE_DIR`, controllo d'integrità asar a runtime, fuse attivi a runtime) su Windows pulito. Da fare in VM: copiare l'exe in una cartella, avviarlo, controllare `LearnAIng-data\learnaing.db`, creare una chat, chiudere, riaprire, controllare la chat; DevTools da menu Visualizza per gli errori del renderer.
- Nota: le dipendenze runtime (`react`, `marked`, `dompurify`, `@types/trusted-types`) finiscono anche in `node_modules` dell'asar pur essendo già nel bundle del renderer: solo spazio, nessun errore.

## Verifica exe portable reale in CI (2026-11-20)
Tag locale `v0.1.1-fase1` su `351db2e` (non pushato; `package.json` resta `0.1.0`). Branch `verify/portable-exe`, workflow `.github/workflows/portable.yml` (solo quel branch, nessun upload né release): build dell'exe portable sul runner e avvio dell'**exe vero** con `e2e/portable.spec.ts` (saltato senza `PORTABLE_EXE`).
- Guida via CDP (`--remote-debugging-port`), perché i fuse disattivano `--inspect` richiesto da `_electron.launch`. Exe copiato in una cartella con spazio e accenti.
- Controlli: launcher vivo finché l'app gira; tutti i processi `LearnAIng.exe` sotto `%TEMP%` con `resources\app.asar`; titolo e `v0.1.0` (preload + IPC); chat creata; `LearnAIng-data\learnaing.db` presente; chiusura finestra → exit code 0; cartella di estrazione rimossa; accanto all'exe solo exe + `LearnAIng-data`; niente `%APPDATA%\LearnAIng`; DB letto con `node:sqlite` (1 chat, 2 messaggi); riavvio → chat presente e apribile; zero `pageerror`/console error/crash renderer; log Chromium (`--enable-logging=file`, copre anche il caricamento) senza righe CONSOLE/FATAL; nessun evento WER 1000/1001.
- **Esito run 44756181009: superato** (28 s), Windows Server 2025 (`windows-2025-vs2026`). SHA256 exe: `cc2c5d43690a07d5ab27c5e4435cf2aaf54ab475079477728901ba499c3364f9`. Log Chromium: solo `GetGpuDriverOverlayInfo: Failed to retrieve video device` (runner senza GPU). CI (`check`, `secrets`) verde sullo stesso push.
- Limiti: Windows Server, non Windows 11 client; utente amministratore; exe costruito sul runner, quindi niente Mark of the Web, SmartScreen né Smart App Control; Electron in rendering software.

## Verifica pacchetto Microsoft Store (MSIX) in CI (2026-11-20)
Identità da Partner Center in `signing/store.yml` (non segreti): `ginafi.LearnAIng`, `CN=BB687092-540B-4E7F-80F7-703E81CC06CA`, `ginafi`. Branch `verify/store-msix`, workflow `.github/workflows/msix.yml` (solo quel branch, nessun upload né release), test `e2e/store.spec.ts` (saltato senza `STORE_PACKAGE`).
- Manifest generato (`npm run dist:store`): `Identity` con i tre valori, `Version="0.1.0.0"`, `DisplayName` `LearnAIng`, `Application Id="LearnAIng"` → `app\LearnAIng.exe` (`Windows.FullTrustApplication`), unica capability `runFullTrust`, lingue it-IT/en-US, `Windows.Desktop` con MinVersion = MaxVersionTested `10.0.14316.0` (default di electron-builder), loghi di default. Pacchetto non firmato ("Windows Store only build"): lo firma lo Store alla pubblicazione.
- In CI una **copia** del pacchetto è firmata con un certificato usa e getta con subject = `Publisher` del manifest, attendibile solo sul runner (`LocalMachine\TrustedPeople`). Il pacchetto da caricare resta quello non firmato.
- Controlli: `Add-AppxPackage` riuscito; nome, publisher e versione installati corretti; avvio con l'identità del pacchetto tramite `IApplicationActivationManager` (come dal menu Start, ma con gli argomenti per CDP); tutti i processi `LearnAIng.exe` dalla cartella d'installazione in `WindowsApps`; titolo e `v0.1.0`; chat creata; **database in `%LOCALAPPDATA%\Packages\ginafi.LearnAIng_7w4y18hnkbspt\LocalCache\Roaming\LearnAIng\learnaing.db`** (le scritture in `%APPDATA%` sono reindirizzate), nulla nel vero `%APPDATA%\LearnAIng`; DB letto con `node:sqlite` (1 chat, 2 messaggi); riavvio → chat presente e apribile; zero `pageerror`/console error/crash, log Chromium senza righe CONSOLE/FATAL, nessun evento WER; `Remove-AppxPackage` → pacchetto rimosso e **cartella dati del pacchetto cancellata, database compreso**.
- **Esito run 44779469360: superato** (test 17 s), Windows Server 2025 (`windows-2025-vs2026`, immagine 20261116.315.1). SHA256 appx costruito in CI (non firmato): `f48462450f0cea0cd3d11a3831a979760eed7209b278607ece6a7c2d20dab8ee`. Build locale dello stesso commit: `AFCCFD5295B91EB47D4046969EB51218A7B0ED37964C42A33C2FA9676B4A0155` (le build non sono identiche bit a bit). Log Chromium: solo `GetGpuDriverOverlayInfo` (runner senza GPU). CI (`check`, `secrets`) verde sullo stesso push.
- Primo tentativo (run 44779042072) fallito per un errore del test, non dell'app: in PowerShell il cast a un'interfaccia COM non esegue `QueryInterface`; il cast ora è in C#. Installazione e identità erano già passate.
- Limiti: Windows Server, non Windows 11 client; utente amministratore; firma di test, non quella dello Store; niente Windows App Certification Kit; non provati l'aggiornamento da una versione precedente né la convivenza con l'installazione NSIS (secondo la documentazione Microsoft un file già presente nel vero `%APPDATA%` viene aperto e modificato lì: le due installazioni userebbero lo stesso DB).

## Restyling grafico (2026-11-20)
- Stile ispirato ad Apple: superfici grafite (`#1c1c1e` contenuto, `#242426` sidebar in tema scuro; bianco e `#f5f5f7` in chiaro), linee sottili traslucide, un solo accento `#2f7cf6` (lo stesso del pennino dell'icona). Token in testa a `src/renderer/src/styles.css`.
- Font: **Inter 4.1 variabile** (normale + corsivo, OFL, scaricato dalla release ufficiale `rsms/inter`, ~740 KB) in `src/renderer/src/fonts/` con `LICENSE.txt`; asse ottico automatico come SF Text/Display. San Francisco non è usabile: licenza solo per piattaforme Apple. Nessuna dipendenza npm. Il codice resta in Cascadia Mono.
- Chat: domande in bolla a destra, risposte a piena colonna (16 px, interlinea 1,65, ~80 caratteri per riga); etichette "Tu"/"Assistente" solo per screen reader; invio con pulsante circolare (nome accessibile invariato). Sidebar: azioni rinomina/elimina sovrapposte, il titolo usa tutta la riga. Animazioni: ingresso della schermata iniziale e dei messaggi, disattivate con `prefers-reduced-motion`.
- Icona: `build/icon.svg` (sorgente) → `scripts/render-icons.mjs` rasterizza con Chromium in `build/icon.png` e `build/appx/*`. Icone piccole (exe, `Square44x44Logo`, `StoreLogo`) con piastra arrotondata e **angoli trasparenti**; tile (`Square150x150Logo`, `Wide310x150Logo`) opache. Verificato: icona estratta dall'exe portable e PNG nell'appx identici agli asset.
- `BrowserWindow.backgroundColor` segue il tema: niente lampo bianco all'avvio in scuro.
- Verifica: `lint`, `test` (21), `test:e2e` (4 + 2 saltati), `dist:local`, `dist:store` verdi; screenshot in scuro e chiaro (benvenuto, chat con markdown, hover, rinomina, errore) senza errori in console.
- Non fatto: barra del titolo personalizzata (`titleBarOverlay`): resta quella di Windows, che segue già il tema.

## Layout responsive (2026-11-20)
- Cause trovate con `e2e/layout.spec.ts` (finestra a 11 misure, da 1200×800 al minimo; rileva scroll della pagina, elementi fuori schermo o che escono dal genitore, sovrapposizioni, contenuto tagliato o che scorre di lato): (1) sotto 760 px la sidebar senza `min-width: 0` allargava l'unica colonna fino al titolo di chat più lungo (671 px); (2) sotto 760 px la sidebar a `38vh` non scorreva: cronologia ridotta a 0 px, preferenze sopra la conversazione; (3) tabella modelli larga 872 px con un nome reale (`meta-llama/llama-3.3-70b-instruct-turbo:free`) → colonna "Stato" tagliata già a 1200×800; (4) nessuna dimensione minima (la finestra scendeva a 119×0 di contenuto).
- Correzioni: `min-width: 0` sulla sidebar; nel layout stretto la sidebar scorre per intero; nome del modello che prende lo spazio rimasto con "…"; container query su `.models` (< 42rem) → ogni modello su due righe, etichette via `data-label`; campi del modulo "Aggiungi provider" che si restringono con la colonna; `minWidth: 420`, `minHeight: 430` (esterni, ≈ 408×369 di contenuto a 125%). Design invariato alle dimensioni in cui era già corretto.
- Il test fallisce sul CSS precedente in 15 combinazioni vista/misura. Nel test la finestra è sempre in primo piano: coperta dalle finestre degli altri E2E paralleli, Chromium la considera nascosta e non ne aggiorna le dimensioni.
- Il provider mock elenca un quarto modello dal nome lungo, mai attivato dai test.
- Non toccato: nelle tabelle markdown della chat `overflow-wrap: anywhere` spezza le parole a metà ("Conte|sto") quando le colonne sono strette.

## Chiave API parzialmente esposta negli errori (2026-11-20)
- Analisi (agente Haiku, sola lettura): `fail()` in `providers.ts`, unico costruttore di `ProviderError`, mascherava solo la chiave intera (`replaceAll`). Un'eco parziale (stile OpenAI `sk-proj-abc1****wxyz`), o la chiave con `"`/`\` resa JSON-escaped da `errorText()`, arrivava alla barra d'errore (`messages:send`, `providers:refresh`), al log stderr di Electron per gli handler IPC rifiutati e a `models.check_error` nel DB (`models:check`, persistente). Esclusi con evidenza: validazione IPC, `setKey`, safeStorage, SQL (solo testo cifrato), stack/cause, redirect, `console.error` dell'avvio.
- Correzione (agente Haiku, rivista): `redactKey(text, key)` in `security.ts` maschera ogni frammento di ≥ 4 caratteri della chiave, anche nelle forme JSON-escaped e URL-encoded; `fail()` taglia a 300 + 6×lunghezza chiave, maschera, poi taglia a 300. Limiti: frammenti di 1–3 caratteri e codifiche diverse (base64, maiuscole/minuscole) non sono riconosciuti; testo normale che condivide ≥ 4 caratteri con la chiave viene mascherato.
- Test con chiavi fittizie: 8 unit su `redactKey`, 3 su `providers` (eco parziale, JSON-escaped, taglio a 300); E2E con chiave contenente `"` e `\` e trigger `PARTIAL` del mock: nessun frammento di 6 caratteri in DOM, risposte IPC, log del main e file su disco. Col vecchio `fail()` falliscono 2 unit e l'E2E (barra d'errore con `sk-e2e"SECRE****…41d2`).
- `e2e/layout.spec.ts`: aggiunto `--disable-backgrounding-occluded-windows`, il solo primo piano non bastava in parallelo (3 suite complete verdi di fila).
- Non fatto: i `check_error` già salvati prima della correzione non vengono ripuliti; si sovrascrivono rieseguendo "Verifica modelli attivi".

## Ciclo di miglioramento pre-Fase 3 (2026-11-20)
Cinque agenti Haiku in parallelo (UI/UX, stabilità, performance, sicurezza, codice), file assegnati in esclusiva; correzioni in `index.ts`/`App.tsx` applicate dal coordinatore.
- Icona: in `npm run dev` la finestra non aveva `icon` (exe impacchettato già corretto, icona incorporata) → `build/icon.png` solo da non impacchettato.
- `chats:delete` annulla lo stream in corso; `messages:send` non salva se la chat è stata eliminata (prima: token consumati, errore FK).
- `will-download` bloccato in sessione (DOMPurify lascia passare l'attributo `download`).
- `openDb`: `timeout: 5000` (busy timeout) per la seconda istanza, con test.
- `App.tsx`: componente `Prose` memoizzato, il markdown storico non si rielabora a ogni delta/tasto.
- CSS: azioni della cronologia visibili con `hover: none`.
- `e2e/layout.spec.ts` instabile (~1 su 3: barra d'errore misurata durante l'animazione d'ingresso) → attende la fine delle animazioni finite; 4 suite complete verdi di fila. `emulateMedia({reducedMotion})` scartato: con Playwright faceva scorrere la pagina (effetto dell'emulazione, nessuna regola CSS lo spiega).
- Scartato: tabelle markdown con scorrimento orizzontale (il layout test vieta lo scorrimento laterale; resta il problema noto delle parole spezzate).
- Verifica: lint, 77 unit, E2E 9 + 2 saltati, `dist:local` verdi.
- **Proposti, non applicati:** throttling `requestAnimationFrame` dei delta (resta O(n²) sulla sola risposta in corso); `Settings.tsx` con `Set` per `checking` e righe memoizzate ("Verifica tutti" su gateway con centinaia di modelli); timeout complessivo dello stream chat (`AbortSignal.any`); limite in byte alle risposte in `providers.ts`; `ROLLBACK` protetto da `db.isTransaction` (da verificare che esista nel Node di Electron 45); `providers:refresh` con elenco vuoto cancella tutti i modelli e sgancia le chat fissate (scelta di prodotto); annuncio screen reader a fine risposta; glifi CSS `✓ ✕ ●` letti dagli screen reader.

## Secondo ciclo di correzioni (2026-11-20)
Otto agenti Haiku in parallelo, file in esclusiva; i18n, CSS condiviso e documentazione applicati dal coordinatore.
- Applicati tutti i "Proposti, non applicati" del ciclo precedente: delta della chat a `requestAnimationFrame`; `Settings.tsx` con `Set` e righe memoizzate (`ModelRow`); timeout complessivo di 600 s dello stream (`AbortSignal.any`, il testo parziale resta salvato); limiti in byte (elenco modelli 8 MiB, errori 64 KiB, stream 16 MiB); `ROLLBACK` protetto da `db.isTransaction` in un unico `transaction()`; `providers:refresh` con elenco vuoto non cancella più i modelli; annuncio a fine risposta (`chat.replyDone`); glifi di stato nascosti agli screen reader.
- Store: `BEGIN IMMEDIATE`, migrazioni che rileggono `user_version` sotto lock (due istanze in avvio), `foreign_keys = ON` esplicito.
- Main: stream annullato se la finestra viene distrutta o l'app si chiude, `will-frame-navigate` bloccato, promise non gestite catturate.
- Providers: SSE con ultimo evento senza a capo, stream Anthropic senza `message_stop` = errore, dettaglio di `AggregateError` (localhost).
- Validatori: chiavi esatte negli oggetti, endpoint con caratteri di controllo/`@`/`?`/`#` rifiutati, IPv4 mappati in IPv6 e ULA/link-local riconosciuti. Router: prezzo sconosciuto dopo i modelli gratuiti.
- UI: rinomina con Esc annulla davvero, focus restituito dopo invio/elimina/annulla, gara tra aperture di chat, Esc sulla conferma di eliminazione del provider, input numerici validati. CSS: testo secondario e anello di focus a contrasto AA, regole `forced-colors`.
- Verifica: lint, 90 unit, E2E 9 + 2 saltati, `dist:local` verdi.

## Tempo di avvio (2026-11-20)
- Misura (2 agenti Haiku, Playwright su `out/`, 5 avvii): UI visibile in ~0,32 s, invariata con 200 chat e 2000 messaggi. Il codice dell'app non è la causa della lentezza.
- Causa principale: l'exe **portable estrae tutta l'app in `%TEMP%` a ogni avvio** (e Defender scansiona i file estratti). Setup NSIS e pacchetto Store non estraggono nulla.
- Correzioni: renderer minificato (`build.minify`, JS 763 → 330 KB); solo le lingue Chromium `it` e `en-US` (`electronLanguages`); `react`, `react-dom`, `marked`, `dompurify` spostati in `devDependencies` perché sono già nel bundle di Vite (`app.asar` 12 MB → 1,1 MB). App estratta 369 → 311 MB, exe portable 111,8 → 103,5 MB.
- Portable con `useZip: true` (deflate per file al posto di LZMA solido): estrazione misurata con 7-Zip a 1 thread 3,0 s → 1,6 s; exe 103 → 146 MB. Il tempo dell'estrattore NSIS reale non è misurato (SAC).
- Titolo di benvenuto: 12 frasi per lingua in `welcome.title` (una per riga), scelta a caso ogni volta che compare una chat vuota; il test i18n verifica lo stesso numero di righe in IT ed EN.
- Non fatto: splash del portable durante l'estrazione (`portable.splashImage`, serve una BMP); subset del font Inter (serve uno strumento esterno). Tempo reale dell'exe portable non misurabile qui (Smart App Control).

## Verifica di chiusura Fase 2 (2026-11-21)
Fatta da un agente Haiku sul working tree (non ancora committato: 26 file modificati + `e2e/layout.spec.ts`), confrontando i criteri del piano con il codice.
- Criteri del piano: tutti soddisfatti (adapter con SSE e abort, `safeStorage`, impostazioni provider/modelli, scoperta dei server locali, modello scelto a mano, router, test con mock HTTP, chiave assente da IPC e log, chat reale locale e cloud). La scoperta dei server locali resta senza E2E.
- `npm run lint` verde; `npm test` **90 passati**; `npm run test:e2e` **9 passati, 2 saltati** (portable e Store, servono `PORTABLE_EXE`/`STORE_PACKAGE`); `npm run dist:local` → `dist\learnaing-0.2.0-portable.exe`.
- `package.json` 0.2.0; le voci `[Non rilasciato]` del `CHANGELOG.md` (redactKey, download, layout, correzioni) sono confluite in `[0.2.0-fase2]`, con la sezione "Limiti noti".
- Commit di chiusura, verifica ripetuta sul commit, tag `v0.2.0-fase2` (locale, non pushato).

## Verifica di chiusura Fase 3 (2026-11-21)
- `npm run lint` verde; `npm test` **105 passati**; `npm run test:e2e` **10 passati, 2 saltati** (portable e Store, servono `PORTABLE_EXE`/`STORE_PACKAGE`); `npm run dist:local` → `dist\learnaing-0.3.0-portable.exe` (149,3 MB).
- Fuse invariati (RunAsNode, NodeOptions, NodeCliInspect disabilitati; AsarIntegrity e OnlyLoadAppFromAsar abilitati); CSP di produzione senza `unsafe`; `npm audit` invariato (6 moderate solo build), 0 nelle dipendenze runtime.
- Criterio "le risposte citano i passaggi corretti": coperto con il provider mock (che cita sempre `[1]`) e dal test di recall (il passaggio giusto è il primo per tutte le 14 domande). **Non ancora provato con un modello reale** (Ollama o cloud): da fare a mano, vedi "Problemi aperti".

## Studio e Ricerca — blocco 2: resa e affidabilità (2026-11-21, ADR 013)
- **Formule**: KaTeX 0.19.1 (nuova dipendenza, solo bundle del renderer) con output MathML + mhchem, estensione di marked in `src/renderer/src/math.ts` (`$`, `$$`, `\(`, `\[`, regola di Pandoc per i prezzi, TeX non valido mostrato come codice). Prima: `\(E = h\nu\)` diventava `(E = h u)`.
- **Avvisi sotto le risposte** (migrazione 8): modello usato, ripiego di Automatico (`fallback_from`), modello piccolo (`looksSmall`, dal nome), risposta tagliata (`onTruncated` nei due adapter) con azione **Continua**; suggerimento sotto il composer se il modello scelto è piccolo. Risolve il problema 17 della Fase 4.
- **Prompt**: `FORMAT` comune (formule LaTeX, codice, diagrammi senza Mermaid) e `languageRule()` (italiano dichiarato per domande in italiano). `<think>` rimosso in vista e al salvataggio. Scorrimento automatico solo se si è in fondo.
- **Tema**: nuovo `e2e/theme.spec.ts` (contrasto WCAG AA di ogni testo, chiaro e scuro); corretti pulsanti primari (3,9 → 5,2:1) ed errore in chiaro. Gli screenshot "chiari in tema scuro" erano l'emulazione `prefers-color-scheme` di Playwright.
- **Verifica:** `npm run lint` verde; `npm test` **291 passati**; `npm run test:e2e` **16 passati, 3 saltati**.
- **Limiti:** diagrammi non disegnati (scelta: niente Mermaid); lingua riconosciuta solo IT/EN; dimensione del modello solo dal nome; il report della Ricerca profonda è ancora JSON (LaTeX con backslash da raddoppiare): risolto nel blocco 3.

## Studio e Ricerca — blocco 3: Ricerca profonda multi-agente (2026-11-21, ADR 014)
- `deep()` in `src/main/research.ts`: piano per prospettive (`anglesMessages`, `toAngles`) → un agente per prospettiva in parallelo (`Reader` comune: niente pagine ripetute, max 2 per sito, 2 ricerche e 4 estrazioni alla volta) → `mergeClaims()` (deduplica nel codice) → revisione (`reviewMessages`, `toReview`: lacune, verifiche, contraddizioni) → seconda ondata (max 4 agenti) → report Markdown in streaming (`reportMessages`, `splitReport`, separatore `ANALYSIS_MARK` in `src/shared/reply.ts`) → `unsupportedNumbers()`.
- Ricerca normale: una pagina per sito, filtro `onTopic()`, stesso controllo dei numeri. Router: modelli piccoli in fondo.
- Nuove fasi di avanzamento `explore` e `review`; nel messaggio salvato: avviso dei numeri non trovati (visibile), analisi e prospettive esplorate (piegate).
- **Verifica:** `npm run lint` verde; `npm test` **296 passati**; `npm run test:e2e` **16 passati, 3 saltati**.
- **Prova dal vivo non conclusa (2026-11-21):** la pipeline gira con i servizi reali (5 prospettive pianificate, agenti, revisione, report). Una corsa di qualità non è stata possibile per cause esterne: FREELLMAPI rispondeva 502/429/timeout su nemotron, glm-5.3 e glm-5.3-flash, e SearXNG aveva duckduckgo in CAPTCHA e Google CSE sospeso per troppe richieste. Le prime prove hanno trovato due difetti reali, ora corretti: Automatico sceglieva qwen2.5:0.5b, e 10 ricerche simultanee facevano scattare i blocchi dei motori. Da ripetere quando i servizi tornano disponibili.

## Studio e Ricerca — blocco 4: percorsi di studio (2026-11-21, ADR 015)
- Progetto e funzionalità essenziali in ADR 015 (cosa è stato scartato e perché). Dati: migrazione 9 (`courses`, `units`, `notes`); logica pura in `src/main/study.ts` (struttura, contesto del percorso, valutazione) e `src/shared/study.ts` (`nextUnit`, `topicsInOrder`); IPC `courses:*`, `units:*`, `notes:*`; UI in `src/renderer/src/Course.tsx` (nuovo percorso, pagina del percorso) e in `App.tsx` (sezione Percorsi nella barra laterale, barra dell'argomento con stato, Inizia l'argomento, Verificami, Valuta, Salva negli appunti). `Prose` e icone spostate in `src/renderer/src/ui.tsx`.
- **Verifica:** `npm run lint` verde; `npm test` 305 passati; `npm run test:e2e` 18 passati, 3 saltati (nuovo `e2e/courses.spec.ts`, contrasto delle nuove viste in `e2e/theme.spec.ts`); `npm run dist:local` verde.
- **Limiti:** valutazione affidata al modello, sugli ultimi scambi della chat; il contesto del percorso arriva solo alla modalità Chat (Ricerca e Ricerca profonda in un argomento usano solo la cronologia); niente ripetizione dilazionata, riordino o esportazione dei percorsi (scartati in ADR 015); non provato dal vivo con un modello reale (servizi esterni instabili, vedi blocco 3).

## Fase 8 — Dati e rilascio (2026-11-24, ADR 020)
- **Export** (`src/main/backup.ts`, `exportData`): `VACUUM INTO` di una copia nella cartella dati, chiavi cancellate con `secure_delete`, `application_id` "LAIG", `VACUUM`, poi copia verso la destinazione (`.part` → nome finale). Nome di default `learnaing-AAAA-MM-GG.learnaing` in Documenti. Estensione `.learnaing` come da ADR 004 (il prompt della fase diceva `.airl`, nome precedente alla rinomina dell'app: l'import accetta entrambe).
- **Import** (`importData`): copia privata → `application_id`, versione, `integrity_check`, schema identico alle migrazioni (shadow FTS5 esclusi per nome esatto), `foreign_key_check`, tipi e interi sicuri → migrazione della copia → limiti Ultra leggibili → `ATTACH` e merge in una transazione con id spostati oltre il massimo locale (stessi id su profilo vuoto). Chat e percorsi con stesso titolo e `created_at` saltati (doppio import = nulla). Provider e motore di ricerca solo se `needsConfirmation` è falso, mai con chiave; impostazioni con `isSetting`, `route.*` rimappati; run Ultra `running` → `interrupted`.
- **Modello per fase**: impostazioni `route.chat|plan|extract|synthesize` (validate in `isSetting`), `candidates()` e `pinsOf()` in `src/shared/router.ts` (chat → fase → router; cloud scavalcato nelle chat con documenti se c'è un locale), usati da `asker`, dal percorso chat, da `priceOf` (Ultra) e dall'etichetta "Automatico" del composer. Sezione "Modello per fase" in Impostazioni.
- **Portable**: `portableLauncherDir` risolve `dir + sep` (radice di una chiavetta, `E:` da NSIS, indipendente dalla cartella corrente ereditata `=E:`). `e2e/portable.spec.ts` aggiunge il provider mock prima di scrivere (QA #92) e controlla il modello della risposta; `release.yml` ora esegue questo E2E sull'exe portable prima di pubblicarlo.
- **Security review**: nessuna vulnerabilità ≥ 8/10; corrette due osservazioni sotto soglia (filtro `LIKE` con `_` jolly sugli shadow FTS5, limiti Ultra illeggibili da un file importato).
- **Ponytail audit**: corretti il portable non provato al rilascio e la regola duplicata delle etichette dei modelli (`modelLabel` in `ui.tsx`); resta #84 (VACUUM una tantum, solo DB precedenti alla 0.3).
- **Documenti**: README utente IT/EN, PRIVACY (export/import), SECURITY (minaccia "file di import ostile"), ARCHITECTURE, ADR 004 e 020, CHANGELOG 1.0.0.
- **Verifica:** `npm run lint` verde; `npm test` **546 passati** (erano 528); `npm run test:e2e` **31 passati, 3 saltati** (exe portable e pacchetto Store: solo CI); `npm run dist:local` → `learnaing-1.0.0-portable.exe`; fuse letti dall'exe (RunAsNode, NodeOptions, Inspect e GrantFileProtocolExtraPrivileges spenti, integrità asar attiva); CSP di produzione senza `unsafe`; `app.asar` impacchettato avviato con l'Electron di sviluppo (UI da `learnaing://`, v1.0.0, sezioni Dati e Modello per fase). `npm run dist` completo: NSIS fallisce in locale con `spawn UNKNOWN` (Smart App Control, limite noto): setup NSIS solo in CI.
- **Non verificato**: portable da una chiavetta USB fisica e setup NSIS in locale (Smart App Control blocca gli exe non firmati; il primo build CI col tag li proverà: portable con l'E2E reale, NSIS solo costruito); prove con modelli reali delle fasi 4.5–7 ancora da fare.

## Fase 7.5 — Massive Testing & Multi-Agent QA (2026-11-23)
Dettagli, metriche e problemi aperti in `docs/QA_REPORT.md`.
- **Metodo**: workflow con 15 agenti Haiku tester (uno per area) e un verificatore per ogni segnalazione. Gli agenti scrivevano solo sonde in `src/__qa__/` e `e2e/__qa__/`; correzioni solo dell'agente principale, dopo aver riprodotto ogni problema critico e alto. Le sonde sono archiviate fuori dal repository (rompono `tsc`, contengono test che falliscono di proposito sui problemi aperti); due sono diventate E2E della suite.
- **Corretti (critico e alti)**: costo di Ultra oltre il limite (prezzo calcolato sui primi 3 modelli invece che su tutti quelli raggiungibili da Automatico); run Ultra chiusa `complete` dopo un errore del modello, della ricerca o un budget dalla 2ª iterazione; citazioni con indice non valido scartate lasciando l'affermazione verificata; esercizio con riga `>` nella domanda trasformato in domanda aperta; espressione di grafico oltre 200 caratteri troncata; stream OpenAI-compatible senza `[DONE]` accettato come completo; ciclo infinito di `ticks()` vicino a 1e16.
- **Corretti (medi principali)**: un 400 per richiesta troppo lunga non marca più il modello come guasto; verifica con `...` più severa (parti di almeno 6 caratteri, salti massimo 300) e tutte le citazioni controllate; riepilogo con sole contraddizioni; deduplica delle pagine con `www.`/parametri di tracciamento; pertinenza a inizio parola; LaTeX non raddoppiato nei JSON del modello; `<think>` letterale; `$$` non chiuso; `listMessages` lineare (1000 messaggi da ~400 ms a 13,5 ms); contrasto della conferma di eliminazione; focus nel corso.
- **Test**: unit 504 → 528, E2E 25 → 29 (`provider-errors.spec.ts`, `confirm-contrast.spec.ts`). Ogni test nuovo fallisce sul codice precedente.
- **Verifica:** `npm run lint` verde; `npm test` **528 passati**; `npm run test:e2e` **29 passati, 3 saltati**; `npm run dist:local` → `learnaing-0.9.0-portable.exe`.
- **Aperti** (nessun critico o alto): euristiche degli intenti in `task.ts` (falsi positivi di web, grafici, lezioni: da ritarare con modelli reali), `\r\n` letterali riformattati, feedback mancante su opzioni sbagliate, DB danneggiato a mano (Ultra), VACUUM una tantum, premessa di `e2e/portable.spec.ts`; 51 bassi elencati nel report.

## Fase 7 — Lezioni interattive (2026-11-23, ADR 019)
- **Quando**: `task.ts` imposta `lesson` per richieste esplicite (lezione interattiva, simulazione, fammi provare, prossima lezione, IT/EN) e per imparare matematica o scienze; mai con web, documenti o calcoli. Azione "Lezione interattiva" sotto spiegazioni, matematica, scienze e lezioni.
- **Generazione** (`src/main/learn.ts`, dipendenze iniettate): piano JSON (2–12 passi: `explain`, `example`, `chart`, `quiz` con `feedback` per opzione, ≤ 3 mini-app `simulation`/`diagram`/`practice`) validato a mano e richiesto una volta se non valido; mini-app scritte in parallelo in modalità testo (`AskOptions.json = false`), blocco ```` ```html ```` troncato o > 120 kB richiesto una volta, poi il passo resta spiegazione (`missing`). Contesto del percorso di studio incluso. Timeout 15 min, Interrompi annulla tutto. `runLesson` in `index.ts`.
- **Isolamento**: `learnaing-app://` (`appRoute`, `appDocument`, `APP_CSP`, `BRIDGE`) serve solo l'HTML dei passi mini-app salvati, Chart.js (impacchettato come testo con `?raw`) e il bridge; CSP in header e primo `<meta>`. Iframe `sandbox="allow-scripts"`, `will-frame-navigate` limitato ai frame delle lezioni, `frame-src learnaing-app:` nella CSP del renderer, `webRequest` cancella http(s)/ws(s), WebRTC solo via proxy inesistente (`127.0.0.1:9`).
- **Messaggi**: `src/shared/miniapp.ts` (`ready`, `resize`, `result`, `state`, `init`; chiavi esatte, stato JSON ≤ 16 kB, altezza limitata). Renderer: solo dal `contentWindow` del proprio iframe con origine `"null"`; risultati a ≥ 300 ms, stato al massimo ogni 500 ms e salvato anche all'uscita. Main: `lessons:app` rivalida e `saveAppProgress` scrive solo per passi mini-app esistenti, contatori con tetto.
- **Persistenza**: migrazione 13 (`messages.lesson`, `lesson_progress`), quiz in `exercise_answers` (blocco = passo). `toLesson` rivalida la lezione riletta.
- **Adattività** (`src/shared/lesson.ts`): `outcomes`, `nextLevel` (≥ 80% → +1, < 50% → −1, < 2 verifiche → uguale), `mistakes` nel prompt della lezione successiva; livello iniziale 2 (1 per domande semplici).
- **UI** (`src/renderer/src/Lesson.tsx`): intestazione con livello e obiettivo, passi per tipo, quiz con feedback sull'errore (`Exercise` esportato, anche negli esercizi delle risposte con le righe `! perché`), mini-app con interruttori Teoria/Attività, punteggio, livello successivo e "Prossima lezione".
- **SEC-03 chiuso**: UI da `learnaing://app/` (`rendererFile` con test di path traversal), fuse `GrantFileProtocolExtraPrivileges` spento (verificato con `@electron/fuses read`), `isTrustedSender` per schema e host.
- **Difetto di sicurezza trovato dai test e corretto**: una mini-app ostile apriva una connessione TURN su TCP verso un server locale (CSP e `webRequest` non vedono WebRTC; la direttiva CSP `webrtc` non è applicata da Chromium). Chiuso con il proxy di sessione inesistente; l'E2E fallisce senza la correzione.
- **Test**: `learn.test.ts`, `miniapp.test.ts`, nuovi casi in `task.test.ts`, `store.test.ts`, `security.test.ts`, `blocks.test.ts`. E2E `e2e/lessons.spec.ts`: generazione e resa, quiz con feedback, mini-app ostile (DOM padre, top, storage, cookie, IndexedDB, popup, `window.api`, fetch, immagini, WebSocket, TURN TCP/UDP, STUN, navigazione della finestra e del frame: nulla arriva al server di prova), Chart.js locale, cursore e verifiche salvati e ripristinati dopo il riavvio, lezione successiva di un livello sopra con l'errore nel prompt.
- **Verifica:** `npm run lint` verde; `npm test` **504 passati** (erano 436); `npm run test:e2e` **25 passati, 3 saltati**; `npm run dist:local` → `learnaing-0.9.0-portable.exe`; `app.asar` impacchettato avviato con l'Electron di sviluppo (SAC blocca l'exe): UI da `learnaing://`, lezione e mini-app con Chart.js funzionanti. `/security-review`: nessuna vulnerabilità ad alta confidenza.
- **Limiti:**
  - una mini-app può occupare la CPU del renderer finché la chat è aperta;
  - qualità delle mini-app dipendente dal modello (un modello piccolo può scrivere attività rotte o banali);
  - una lezione con tre mini-app costa 4 chiamate e può durare minuti;
  - una mini-app che naviga il proprio frame lo perde (pagina d'errore) fino alla riapertura della chat;
  - non provato con modelli reali.

## Correzioni dai report QA (2026-11-23, branch `fase6`)
Solo correzioni, nessuna funzione nuova né cambio di architettura. Fonti: `QA_REPORT_2026-11-22.md`, `QA_VERIFICA_2026-11-22.md`.
- **QA-011 + QV-001**: `runReadable(worker, timeout, signal)` (`web.ts`) termina il worker all'abort e toglie il listener alla fine; `readPage` (`index.ts`) non usa più `Promise.race`.
- **QA-010**: Ricerca senza pagine pertinenti → `noSources` (Automatica ripiega sulla chat con l'avviso esistente). Pertinenza su domanda + query cercate (le domande di seguito senza riscrittura, es. «E poi?», restano coperte); le pagine indicate dall'utente contano sempre, anche dopo un redirect.
- **Ricerca profonda** (trovato in analisi): un errore del modello nell'estrazione di una pagina o nella revisione faceva fallire tutta la ricerca. Ora la pagina si scarta (l'errore passa solo se nessuna pagina è usabile) e la revisione fallita salta il secondo giro.
- **Conoscenza Ultra** (trovato in analisi): se tutte le estrazioni della prima iterazione fallivano per errore del modello, la run diventava `failed` con "nessuna fonte" (non riprendibile, spesa persa). Ora passa l'errore vero → `interrupted`, riprendibile; un budget finito durante le estrazioni dà il motivo di budget.
- **QA-016**: `Sources` (`App.tsx`) usa `URL.canParse` prima di `new URL`.
- **Test di regressione**: `web.test.ts` (abort, segnale già abortito, listener), `research.test.ts` (solo pagine fuori tema, pagina dell'utente, estrazione e revisione fallite nella profonda), `ultra.test.ts` (estrazioni fallite), E2E `research.spec.ts` (URL non valido nel DB dopo il riavvio).
- **Verifica:** `npm run lint` verde; `npm test` **436 passati** (erano 429); `npm run test:e2e` **24 passati, 3 saltati**. `dist:local` non rieseguito (nessun cambio al packaging).
- **Ancora aperti**: QA-017 e QV-002 (errori parziali di ricerca e lettura non mostrati: serve un avviso nuovo nella UI, decisione di prodotto; il `Reader` già sostituisce le pagine fallite con altri risultati), QA-019, QA-012, QA-013, QA-014, QA-015, QA-018. Ultra: la ripresa rifà l'iterazione interrotta e l'input di un tentativo fallito resta addebitato (per scelta, ADR 018: conteggio prudente).

## Fase 4.5 — Core Experience (2026-11-22, ADR 016)
- **Motore dei compiti** in `src/main/task.ts`, puro e senza chiamate al modello:
  - `plan()`: intenti, profondità, web, passaggi, verifica, grafico, esercizi, semplificazione e ripiego;
  - `taskPrompt()`: come si costruisce la risposta;
  - `toTask()`: validazione del compito riletto dal DB.

  Il compito entra in `messages:send`: la modalità `auto` è predefinita e manda al web solo le richieste che lo chiedono; `taskPrompt` si aggiunge al prompt del tutor e al `guide` delle Ricerche (`research.ts`). Se manca il motore, o la ricerca fallisce, Automatica risponde in chat con un avviso.
- **Blocchi delle risposte** in `src/renderer/src/blocks.ts` (dalla Fase 7 `src/shared/blocks.ts`), puro: ```` ```chart ```` (JSON validato) ed ```` ```exercise ```` (formato a righe), con un parser di espressioni senza `eval`. `Prose` (`ui.tsx`) disegna grafici SVG ed esercizi; `renderMarkdown` ha l'opzione `inline` per le opzioni degli esercizi.
- **Persistenza**: migrazione 10 con `messages.task` (JSON) e `exercise_answers` (CASCADE con il messaggio), e canale `messages:answer`.
- **UI**: modalità Automatica, azioni Prosegui l'analisi, Semplifica, Esempi, Esercizi e Grafico, riepilogo del compito e avvisi di ripiego sotto la risposta. In `App.tsx`, `t` è stabile (`useCallback`) così le risposte memoizzate non si ridisegnano a ogni tasto.
- **Difetti trovati dai test e corretti**:
  - nel parser di espressioni, `constructor` e `__proto__` arrivavano a `Object.prototype`;
  - lo slider non mostrava cambiamenti perché l'asse y si riscalava;
  - con quattro modalità il composer usciva dallo schermo a 408 px;
  - "Go deeper" e "self-test questions" non erano riconosciuti;
  - il testo del ripasso ("risposta breve") veniva letto come richiesta rapida.
- **Verifica:** `npm run lint` verde; `npm test` **387 passati**; `npm run test:e2e` **22 passati, 3 saltati** (nuovo `e2e/core.spec.ts`, Automatica in `research.spec.ts`, grafici ed esercizi nel contrasto); `npm run dist:local` verde.
- **Limiti:**
  - classificatore solo IT/EN;
  - niente immagini (CSP e privacy);
  - diagrammi non cartesiani ancora testuali;
  - slider non salvati;
  - un tentativo per esercizio;
  - qualità dei blocchi dipendente dal modello (un blocco non valido si vede come codice);
  - non provato con modelli reali.

## Fase 6 — Conoscenza Ultra (2026-11-22, ADR 018)
- **Ciclo** in `src/main/ultra.ts` (dipendenze iniettate: modello, ricerca, lettura, checkpoint, progressi, segnale, prezzo): lacune (JSON, fino a 4 con una query ciascuna; ripiego sulla domanda alla prima iterazione) → ricerca → lettura (pagine nuove, max 3 per sito) → estrazione → report → verifica (ADR 017). Arresto: nessuna lacuna, iterazioni, fonti, token, costo o tempo. Riusa `Reader` e i prompt di `research.ts` (ora esportati).
- **Limiti e stima** in `src/shared/ultra.ts` (stessi numeri in main e renderer): `ULTRA_BOUNDS`, `isUltraLimits` (validatore IPC), `priceOf` (modello più caro tra quelli raggiungibili; locali gratis; prezzo sconosciuto → solo limite dei token), `estimate`.
- **Contatore `Meter`**: token = caratteri / 3 (`shortcut:`), costo in micro-USD per eccesso; input addebitato a ogni tentativo e output prenotato per intero (le chiamate parallele non sforano insieme); `max_tokens` = quanto resta; lo streaming conta l'output e taglia al consentito; scadenza con `AbortSignal.timeout`; riserva per report e verifica prima di leggere un'altra pagina; 25% del tempo riservato alla chiusura. In `index.ts` l'asker accetta `onAttempt`/`onDelta`/`signal` e non ritenta dopo un abort.
- **Stato**: migrazione 12 (`ultra_runs`: limiti, stato, checkpoint, spesa, errore). Checkpoint completo a fine iterazione, spesa dopo ogni chiamata (colonna separata). All'avvio `running` → `interrupted`. Interrompi/chiusura/chat eliminata → `interrupted` (riprendibile o scartabile); `ResearchError` → `failed`. Canali `ultra:get`, `ultra:start`, `ultra:resume`, `ultra:discard`, evento `ultra:progress`.
- **UI** (`src/renderer/src/Ultra.tsx`): modalità Conoscenza Ultra nel composer; modulo dei limiti con stima (Avvia disabilitato con valori fuori dai limiti, Esc rimette la domanda nel composer); pannello con iterazione e fase, barre (`<meter>`) di token, costo, fonti e tempo, lacune aperte e fonti raccolte; run interrotta con Riprendi e Scarta. Il report si salva come una risposta di ricerca (`saveReport`, condiviso con le altre Ricerche) con riepilogo dei budget e motivo dell'arresto nell'analisi.
- **Test**: `ultra.test.ts` (17) con un provider finto che tiene un registro indipendente di quanto fatturerebbe: nessun budget superato (token, costo, con provider normale, "avido" che ignora `max_tokens` e ritentativi a metà streaming), taglio durante lo streaming per budget e per cap, tempo scaduto a metà chiamata, annullamento → nessuna operazione dopo l'abort, crash a metà → ripresa senza ripetere query e pagine dell'iterazione 1 e con la spesa sommata ≤ limite, orologio continuo, `Meter`, `estimate`, `priceOf`, `isUltraLimits`. `store.test.ts`: checkpoint e spesa separati, interruzione all'avvio, checkpoint danneggiato, cascata. E2E `ultra.spec.ts`: niente richieste prima della conferma, stima, limiti non validi, contrasto in tema chiaro e scuro, avanzamento, processo ucciso a metà (albero intero, `taskkill /t /f`) → riavvio → Riprendi → report completo senza ripetere la prima iterazione, persistenza; Interrompi → nessuna nuova richiesta per 3 s, Scarta, Esc.
- **Verifica:** `npm run lint` verde; `npm test` **429 passati** (erano 411); `npm run test:e2e` **24 passati, 3 saltati** (portable, Store, prova reale); `npm run dist:local` → `learnaing-0.8.0-portable.exe` (150,4 MB), prompt delle lacune presente nel main compilato. Sotto carico (worker paralleli) l'E2E di Ultra leggeva a volte già la seconda fonte prima del controllo: ora accetta 1 o 2; `layout.spec.ts` è fallito una volta per timeout del ridimensionamento ed è passato rilanciato (preesistente).
- **Limiti:**
  - token stimati (caratteri / 3), non contati dal provider: con testo normale la spesa reale è più bassa del contatore;
  - la ripresa rifà l'iterazione interrotta (già contata nella spesa);
  - il report non arriva in streaming: si vede alla fine, l'avanzamento è nel pannello;
  - prezzo preso dal modello più caro tra i candidati, anche se la run usa quello più economico;
  - non provato con modelli reali.

## Fase 5 — Verification Engine (2026-11-22, ADR 017)
- **Verifica dopo il report** in entrambe le Ricerche: `verifyMessages` in `research.ts` (fase `synthesize`, JSON, un nuovo tentativo; nuovo stato di avanzamento `verify`). Il modello restituisce fino a 40 affermazioni (testo, tipo `fact`/`hypothesis`/`uncertain`, passaggi copiati per fonte) e fino a 10 contraddizioni (nota, passaggi delle due parti). Il verificatore vede le righe originali delle pagine: nella Ricerca i passaggi della risposta, nella profonda le righe della pagina più vicine ai fatti estratti (non i fatti, che sono parole del modello).
- **Controllo nel codice** in `src/main/verify.ts` (puro): `normalize()` con mappa degli indici verso il testo originale (NFC, NFKC per carattere, minuscole, apici/trattini/ellissi, invisibili, spazi); `locate()` con le parti tra «…» in ordine, minimo 12 caratteri, `&lt;` del recinto annullato; `toEvidence()`: affermazione verificata solo se tutti i suoi passaggi sono nella pagina (citazione inventata o fonte inesistente → non verificata); contraddizione verificata solo con passaggi trovati in due fonti diverse. Si salvano il passaggio esatto della pagina e 300 caratteri attorno.
- **Tolleranza**: risposta del verificatore non valida o errore del modello → nessuna affermazione e avviso "Verifica non disponibile"; la risposta già mostrata resta. Interrompi durante la verifica continua a interrompere tutto.
- **Dati**: migrazione 11 (`messages.evidence`, JSON); `Reply.evidence`; i messaggi precedenti non mostrano verifica.
- **UI** (`src/renderer/src/Evidence.tsx`): riepilogo sotto il report (verificate N su M, contraddizioni K, in avviso se qualcosa non torna); pannello nello stesso posto di quello `[n]` con contraddizioni evidenziate, affermazioni con stato e tipo, citazioni `[n] titolo`; il clic mostra il testo della fonte con il passaggio in `<mark>` (focus e scorrimento) e un link che apre la pagina al passaggio (`#:~:text=`); Esc torna all'elenco e poi chiude, con il focus restituito. `CloseIcon` spostata in `ui.tsx`; `lowContrast` spostata da `theme.spec.ts` a `e2e/contrast.ts`.
- **Difetti trovati dai test e corretti**: tornando dall'anteprima il focus andava su un pulsante smontato (ora l'elenco resta montato e nascosto); il controllo di contrasto ha trovato sotto 4,5:1 i pulsanti `[n]` del report (preesistente) e i nuovi stati e citazioni su sfondo colorato (nuove variabili `--link-strong`, `--ok-strong`, `--danger-strong`).
- **Test**: `verify.test.ts` (normalizzazione con mappa degli indici, NFC, legature, invisibili; ricerca dei passaggi con tipografia diversa, parafrasi e numero cambiato rifiutati, ellissi in ordine, passaggi troppo corti, recinto, caratteri fuori dal BMP; citazione inventata, fonte sbagliata o inesistente → non verificata; contraddizioni; limiti; rilettura dal DB). In `research.test.ts`: collegamento affermazione → fonte → passaggio della pagina, verificatore della profonda sulle righe originali, fonti contraddittorie segnalate, ripiego senza JSON, errore del modello. `store.test.ts`: verifica salvata e riletta. E2E `research.spec.ts`: riepilogo, stati, tipi, contraddizione, passaggio evidenziato e con focus, link al frammento, citazione inventata non trovata, Esc, persistenza dopo il riavvio, contrasto del pannello in tema chiaro e scuro.
- **Verifica:** `npm run lint` verde; `npm test` **411 passati** (erano 387); `npm run test:e2e` **22 passati, 3 saltati** (portable, Store, prova reale); `npm run dist:local` → `learnaing-0.7.0-portable.exe` (150,3 MB), prompt di verifica presente nel main compilato.
- **Limiti:**
  - affermazioni elencate nel pannello, non evidenziate nel testo del report (`shortcut:` in `Evidence.tsx`);
  - qualità dell'elenco e dei tipi dipendente dal modello; un modello che parafrasa invece di copiare lascia affermazioni non verificate;
  - una chiamata al modello in più per ricerca, dopo la risposta;
  - lettere accentate non equiparate («perche» ≠ «perché»);
  - le risposte della Chat con documenti non passano da questa verifica;
  - non provato con modelli reali.

## Verifica di chiusura Fase 4 (2026-11-21)
- `npm run lint` verde; `npm test` **277 passati**; `npm run test:e2e` **13 passati, 3 saltati** (portable, Store, prova reale); `npm run dist:local` verde; gitleaks dall'hook pre-commit.
- Chiusa con limiti noti (decisione dell'utente del 2026-11-21: chiudere e passare al piano "Studio e Ricerca"): Ricerca profonda con modello grande non provata dal vivo, Brave non provato, formule e avviso di ripiego rinviati al blocco "qualità e resa".

## Prossimi passi
- Prova dal vivo di Gemini con una chiave reale (mai in CI): `e2e/gemini-live.local.spec.ts` (comando sopra, sezione "Provider Google Gemini"); poi Ultra con prezzi inseriti a mano, spesa confrontata con la pagina di utilizzo di Google AI Studio, e controllo della riscrittura delle query dei documenti (100 token) con i modelli che ragionano.
- **Invio allo Store 1.1.0** (solo il proprietario dell'account): passi in `docs/store/LISTING.md` → "Passi per l'invio". Prima: push di `fase8` e merge in `main` (URL della privacy), su conferma dell'utente. Tag `v1.0.0` e `v1.1.0` solo locali: pushare un tag avvia `release.yml` (release pubblica su GitHub).
- Problemi aperti della QA Fase 7.5 (`docs/QA_REPORT.md`, sezione 6): ritarare gli intenti di `task.ts` durante la prova dal vivo della Fase 4.5 (#70, #80, #86, #92 chiusi).
- Prova dal vivo della Fase 7 con un modello grande: qualità e correttezza delle mini-app generate, quante falliscono, tempo di generazione, adattività su più lezioni.
- Prova dal vivo della Fase 6 con un modello grande e prezzi impostati: qualità delle lacune e delle query, spesa reale rispetto al contatore, quante iterazioni servono di solito, tempo per iterazione.
- Prova dal vivo della Fase 5 con un modello grande: quante affermazioni risultano verificate su report reali, passaggi copiati alla lettera o parafrasati, contraddizioni vere e false, tempo in più della verifica; controllare che il link `#:~:text=` apra il passaggio nel browser di sistema.
- Prova dal vivo della Fase 4.5 con un modello grande: formati ```` ```chart ```` / ```` ```exercise ```` rispettati, classificazione su domande reali e falsi positivi del web in Automatica (es. "prezzo" in un problema di matematica).
- Piano "Studio e Ricerca" (richiesta dell'utente del 2026-11-21): blocchi 2 (qualità e resa), 3 (Ricerca profonda multi-agente) e 4 (percorsi di studio) fatti e verificati con i mock.
- Prova dal vivo dei percorsi di studio con un modello grande: qualità della struttura generata, della guida del tutor e della valutazione.
- Ripetere la Ricerca profonda dal vivo (blocco 3) con un modello grande quando FREELLMAPI e i motori di SearXNG tornano disponibili; valutare copertura, contraddizioni trovate e falsi allarmi del controllo dei numeri.
- Prova a mano della Fase 3 con un modello reale: allegare un PDF/DOCX e controllare che le citazioni `[n]` puntino al passaggio giusto.
- Facoltativo: prova dal vivo con un endpoint `https` diretto (es. OpenRouter, modelli gratuiti) e, se disponibile, con una chiave Anthropic.

## Problemi aperti
- Gemini (ADR 022): prezzi da inserire a mano (cambiano per data e livello); con i modelli che ragionano `maxOutputTokens` comprende il ragionamento, quindi le chiamate con un limite basso possono uscire vuote o troncate, e il livello di ragionamento non è configurabile; l'input di Ultra resta stimato (caratteri / 3) anche con Gemini.
- QA finale 2026-11-26, non corretti (dettagli in `docs/QA_FINALE_2026-11-26.md`):
  - Ultra con un modello senza prezzo: il limite di costo non si applica (solo token), come da ADR 018; la UI mostra "costo sconosciuto".
  - Ultra: prezzo fissato all'avvio della run; cambiare il modello per fase durante una run può far sottostimare il costo.
  - Ultra: un'iterazione senza nulla di nuovo (piano non valido, solo pagine già lette) chiude come `complete`; pannello aggiornato solo tra una chiamata e l'altra.
  - Creazione di un percorso: senza "Interrompi" (fino a 10 min).
  - Impostazioni: lo stato del SearXNG integrato non mostra avvio in corso o fallito (l'errore arriva alla prima ricerca).
  - Ricerca normale: "Cerco sul web (1/2)" fisso per tutta la ricerca; la quota per sito conta anche le pagine non lette.
  - Ricerca profonda: il controllo dei numeri usa i fatti estratti, non le pagine.
  - Cambiare motore durante una ricerca col motore integrato può riavviarlo fino all'uscita.
  - Brave resta un'alternativa facoltativa in Impostazioni (non è la soluzione di ricerca; ADR 021).
- Fase 3, non provato: risposte con citazioni da un modello reale (i modelli piccoli locali possono ignorare il formato `[n]`; la UI mostra comunque la risposta, senza pulsanti).
- Fase 3, limiti noti (commenti `shortcut:` nel codice, ADR 009, 010 e 011): stemming derivazionale solo per la famiglia -zione/-tto (altre derivazioni, come «nascita/nato», solo tramite la riscrittura del modello); coreano senza analisi morfologica (solo particelle); sinonimi buoni quanto la riscrittura del modello (una chiamata in più per messaggio nelle chat con documenti; qualità non ancora provata con un modello reale); controllo zip bomb sulle dimensioni dichiarate, poi solo timeout del worker (il limite di heap non copre i Buffer); lo stesso file allegato due volte crea due documenti. Risolti in 0.3.1: domande di seguito, sinonimi, parsing nel main process, testo dei PDF CJK. Risolti in 0.3.2: stemming, segmentazione CJK.
- Fase 2, prove dal vivo mancanti: nessun endpoint `https` diretto (TLS, regola "chiave solo su https") e nessuna chiamata reale con l'adapter `anthropic`; la prova cloud è passata dal gateway locale FREELLMAPI su `http://127.0.0.1`.
- Fase 2, limiti noti: `fetch` di Node non usa il proxy di sistema (reti aziendali con proxy obbligatorio non funzionano); `CHAT_MAX_TOKENS` fisso a 16.384; la cronologia inviata non viene tagliata in base al contesto del modello; la ricerca dei server locali non ha un E2E (solo provata a mano con Ollama); il motivo di una verifica fallita resta nella lingua in cui è stato salvato; un errore temporaneo esclude il modello da Automatico finché non lo si verifica di nuovo.
- Avvio dell'exe portable vero: **verificato in CI** su Windows Server 2025 (vedi "Verifica exe portable reale in CI"). Restano non verificati Windows 11 client, SmartScreen/Smart App Control e il setup NSIS.
- Branch `verify/portable-exe` non ancora unito a `main` (anche `ca3c743` e `351db2e` sono su GitHub solo tramite quel branch). Da esso deriva `verify/store-msix` (identità Store, test MSIX), anch'esso non unito.
- **Microsoft Store: versione risolta** (1.0.0 dal 2026-11-24). Storico: **bloccante per l'invio era la versione `0.1.0`.** Secondo i requisiti dei pacchetti MSIX (Microsoft Learn, "App package requirements") la prima sezione della versione non può essere 0 e la quarta deve restare 0. electron-builder ricava la versione del pacchetto solo da `package.json` (nessuna opzione appx separata). Decisione rinviata all'utente: portare `package.json` a ≥ 1.0.0 per il primo invio (consigliato, una sola versione ovunque) oppure sovrascrivere la versione solo nel build Store.
- Icone (2026-11-20, ridisegnate nel restyling, vedi sopra): `build/appx/` con `StoreLogo.png` 50×50, `Square44x44Logo.png` 44×44, `Square150x150Logo.png` 150×150, `Wide310x150Logo.png` 310×150, `build/icon.png` 256×256 per l'exe (electron-builder lo converte in `.ico`). **Niente varianti `.scale-200`:** electron-builder 26.18 le indicizza in un `resources.scale-200.pri` separato (pensato per i pacchetti di risorse), che un pacchetto singolo non usa; verificato con `makepri dump`. Su schermi al 150–200% Windows ingrandisce le icone da 44/150 px (un po' sfocate).
- **Microsoft Store: disinstallare cancella i dati** (verificato in CI). Va detto all'utente e serve l'export prima della pubblicazione.
- MinVersion/MaxVersionTested `10.0.14316.0` (default di electron-builder): nessun requisito dello Store trovato in proposito; rivedere (`appx.minVersion`/`maxVersionTested`) se la certificazione lo segnala.
- **Smart App Control blocca gli exe anche firmati self-signed.** Prova del 2026-11-20 con il certificato `CN=AIRL Dev Self-Signed` (SHA1 `549A01348EE3BCCD0BF399DC17E45DCB0043DB24`, chiave non esportabile in `Cert:\CurrentUser\My`, importato in `CurrentUser\Root` e `TrustedPublisher`): il log CodeIntegrity riporta `KnownRoot=2`, `VerificationError=18`. SAC accetta solo radici del programma Microsoft. Un primo exe firmato era partito per il verdetto di reputazione cloud di Defender, non per la firma; la build successiva (hash diverso) è stata bloccata. Quindi: la firma self-signed è inutile per SAC. Per avviare gli exe su questo PC serve una CA riconosciuta (es. Azure Trusted Signing, certificato OV) oppure testarli su un altro PC/VM. Il pacchetto `app.asar` è verificato con l'Electron firmato.
  Build firmata (solo su questo PC; la cache di electron-builder va disattivata, altrimenti riusa un exe firmato in precedenza ignorando i cambi ai fuse), in PowerShell:
  `npm run build; $env:ELECTRON_BUILDER_DISABLE_BUILD_CACHE='true'; npx electron-builder --win "-c.win.signtoolOptions.certificateSha1=549A01348EE3BCCD0BF399DC17E45DCB0043DB24"`
  Per togliere la fiducia al certificato: `certmgr.msc` → Autorità di certificazione radice attendibili e Autori attendibili → elimina "AIRL Dev Self-Signed".
  **Pulizia completata (2026-11-20):** certificato rimosso da `CurrentUser\Root` e `CurrentUser\TrustedPublisher` (verificato; assente anche dagli store `LocalMachine`). Resta in `CurrentUser\My` con la chiave di firma, non attendibile. Le firme degli exe in `dist/` risultano ora non verificabili (`UnknownError`), come previsto.
  **Verifica avvio exe: superata (2026-11-20)** in macchina virtuale: dopo l'avviso SmartScreen (autore sconosciuto → "Esegui comunque") l'app mostra titolo e `v0.0.0`, quindi preload e IPC funzionano nell'exe impacchettato. La persistenza delle chat è coperta solo dall'E2E (non c'è ancora UI chat). Build testata (SHA256): portable `CCBF4D2457E4BC26A6C778F32423FF4E5082A3D2357860000C96DEA689EC727F`, setup `C1EABF5DFC3B3B375EA2B9997370BEE43AA06256CB9EBC86B3B73E0D6813E801`.
- `npm audit`: 6 vulnerabilità moderate in `electron-builder` (minimatch via `@electron/universal`, solo build). Nessuna alta; la CI fallisce solo da `high` in su.
- Audit 2026-11-21, SEC-03: chiuso in Fase 7 (UI da `learnaing://app/`, fuse spento).
- Audit 2026-11-21, SEC-11: job `publish` di `release.yml` (`contents: write`): da verificare al primo tag `v*`.
- Audit 2026-11-21, SEC-12: sanitizzazione Markdown senza test unitario (Vitest non ha il DOM).
- GitHub secret scanning e push protection: **attivi** dal 2026-11-20 (gratuiti con il repo pubblico), in aggiunta a gitleaks (hook locale e job `secrets` in CI).
- Advisory moderate di `minimatch` (via `app-builder-lib`, `@electron/universal`): non corrette di proposito. Solo build, glob dalla nostra config (ReDoS non sfruttabile); forzare il salto di major rischierebbe di rompere electron-builder. Ricontrollare a ogni aggiornamento di electron-builder.

## Firma del codice (2026-11-20)
**Causa di "Autore sconosciuto":** gli exe non hanno una firma Authenticode emessa da una CA riconosciuta (Microsoft Trusted Root Program). Metadati, fuse o configurazione Electron non c'entrano: senza certificato commerciale l'avviso resta. Anche con firma valida SmartScreen può avvisare finché il file non accumula reputazione (per hash; dal 2024 EV e OV sono trattati allo stesso modo).

**Confronto (verificato 2026-11-20, documentazione Microsoft e listini rivenditori):**
| | Azure Artifact Signing (ex Trusted Signing) | Certificato OV/IV |
|---|---|---|
| Costo | Basic ~9,99 $/mese (5.000 firme), Premium ~99,99 $/mese; fatturato per intero dalla creazione dell'account; serve abbonamento Azure a pagamento | ~100–250 €/anno a seconda della CA (Certum, SSL.com, Sectigo); prezzi da confermare sul sito della CA |
| Italia, persona fisica | **No**: Public Trust per individui solo USA e Canada | **Sì** (validazione individuale, documento d'identità) |
| Italia, organizzazione | Sì (UE); validazione 1–30 giorni lavorativi, sito e email su dominio dell'entità | Sì |
| Chiave | HSM Microsoft, certificati a breve durata gestiti dal servizio | HSM obbligatorio (token USB o cloud del fornitore, es. Certum SimplySign, SSL.com eSigner) |
| electron-builder | `win.azureSignOptions` (installa il modulo PowerShell `TrustedSigning` da PSGallery al build) | `win.signtoolOptions` (`certificateSubjectName`/`certificateSha1` dallo store Windows) |
| Firma in CI | Sì (credenziali Entra ID in variabili d'ambiente) | Di solito solo locale (login con OTP sul telefono) |

**Raccomandazione:** come persona fisica in Italia → certificato OV/IV con chiave RSA in cloud HSM (es. Certum o SSL.com). Azure solo se in futuro si opera come organizzazione (da verificare se una ditta individuale con P.IVA è accettata come "organizzazione": non confermato).

**Implementato (gratis):**
- `signing/ov.yml` e `signing/azure.yml`: estendono `electron-builder.yml` (fuse, file, target identici), `forceCodeSigning: true` (il build fallisce invece di produrre exe non firmati). Verificato: `npm run dist:ov` senza certificato si ferma con "Cannot find certificate" e non scrive exe.
- Script `npm run dist:ov`, `npm run dist:azure`, `npm run verify:signature` (`scripts/verify-signature.ps1`: fallisce se un exe in `dist/` non ha firma `Valid` con timestamp; oggi segnala correttamente gli exe self-signed come `UnknownError`).
- Test `src/main/signing-config.test.ts`: le config firmate passano la validazione di electron-builder e mantengono le protezioni della base.
- ADR 006.

**Strade gratuite (budget zero, 2026-11-20):**
1. **Microsoft Store (scelta definitiva il 2026-11-20 dopo il rifiuto di SignPath, implementata).** Registrazione sviluppatore individuale gratuita (identità con documento e selfie). Il pacchetto MSIX viene firmato da Microsoft: niente "Autore sconosciuto", niente blocco Smart App Control, aggiornamenti automatici, repo resta privato. Limite: vale solo per chi installa dallo Store; exe setup/portable distribuiti fuori dallo Store restano non firmati.
   - `signing/store.yml` + `npm run dist:store` → `dist/learnaing-<versione>-store.appx` (build verificata, fuse letti dall'exe: identici alla base).
   - Bug di electron-builder trovato: il nome dell'eseguibile non è escapato nel manifest AppX, la `&` del productName lo rendeva invalido (`0x80080204`). Risolto prima con `executableName`, poi reso superfluo dal nuovo nome senza `&` (il test impedisce di reintrodurre caratteri non sicuri).
   - Installazione, avvio, database, persistenza e disinstallazione: **verificati in CI** (vedi "Verifica pacchetto Microsoft Store"). Non eseguito il Windows App Certification Kit (non installato): lo verificherà la certificazione dello Store.
   - Passaggi: account su https://partner.microsoft.com (tipo Individual) → riserva il nome dell'app → copia da "Identità app" `Package/Identity/Name`, `Publisher` e `PublisherDisplayName` in `signing/store.yml` (**fatto il 2026-11-20**) → `npm run dist:store` → carica l'appx con privacy policy (obbligatoria: l'app contatta provider AI) e screenshot. Prima dell'invio: versione ≥ 1.0.0 (vedi "Problemi aperti"). Icone: fatte.
   - Dati in MSIX: `learnaing.db` finisce in `%LOCALAPPDATA%\Packages\<famiglia pacchetto>\LocalCache\Roaming\LearnAIng` ed è cancellato alla disinstallazione (verificato in CI). Restano da fare l'avviso all'utente e l'export.
   - Rischio: con il solo provider `echo` la certificazione può rifiutare l'app per mancanza di funzionalità; inviarla dopo la Fase 2. Account e prenotazione del nome si possono fare subito.
2. **SignPath Foundation: richiesta rifiutata (2026-11-20).** Avrebbe comunque mostrato "SignPath Foundation" come editore, non l'autore. Alternativa simile valutata e scartata: OSSign (gratis, ma editore "Cloudyne Systems", binario costruito nel loro repo, candidature sospese a settembre 2026 secondo un progetto terzo). Repo resta pubblico con licenza MIT.
3. **Senza firma:** l'avviso resta. Mitigazioni gratuite: per i propri PC copiare l'exe senza scaricarlo dal browser (niente Mark of the Web, niente SmartScreen; Smart App Control blocca comunque), oppure inviare l'exe a Microsoft (https://www.microsoft.com/wdsi/filesubmission) per la reputazione, da rifare a ogni versione.
- Nota: la prima prova di `dist:store` (target concatenati) ha rigenerato anche setup e portable in `dist/` **non firmati**: gli hash della build testata in VM, riportati sopra, non corrispondono più ai file presenti.

**SignPath, preparazione (2026-11-20):** aggiunti `README.md`, `PRIVACY.md`, `CODE_SIGNING_POLICY.md` (in inglese, per i revisori SignPath; rimosso dopo il rifiuto) e il workflow `.github/workflows/release.yml`: un tag `v*` esegue lint, test, E2E, build su runner pulito e pubblica una pre-release con `SHA256SUMS.txt`. Le release si costruiscono solo in CI.
- **Build NSIS locale bloccata da Smart App Control** (2026-11-20): electron-builder esegue l'installer non firmato appena generato per estrarre l'uninstaller → `spawn UNKNOWN`, CodeIntegrity evento 3077 su `dist/learnaing-0.0.0-setup.exe`. Le build precedenti passavano per reputazione cloud degli hash. Locale funzionano ancora `npm run test:e2e` e `npm run dist:store`; setup/portable solo in CI (o con exe firmato).
- MFA su GitHub resta consigliata (non più un requisito).

**Passaggi quando si acquista (OV/IV):**
1. Scegliere la CA, chiedere certificato **RSA** con firma in cloud o token; completare la validazione.
2. Installare lo strumento del fornitore (es. SimplySign Desktop) ed effettuare il login: il certificato compare in `Cert:\CurrentUser\My`.
3. In `signing/ov.yml` sostituire `REPLACE_WITH_CERTIFICATE_CN` con il CN del certificato.
4. `$env:ELECTRON_BUILDER_DISABLE_BUILD_CACHE='true'; npm run dist:ov; npm run verify:signature`.
5. Provare l'exe su un PC pulito: deve mostrare l'editore verificato; l'avviso SmartScreen può restare per le prime versioni.

**Passaggi per Azure (solo organizzazione):** account Azure a pagamento → risorsa Artifact Signing (es. West Europe) → validazione identità → profilo certificato Public Trust → app registration con ruolo "Artifact Signing Certificate Profile Signer" → compilare `signing/azure.yml` → `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` nell'ambiente → `npm run dist:azure; npm run verify:signature`. `dist:azure` non è stato eseguito (scaricherebbe il modulo da PSGallery senza account).

## Security review Fase 0 (2026-11-20)
Revisione manuale di tutto il codice (la skill `security-review` analizza solo diff verso `origin`, qui vuoto).
- **Corretto**: l'exe impacchettato accettava `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS` e `--inspect` (runtime Node firmato riutilizzabile). Aggiunti gli Electron fuses in `electron-builder.yml`; verificato che `ELECTRON_RUN_AS_NODE` non esegue più codice.
- **Corretto**: action della CI fissate per SHA.
- **Rinviato (Fase 7)**: `grantFileProtocolExtraPrivileges` resta attivo perché il renderer è caricato da `file://`; disattivarlo quando si passa al protocollo custom.
- **Nota**: `will-navigate` copre solo il frame principale; oggi la CSP `frame-src 'none'` vieta gli iframe. Con le mini-app (Fase 7) gestire anche `will-frame-navigate`.
- Nessun problema in IPC (`handle()`), preload, permessi, apertura link esterni.

## Verifiche extra (2026-11-20)
- Modalità dev: app aperta con Playwright contro il dev server, versione via IPC visibile, CSS applicato, zero errori in console.

## Repository
- https://github.com/ilgrandeg1anfi1-hue/LearnAIng (**pubblico** dal 2026-11-20, licenza MIT), `main` + tag `v0.0.0-fase0`. Rinominato da `ai-research-learning` (GitHub reindirizza il vecchio URL).
- Prima della pubblicazione: gitleaks su tutta la cronologia e sui file (nessun segreto); email dei commit riscritta in `emailprogrammare@gmail.com` (cronologia e tag riscritti, push forzato). Email impostata nella config git locale del repo.
- Esecuzioni CI dei commit originali cancellate (rimandavano ai commit con la vecchia email). Anche così GitHub può conservare i vecchi commit raggiungibili per SHA esatto: per rimuoverli del tutto serve una richiesta al supporto GitHub.
- CI sul push forzato: `check` verde, `secrets` fallito perché la gitleaks-action scansiona `<primo commit>^..HEAD` e il primo commit del push era la radice (`3434a81^` non esiste). Nessun segreto: scansione completa locale pulita. Si risolve da sola ai push normali.
