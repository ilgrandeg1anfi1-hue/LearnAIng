# Microsoft Store — materiali per l'invio

Testi pronti da incollare in Partner Center (https://partner.microsoft.com → App e giochi → LearnAIng). Identità del pacchetto in `signing/store.yml`; pacchetto da caricare: `dist/learnaing-<versione>-store.appx` (`npm run dist:store`). Screenshot in `docs/store/screenshots/` (`SCREENSHOTS=1 npx playwright test store-screenshots`).

Ogni affermazione qui sotto descrive solo ciò che l'app fa davvero (vedi README e PRIVACY). Non aggiungere certificazioni, garanzie o funzioni che non esistono.

## Passi per l'invio (solo il proprietario dell'account)
1. Rendi pubblica l'informativa aggiornata: `git push origin fase8` e unisci in `main` (l'URL della privacy punta a `main/PRIVACY.md`; oggi `main` ha la versione del 20/11, senza Gemini né SearXNG).
2. Partner Center → App e giochi → LearnAIng → **Avvia l'invio**.
3. **Prezzi e disponibilità**: mercati, prezzo (suggerito: gratuito), visibilità.
4. **Proprietà**: categoria, URL privacy, sito, supporto (sotto).
5. **Classificazioni per età**: questionario IARC (sotto i fatti utili; le risposte sono una tua dichiarazione).
6. **Pacchetti**: carica `dist/learnaing-1.1.0-store.appx` e attendi "Convalidato".
7. **Elenchi dello Store**: italiano e inglese, testi e screenshot sotto.
8. **Opzioni di invio**: giustificazione di `runFullTrust` e note per la certificazione (sotto); indica l'uso di AI generativa se il modulo lo chiede.
9. **Invia per la certificazione**.

## Proprietà
- **Categoria**: Istruzione (Education). Alternativa: Produttività.
- **URL dell'informativa sulla privacy**: `https://github.com/ilgrandeg1anfi1-hue/LearnAIng/blob/main/PRIVACY.md` (obbligatoria: l'app invia dati ai provider AI e ai motori di ricerca scelti dall'utente). **Il file su `main` deve essere quello aggiornato**: oggi `main` ha una versione vecchia, va unito/pushato il branch di rilascio prima dell'invio.
- **Sito web**: `https://github.com/ilgrandeg1anfi1-hue/LearnAIng`
- **Contatto per il supporto**: `https://github.com/ilgrandeg1anfi1-hue/LearnAIng/issues`
- **Requisiti di sistema**: Windows 10 versione 1809 o successiva, x64. Connessione Internet per i provider cloud e la ricerca web (i modelli locali come Ollama funzionano anche senza).
- **Dichiarazioni**: non spuntare "testata per le linee guida di accessibilità" (non è stato fatto un audit formale).

## AI generativa (policy 11.16)
La policy 11.16 "Live Generative AI Content" (Microsoft Store Policies v7.20) chiede: dichiararlo nei metadati (fatto nelle descrizioni sotto), indicarlo in Partner Center durante l'invio (**da fare a mano**: casella/nota sull'AI generativa nella pagina dell'invio, se presente, e in "Note per la certificazione"), contenuti conformi alle policy, e un modo per segnalare contenuti inappropriati allo sviluppatore: **"Segnala contenuto" sotto ogni risposta** (dalla 1.1.0) apre una issue su GitHub.

## Capacità con restrizioni (`runFullTrust`)
Testo per il campo "Why do you need the runFullTrust capability?":

> LearnAIng is a desktop (Win32) application built with Electron and packaged as MSIX with the Desktop Bridge. runFullTrust is required for every Electron app: the app runs as a full-trust desktop process. It also starts a bundled, local-only search service (SearXNG with its own embedded Python, listening on 127.0.0.1 only) that is shipped inside the package. The app does not install drivers or services, does not modify system settings and stores its data only in its own app data folder.

## Note per la certificazione (Notes for certification)
> LearnAIng needs an AI model to answer. It does not include one and does not ship any API key. To test it:
> 1. Option A (no account): install Ollama (https://ollama.com), run `ollama pull qwen2.5:3b`, then in LearnAIng open Settings → "Find local servers" → enable the model.
> 2. Option B: Settings → Add provider → choose "Google Gemini" (or OpenAI/OpenRouter) and paste an API key.
> Web search works without configuration: the app starts a local search service bundled in the package (127.0.0.1 only).
> The first start of the search service can take up to ~20 seconds.
> Answers are generated live by the AI model the user configures (generative AI). Every answer has a "Report content" link (Segnala contenuto) that opens a report to the developer on GitHub.

Se vuoi far provare l'app ai tester con un modello cloud, aggiungi qui una chiave di prova a basso limite (es. Gemini, livello gratuito) e revocala dopo la certificazione. **Decisione tua: nessuna chiave è stata inserita.**

## Classificazione per età (questionario IARC)
Va compilato da te in Partner Center (è una dichiarazione legale). Fatti utili per le risposte:
- Nessuna interazione tra utenti, nessuna chat con altre persone, nessuna condivisione della posizione, nessun acquisto in-app, nessuna pubblicità.
- L'app mostra testo generato da modelli AI scelti dall'utente e risultati/estratti di pagine web pubbliche (accesso web non filtrato tramite i motori di ricerca). I link si aprono nel browser solo dopo conferma.
- Non contiene di suo violenza, sesso, gioco d'azzardo o droghe; non può però garantire cosa generi un modello o cosa contenga una pagina web.

## Prezzo e disponibilità
Decisione tua. Suggerito: gratuito, tutti i mercati, visibilità pubblica.

## Listing — Italiano (it-IT)

**Nome**: LearnAIng

**Descrizione breve**
Ricerca approfondita con citazioni verificate e lezioni interattive. Usa i modelli AI che scegli tu (anche locali) e tiene i dati sul tuo PC.

**Descrizione**
LearnAIng è un'app per studiare e fare ricerca con l'intelligenza artificiale, pensata per capire davvero un argomento invece di ricevere solo una risposta.

Risponde come un tutor, cerca sul web e nei tuoi documenti, controlla che ogni citazione compaia davvero nella fonte e trasforma gli argomenti in percorsi di studio e lezioni interattive.

• Modalità per ogni esigenza: Automatica sceglie da sola; Chat risponde subito; Ricerca legge alcune pagine e cita le fonti; Ricerca profonda esplora più prospettive; Conoscenza Ultra ripete ricerca e verifica entro il budget che scegli (iterazioni, fonti, token, costo, tempo).
• Citazioni controllate: dopo ogni ricerca le affermazioni sono classificate (fatto, ipotesi, incerto) e collegate al passaggio della fonte; le contraddizioni tra fonti vengono segnalate.
• I tuoi documenti: allega PDF, DOCX, HTML, Markdown o testo; le risposte citano il passaggio usato.
• Percorsi di studio: un obiettivo diventa capitoli e argomenti, con appunti, stato di avanzamento e valutazione.
• Lezioni interattive: spiegazioni, grafici, quiz con spiegazione dell'errore e piccole simulazioni eseguite in isolamento; la difficoltà si adatta ai tuoi risultati.
• Ricerca web inclusa: il motore di metaricerca SearXNG è incluso e gira solo sul tuo PC, senza configurazione.
• Scegli tu il modello: OpenAI, Anthropic, Google Gemini, OpenRouter, qualsiasi servizio compatibile con OpenAI, oppure modelli locali con Ollama o LM Studio.
• Dati sul tuo PC: chat, documenti e lezioni restano in un database locale; nessun account, nessuna telemetria. Le chiavi API sono cifrate con il tuo account Windows. Esportazione e importazione dei dati in un file.

Serve un modello AI: una chiave API di un provider (a pagamento o gratuita, secondo il provider) oppure un modello locale gratuito con Ollama o LM Studio. Le risposte sono generate in tempo reale da modelli di intelligenza artificiale generativa e possono contenere errori: controlla le fonti citate. Con "Segnala contenuto", sotto ogni risposta, puoi segnalare allo sviluppatore un contenuto inappropriato.

**Novità di questa versione**
Google Gemini come provider; motore di ricerca SearXNG integrato, senza installazioni; "Segnala contenuto" sotto ogni risposta; correzioni di affidabilità e sicurezza.

**Funzionalità (una per riga)**
- Ricerca web con citazioni controllate sulla fonte
- Classificazione delle affermazioni e segnalazione delle contraddizioni
- Domande sui tuoi PDF, DOCX e documenti di testo
- Percorsi di studio con valutazione e appunti
- Lezioni interattive con quiz, grafici e simulazioni
- Conoscenza Ultra: ricerca iterativa con budget
- Modelli cloud o locali (Ollama, LM Studio)
- Ricerca web inclusa, solo sul tuo PC
- Nessun account e nessuna telemetria
- Esportazione e importazione dei dati

**Parole chiave (max 7)**: ricerca, studio, AI, lezioni, citazioni, Ollama, apprendimento

**Copyright**: © 2026 ilgrandeg1anfi1. Licenza MIT; componenti di terze parti con le proprie licenze (SearXNG AGPL-3.0, Python PSF), elenco in `resources/searxng/THIRD-PARTY-NOTICES.txt`.

## Listing — English (en-US)

**Name**: LearnAIng

**Short description**
Deep research with checked citations and interactive lessons. Works with the AI models you choose, local ones included, and keeps your data on your PC.

**Description**
LearnAIng is an app for studying and researching with AI, built to help you actually understand a topic rather than just get an answer.

It answers like a tutor, searches the web and your documents, checks that every citation really appears in its source, and turns topics into study courses and interactive lessons.

• A mode for every need: Auto decides by itself; Chat answers at once; Research reads a few pages and cites them; Deep research explores several angles; Conoscenza Ultra repeats research and verification within the budget you set (iterations, sources, tokens, cost, time).
• Checked citations: after every research, claims are classified (fact, hypothesis, uncertain) and linked to the passage in the source; contradictions between sources are flagged.
• Your documents: attach PDF, DOCX, HTML, Markdown or text files; answers cite the passage they used.
• Study courses: a goal becomes chapters and topics, with notes, progress and an assessment.
• Interactive lessons: explanations, charts, quizzes that explain your mistakes and small simulations run in isolation; difficulty adapts to your results.
• Web search included: the SearXNG metasearch engine is built in and runs only on your PC, with no setup.
• You choose the model: OpenAI, Anthropic, Google Gemini, OpenRouter, any OpenAI-compatible service, or local models with Ollama or LM Studio.
• Your data stays on your PC: chats, documents and lessons are kept in a local database; no account, no telemetry. API keys are encrypted with your Windows account. Export and import your data to a file.

You need an AI model: an API key from a provider (paid or free, depending on the provider) or a free local model with Ollama or LM Studio. Answers are generated live by generative AI models and can contain mistakes: check the cited sources. "Report content", under every answer, lets you report inappropriate content to the developer. The interface is in Italian and English.

**What's new in this version**
Google Gemini as a provider; built-in SearXNG search engine, nothing to install; "Report content" under every answer; reliability and security fixes.

**Product features**
- Web research with citations checked against the source
- Claims classified, contradictions between sources flagged
- Ask questions about your PDF, DOCX and text documents
- Study courses with assessment and notes
- Interactive lessons with quizzes, charts and simulations
- Conoscenza Ultra: iterative research within a budget
- Cloud or local models (Ollama, LM Studio)
- Built-in web search, running only on your PC
- No account, no telemetry
- Data export and import

**Search terms (max 7)**: research, study, AI, lessons, citations, Ollama, learning

**Copyright**: © 2026 ilgrandeg1anfi1. MIT License; third-party components under their own licenses (SearXNG AGPL-3.0, Python PSF), listed in `resources/searxng/THIRD-PARTY-NOTICES.txt`.

## Screenshot (`docs/store/screenshots/`, 2000×1125 PNG)
Contenuti dimostrativi scritti a mano e controllati (fisica e matematica corrette), risposte servite da un modello finto: l'interfaccia è quella reale. Rigenerarli: `npm run build; $env:SCREENSHOTS='1'; npx playwright test store-screenshots --project=openai-compatible`.

| File | Didascalia IT | Caption EN |
|---|---|---|
| `01-chat-grafico.png` | Spiegazioni con formule e grafici interattivi | Explanations with formulas and interactive charts |
| `02-esercizio-scuro.png` | Esercizi con correzione e soluzione, anche in tema scuro | Exercises with feedback and worked solutions, dark theme too |
| `03-lezione-quiz.png` | Lezioni interattive: il quiz spiega perché una risposta è sbagliata | Interactive lessons: quizzes explain why an answer is wrong |
| `04-lezione-simulazione.png` | Simulazioni generate ed eseguite in isolamento | Generated simulations, run in isolation |
| `05-impostazioni.png` | Modelli locali o cloud, scelti da te | Local or cloud models, your choice |
| `06-percorso.png` | Percorsi di studio con capitoli e progressi | Study courses with chapters and progress |
| `07-conoscenza-ultra.png` | Conoscenza Ultra: ricerca iterativa entro un budget | Conoscenza Ultra: iterative research within a budget |

Nessuno screenshot mostra la Ricerca con fonti web: andrebbe fatto con un modello e un web reali (le fonti finte mostrerebbero indirizzi 127.0.0.1).
