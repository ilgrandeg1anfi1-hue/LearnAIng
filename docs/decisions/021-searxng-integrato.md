# ADR 021 — SearXNG integrato nell'app

Data: 2026-11-24. Stato: accettato.

## Contesto
Ricerca, Ricerca profonda e Conoscenza Ultra richiedevano un motore configurato a mano: SearXNG avviato dall'utente (di solito con Docker) oppure una chiave Brave. Il modulo di Impostazioni proponeva `http://127.0.0.1:8888`, un indirizzo dove sulla maggior parte dei PC non c'è nessun server. Il risultato era l'errore "Impossibile contattare il motore di ricerca (… ECONNREFUSED 127.0.0.1:8888)".

Vincoli fissati dall'utente:
- l'app deve funzionare su un Windows pulito, senza Docker, WSL, Python o SearXNG installati;
- nessun passaggio manuale da parte dell'utente;
- niente Brave API come soluzione (il motore integrato non la usa; resta solo un'alternativa facoltativa in Impostazioni, con la chiave dell'utente);
- compatibilità con il packaging attuale (NSIS, portable, MSIX per lo Store).

## Alternative valutate
| Opzione | Esito |
|---|---|
| Docker o WSL come dipendenza | Esclusa dai vincoli: richiede installazione, riavvii e privilegi di amministratore. |
| SearXNG congelato con PyInstaller o Nuitka | Esclusa. Toolchain di build in più, `.exe` auto-estraenti spesso segnalati dagli antivirus, e i moduli dei motori si caricano per nome (import dinamici) e vanno elencati a mano. |
| Motore riscritto in TypeScript (scraping diretto) | Esclusa. Non è SearXNG, andrebbe mantenuto a ogni modifica dei siti e romperebbe il principio "niente scraping nel nostro codice". |
| Istanze SearXNG pubbliche | Esclusa. Quasi tutte disattivano il formato JSON e hanno limiti di frequenza; le query dell'utente finirebbero a terzi sconosciuti. |
| **Python embeddable ufficiale + SearXNG + wheel Windows, avviato dall'app** | **Scelta.** Verificata su questa macchina con Smart App Control attivo: avvio in 2–5 s, ricerche JSON reali. |

## Decisione
- **Contenuto del bundle** (`vendor/searxng/` → `resources/searxng/` con `extraResources`, fuori dall'asar). È costruito da `scripts/searxng/fetch.mjs` (`npm run searxng`, già incluso negli script `dist*` e nei workflow `release` e `portable`) e contiene:
  - il pacchetto embeddable di Python 3.14 (python.org);
  - SearXNG a un commit fissato (solo `searx/` e `LICENSE`);
  - 36 wheel `win_amd64` fissate con hash in `scripts/searxng/requirements.lock` (`pip --require-hashes`);
  - `THIRD-PARTY-NOTICES.txt`.

  Python e SearXNG vengono scaricati con SHA-256 verificato. Sulla macchina di build Python serve solo per far girare pip.
- **Sorgenti di SearXNG non modificati.** Il file `._pth` di Python fissa i percorsi di import. In più ci sono tre file:
  - `launcher/pwd.py`, un modulo vuoto: `searx.valkeydb` importa `pwd`, che esiste solo su Unix, ma lo usa solo se Valkey è configurato, e non lo è mai;
  - il lanciatore `launcher/learnaing_searxng.py`;
  - `searx/version_frozen.py`, generato con il meccanismo di SearXNG stesso per le copie fuori da git (evita che lanci `git` a ogni avvio).
- **Configurazione** (`settings.yml`):
  - formato JSON attivo;
  - limiter e Valkey spenti, nessuna istanza pubblica, niente proxy delle immagini;
  - `contact_url` impostato alla pagina del progetto, perché i motori Wikimedia non partono senza.

  La chiave segreta arriva dalle variabili d'ambiente a ogni avvio (casuale); indirizzo e porta li sceglie il lanciatore: solo `127.0.0.1`, porta libera assegnata dal sistema e annunciata su stdout. Le cache di SearXNG vanno in `<dati>/searxng`.
- **Ciclo di vita** (`src/main/searxng.ts`):
  - avvio anticipato all'apertura dell'app (o quando si sceglie il motore integrato), pronto quando `/healthz` risponde, entro 60 s;
  - un solo avvio anche con più richieste insieme;
  - se una ricerca trova il server morto o bloccato (errore di rete), il server viene ucciso, riavviato e la ricerca riprovata una volta;
  - arresto su `will-quit`;
  - se l'app va in crash, il lanciatore se ne accorge perché stdin si chiude ed esce da solo: nessun processo orfano.

  Un avvio fallito diventa `SearchError('local')`, con un messaggio tradotto e l'ultima riga di stderr. Le righe di richiesta, che contengono le query, restano in memoria e non vengono mai mostrate né scritte. Dopo un avvio fallito, per 30 s le ricerche falliscono subito con lo stesso errore (le query di una Ricerca profonda non aspettano 60 s ciascuna); "Interrompi" non aspetta un avvio in corso (aggiunto il 2026-11-26).
  - **Cache su disco senza query** (2026-11-26): i motori che usano la query in chiaro come chiave della cache SQLite di SearXNG (`europepmc`, `duckduckgo web`, `metacrawler`, `zoo search`) sono tolti in `settings.yml` (`use_default_settings.engines.remove`), quindi non sono raggiungibili nemmeno con un `!bang`. La cache contiene solo cookie e token dei motori e viene svuotata a ogni avvio (il segreto cambia). Da ricontrollare a ogni aggiornamento di SearXNG (`grep CACHE.set` nei motori).
- **Scelta del motore.** "Nessun motore salvato" significa SearXNG integrato, l'opzione predefinita in Impostazioni → Ricerca web. Un SearXNG dell'utente resta possibile. La migrazione 14 non cambia nulla (le build di prova cancellavano il vecchio indirizzo precompilato, ma può essere il SearXNG dell'utente): un motore salvato su `127.0.0.1:8888` o `localhost:8888` resta, e se non risponde l'app lo spiega e indica "SearXNG integrato" (`isOldSearxngDefault`). Senza bundle (sviluppo senza `npm run searxng`) il comportamento resta quello di prima: errore "nessun motore". Non impacchettata, l'app usa `vendor/searxng` oppure `LEARNAING_SEARXNG_DIR`. `playwright.config.ts` lo fa puntare a una cartella inesistente, così gli E2E non toccano mai il web reale; fa eccezione solo `e2e/searxng.local.spec.ts`.
- **Aggiornamenti.** SearXNG si aggiorna insieme all'app. Niente download di codice a runtime: sarebbe un rischio di supply chain, e il pacchetto MSIX è comunque in sola lettura. Procedura:
  1. cambia `SEARXNG.commit` (e se serve `PYTHON.version`) in `fetch.mjs`, con un hash qualsiasi;
  2. `npm run searxng`: fallisce mostrando l'hash vero, da copiare nel file;
  3. `node scripts/searxng/fetch.mjs --lock`;
  4. `npm run searxng && npx vitest run src/main/searxng.test.ts`;
  5. `SEARXNG_LIVE=1 npx playwright test searxng` (prova sul web reale).

## Limiti tecnici
- **Dimensioni.** Bundle di 118 MB su disco; l'exe portable passa da 150 a 192 MB. Il portable estrae tutto in `%TEMP%` a ogni avvio, quindi parte un po' più lento.
- **Server HTTP.** È quello integrato di Flask/Werkzeug, multi-thread: adatto a un solo utente locale, non a essere esposto. Granian, il server di produzione di SearXNG, è stato escluso: un binario in più per nessun beneficio con un solo utente.
- **Accesso locale.** Altri processi dello stesso utente o PC possono interrogare il server su loopback, se trovano la porta. Possono solo fare ricerche web: nessun dato di LearnAIng passa da lì.
- **Siti che cambiano.** I motori di SearXNG fanno scraping dei siti (Google, DuckDuckGo, Bing…), che a volte cambiano o mostrano CAPTCHA. Allora alcuni motori non rispondono finché non esce una versione nuova dell'app con SearXNG aggiornato.
- **Firma e antivirus.**
  - Le `.pyd`/`.dll` delle wheel non sono firmate. Smart App Control le ha accettate su questa macchina, ma su altre la reputazione può cambiare.
  - Con la firma del codice, electron-builder firma anche `python.exe`/`pythonw.exe` (già firmati dalla PSF). Valutare `signExts` per le `.pyd`.
- **Non verificati.**
  - Proxy di sistema: SearXNG usa solo `outgoing.proxies` o le variabili d'ambiente, non il proxy di Windows.
  - Windows su ARM64: il Python è amd64, quindi gira in emulazione.
  - Installazione MSIX con il bundle: il workflow `msix.yml` lo costruisce, ma non è stato provato.
- **Import.** Un vecchio export che contiene `127.0.0.1:8888` lo reimporta (la migrazione 14 non lo tocca); se non risponde, l'app lo spiega come per un aggiornamento. Basta scegliere "SearXNG integrato".

## Note legali (da far verificare prima della pubblicazione sullo Store)
- **SearXNG è AGPL-3.0-or-later.** La ridistribuzione è ammessa. LearnAIng (MIT) non ne diventa un'opera derivata: SearXNG gira come programma separato e comunica solo via HTTP (aggregazione). Gli obblighi sono rispettati così:
  - il testo della licenza è incluso (`searxng/LICENSE`);
  - il sorgente completo e non modificato è incluso nel bundle, con il link al commit upstream in `THIRD-PARTY-NOTICES.txt`;
  - i file aggiunti sono separati e documentati qui.

  L'obbligo di rete (§13) riguarda solo chi usa il server, cioè l'utente locale, che ha già il sorgente.
- **Altri componenti.** Python è PSF-2.0. Le wheel hanno licenze permissive (MIT, BSD, Apache-2.0, ISC, PSF), tranne certifi (MPL-2.0), ridistribuito senza modifiche. Licenze e testi sono in `site-packages/*.dist-info/` ed elencati in `THIRD-PARTY-NOTICES.txt`.
- **Termini di servizio dei motori.** Alcuni motori interrogati da SearXNG (per esempio Google) vietano nei loro termini l'accesso automatico. Le query partono dall'IP dell'utente, con il volume di una persona. È lo stesso rischio di chi usa SearXNG da sé: va dichiarato in PRIVACY.md e, se serve, ridotto limitando i motori a quelli con API pubbliche (Wikipedia, Wikidata…).
- **Wikimedia.** `contact_url` è l'URL pubblico del progetto (politica User-Agent di Wikimedia), non un dato dell'utente.
