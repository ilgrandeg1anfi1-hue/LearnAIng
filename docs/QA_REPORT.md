# QA Report — Fase 7.5 (Massive Testing & Multi-Agent QA)

Data: 2026-11-23. Branch `fase7.5`, base `469a1d8` (Fase 7, 0.9.0). Ambiente: Windows 11 Pro 26300, Node 24.22.1, Electron 45.4.1.
Tutti i test sono stati eseguiti con provider **mock** (server OpenAI-compatibili finti su `127.0.0.1`) e cartelle dati isolate (`LEARNAING_DATA_DIR` temporanee). Nessun provider reale, nessuna rete esterna, nessun dato reale.

## 1. Esito in breve
- **Problemi critici e alti: 7 trovati, 7 corretti**, ognuno con test di regressione che fallisce sul codice precedente e passa ora.
- Corretti anche 20 problemi medi e 6 bassi (33 segnalazioni, 29 problemi distinti).
- Restano aperti **0 critici, 0 alti**, 15 medi e 51 bassi (sezione 6).
- Verifica finale verde: `npm run lint`; `npm test` **528 passati**; `npm run test:e2e` **29 passati, 3 saltati**; `npm run dist:local` → `learnaing-0.9.0-portable.exe`.

## 2. Subagenti usati
Un workflow (`wf_0859219c-da8`) con **121 agenti Claude Haiku**, circa 9,8 M token, circa 25 minuti:
- **15 tester**, uno per area: architettura, UI/UX, chat e contesto, web search e fonti, Verification Engine, Conoscenza Ultra e budget, formule matematiche, Universal Response Engine (formattazione e intenti), lezioni e mini-app, sicurezza e iframe, database e persistenza, router/provider/errori, portable ed export, performance, stress.
- **106 verificatori**, uno per segnalazione: ognuno doveva riprodurre il problema in modo indipendente e cercare di confutarlo.
- Regola: gli agenti scrivevano solo sonde in `src/__qa__/<area>/` e `e2e/__qa__/<area>/`, senza toccare il codice dell'app. Le correzioni le ha fatte solo l'agente principale.

Esito della verifica:
- 106 segnalazioni ricevute: 4 confutate, 3 già note.
- **99 confermate**, con file e riga, passi di riproduzione, comportamento atteso e osservato, correzione proposta e test.
- Dopo la deduplica restano **93 problemi distinti**. Doppioni:
  - `ticks()` segnalato 3 volte;
  - espressione oltre 200 caratteri, oltre 1000 punti e numeri malformati, 2 volte ciascuno.

L'agente principale ha riletto il codice di **tutte** le segnalazioni critiche e alte e le ha riprodotte. Per ogni correzione:
- ha scritto il test di regressione;
- ha controllato che fallisca sul codice vecchio (`git stash` delle sole correzioni) e passi su quello nuovo.

Severità delle 99 segnalazioni (stima dei verificatori, poi rivista):

| Severità | Segnalazioni | Corrette | Aperte |
|---|---|---|---|
| Critica | 1 | 1 | 0 |
| Alta | 6 | 6 | 0 |
| Media | 35 | 20 | 15 |
| Bassa | 57 | 6 | 51 |

Il ciclo infinito di `ticks()` era classificato come media dai verificatori. Qui è trattato come **alto**, perché blocca il renderer (si esaurisce l'heap) con un grafico generato dal modello.

## 3. Test eseguiti

| Suite | Prima (Fase 7) | Dopo (Fase 7.5) | Tempo |
|---|---|---|---|
| `npm run lint` (tsc + ESLint) | verde | verde | — |
| `npm test` (Vitest) | 504 passati | **528 passati**, 0 falliti (23 file) | 25 s |
| `npm run test:e2e` (Playwright, Electron) | 25 passati, 3 saltati | **29 passati, 3 saltati**, 0 falliti | 32 s |
| `npm run dist:local` | verde | verde (`learnaing-0.9.0-portable.exe`, 150 MB) | 46 s |

I 3 E2E saltati sono le prove manuali `*.local.spec.ts`, che richiedono modelli reali per scelta.

Nuovi test di regressione:
- **Unit:** `ultra.test.ts` (4), `blocks.test.ts` (6), `verify.test.ts` (3), `providers.test.ts` (2), `research.test.ts` (3), `learn.test.ts` (2), `reply.test.ts` (1), `math.test.ts` (1), `Evidence.test.tsx` (2, nuovo).
- **E2E:** `e2e/provider-errors.spec.ts` (3) per il 400 che non disabilita il modello e lo stream senza `[DONE]`; `e2e/confirm-contrast.spec.ts` (1) per il contrasto della conferma di eliminazione nei due temi. Entrambi sono stati promossi dalle sonde degli agenti.

### Sonde degli agenti (non fanno parte della suite)
Sono test di caratterizzazione: molti asseriscono il comportamento corretto e falliscono di proposito finché il difetto resta, altri fotografano il comportamento vecchio. Sono state archiviate fuori dal progetto e rimosse, perché rompono `tsc` (chiamano API vecchie) e contengono test che falliscono di proposito.
- **Unit, dopo le correzioni:**
  - 1479 test: 1232 passati, 243 falliti, 4 saltati; 70 s.
  - I falliti corrispondono a problemi ancora aperti (sezione 6), oppure a sonde che descrivono il comportamento vecchio, ora cambiato (es. "reproduces QA-U01", "stop complete with an open gap").
  - Nessun fallimento indica una regressione introdotta dalle correzioni.
- **E2E, dopo le correzioni:**
  - 86 test: 69 passati, 17 falliti; 87 s.
  - I 17 falliti sono, per tipo:
    - problemi aperti: focus dell'error bar, provider duplicato, annuncio dopo il cambio lingua, cronologia durante la risposta, messaggi IPC grezzi, `<style>`, esercizio malformato, contatori delle lezioni, flag del modello fissato, premessa di `portable.spec.ts`;
    - sonde che descrivono il comportamento vecchio del 400;
    - un'asserzione della sonda sullo stream tagliato. Dopo la correzione il testo parziale è sostituito dall'errore; la sonda corretta passa ed è diventata `e2e/provider-errors.spec.ts`.
- **Sicurezza** (agente `sec`), tutto verde salvo i 3 problemi IPv6 bassi aperti:
  - 410 test unit e 42.000 casi generati (fuzz con seed fissi);
  - 166 chiamate IPC ostili, tutte rifiutate, nessun crash;
  - 10 E2E: frame, protocolli, `window.open`, XSS DOM.

## 4. Problemi trovati e corretti

### Critico
| # | Problema | File | Correzione | Test |
|---|---|---|---|---|
| 32 | **Ultra spende oltre il limite di costo** (misurato: 2,09× il limite). Il prezzo della run era congelato all'avvio sui primi 3 modelli; quando quelli fallivano, le chiamate passavano a un modello più caro, non conteggiato al suo prezzo. | `src/shared/ultra.ts` (`priceOf`), `src/main/index.ts:437`, `App.tsx:170` | Il prezzo della run è il massimo tra **tutti** i modelli che Automatico può raggiungere (o il solo modello fissato). | `ultra.test.ts`: con il modello economico in errore, la spesa reale resta entro il limite (scansione dei budget 42.000–42.500). |

### Alti
| # | Problema | File | Correzione | Test |
|---|---|---|---|---|
| 33 | Ultra: un errore del modello dalla 2ª iterazione chiudeva la run come `complete`, senza avviso. | `src/main/ultra.ts` (`iterate`) | Se un'iterazione non porta nulla di nuovo per un errore del modello, una ricerca fallita o un budget, la run si ferma con quell'errore o con quel budget. | `ultra.test.ts` (3 casi) |
| 35 | Ultra: un budget che blocca l'estrazione della 2ª iterazione chiudeva come `complete` con una lacuna aperta. | `src/main/ultra.ts` | Come sopra: si ferma con `BudgetStop`. | `ultra.test.ts` |
| 23 | Verifica: una citazione con indice 0, negativo, oltre 999 o senza testo veniva scartata in silenzio, e l'affermazione risultava verificata. | `src/main/verify.ts` (`quotes`) | Una citazione non controllabile rende l'affermazione non verificata. | `verify.test.ts` |
| 39 | Esercizio a scelta multipla con una riga `>` nella domanda (es. `>>> print(2)`): diventava domanda aperta e mostrava la soluzione. | `src/shared/blocks.ts` (`toExercise`) | Nelle domande a scelta multipla, una riga `>` prima delle opzioni appartiene alla domanda. | `blocks.test.ts` |
| 40 | Espressione di un grafico oltre 200 caratteri tagliata in silenzio: grafico con valori sbagliati. | `src/shared/blocks.ts` (`toChart`) | Un'espressione troppo lunga invalida la funzione invece di essere troncata. | `blocks.test.ts` |
| 87 | Stream OpenAI-compatible chiuso senza `[DONE]` né `finish_reason`: accettato come risposta completa. | `src/main/providers.ts` | Errore `network` ("stream ended before [DONE]"). Un `finish_reason` senza `[DONE]` resta valido. | `providers.test.ts` (2), `e2e/provider-errors.spec.ts` |
| 38/47/98 | `ticks()` non termina con valori vicini a 1e16 (passo sotto la precisione float): il renderer si blocca. | `src/shared/blocks.ts` (`ticks`) | Le tacche si calcolano per indice, con un tetto. | `blocks.test.ts` |

### Medi corretti
- **#88** Un HTTP 400 per una richiesta troppo lunga marcava il modello come guasto e disabilitava Invia in tutte le chat. Ora `request` non è più tra gli errori che marcano il modello; la verifica dei modelli lo marca ancora se rifiuta il prompt fisso. Test: `e2e/provider-errors.spec.ts`.
- **#24 / #27** Verifica con parti separate da `...`:
  - parole sparse unite dai puntini venivano accettate come passaggio copiato; ora ogni parte deve avere almeno 6 caratteri;
  - un salto lungo tra le parti salvava l'intera pagina come passaggio; ora una parte deve stare entro 300 caratteri dalla precedente.
  - Test: `verify.test.ts`.
- **#25** Oltre 4 citazioni, le successive non venivano verificate. Ora sono verificate tutte; tra le 4 mostrate, prima quelle non trovate. Test: `verify.test.ts`.
- **#26** Il riepilogo di verifica non aveva il pulsante se c'erano solo contraddizioni. Corretto in `Evidence.tsx`. Test: `Evidence.test.tsx`.
- **#34** Ultra: un errore di ricerca dalla 2ª iterazione chiudeva come `complete`. Corretto in `ultra.ts`. Test: `ultra.test.ts`.
- **#15** Ricerca profonda: la stessa pagina entrava come due fonti (con `www.` o con parametri di tracciamento: `utm_*`, `fbclid`, `gclid`, `mc_eid`). Test: `research.test.ts`.
- **#18** Pertinenza: la radice di 3 lettere era confrontata come sottostringa ("api" in "capitale"). Ora conta solo a inizio parola. Test: `research.test.ts`. È una correzione **parziale**: una radice resta un prefisso, quindi "gatt" combacia ancora con "gattopardo" (scelta dello stemming).
- **#71** Piano di lezione con `\alpha`, `\sqrt` o `\sum` non raddoppiati: veniva scartato per intero. `parseJson` riprova raddoppiando le barre degli escape non validi. Test: `research.test.ts`, `learn.test.ts`.
- **#69** Quiz di lezione con una riga `>` nella domanda: il validatore saltava le regole su opzioni e risposta giusta. Corretto dalla stessa modifica di #39. Test: `learn.test.ts`.
- **#55** `stripThinking` cancellava tutto dopo un `<think>` letterale nel testo. Ora toglie un blocco non chiuso solo all'inizio. Test: `reply.test.ts`.
- **#41** Un `$$` o `\[` non chiuso inghiottiva i paragrafi successivi. Ora una formula non attraversa una riga vuota. Test: `math.test.ts`.
- **#99** `segments()` lanciava RangeError con blocchi di oltre ~125k righe. Test: `blocks.test.ts`.
- **#95** `listMessages` cresceva in modo quadratico: 1000 messaggi 386–425 ms, 2000 messaggi 1,6–1,9 s nel main process. Ora le righe sono raggruppate una volta sola: 1000 messaggi **13,5 ms**, 2000 messaggi 25,7 ms (rapporto 2000/500 = 4,3, lineare). Misurato con la sonda `perf/storage.test.ts`.
- **#6 / #7** Contrasto della conferma di eliminazione:
  - pulsante Elimina a 2,82:1 nel tema scuro;
  - titolo a 4,18:1 nel tema chiaro.
  - Ora entrambi ≥ 4,5:1. Test: `e2e/confirm-contrast.spec.ts`, che fallisce con il CSS vecchio (4,41:1).
- **#5** Nel corso, Esc e Annulla lasciavano il focus su `BODY`. Ora torna al pulsante che ha aperto il form (`Course.tsx`). Verificato con la sonda E2E `ui/keyboard`; nessun test nella suite.

### Bassi corretti
- **#42 / #62** Numeri malformati (`1.2.3`) accettati in silenzio nelle espressioni.
- **#44** Grafico costante a 1e16 → coordinate NaN.
- **#65** Chiusura di blocco con CRLF non riconosciuta.
- **#63** Doppione di #40.
- **#94** Voce superata in `PROGRESS.md` sull'istanza singola, già risolta con SEC-13.

## 5. Prestazioni e tempi
Misure degli agenti, macchina dell'utente, build di sviluppo:
- **Avvio**
  - Cartella vuota: finestra in 356 ms (2,5 s al primo avvio a freddo), chat visibile in 152 ms.
  - DB grande (200 chat, 5000 messaggi): finestra in 268 ms, lista chat in 223 ms. Main 112 MB, renderer 108 MB a riposo.
- **Database**
  - `addMessage` p50 4,2 ms, p95 9,4 ms; `listChats` (200 chat) 0,3 ms; `openDb` 0,6 ms.
  - FTS con 20.000 chunk: ricerca p50 35–38 ms.
  - Cancellazione con indice da 20 MB: 0,3–0,6 s per l'`optimize` FTS sincrono (#82, aperto, basso).
- **Chat da 1000 messaggi (E2E)**: 1364 ms dal clic ai 1000 articoli prima della correzione. Il tempo di `listMessages` è sceso da circa 400 ms a 13,5 ms; il resto è rendering.
- **Testo**
  - `normalize` su 1 MB: 217 ms.
  - `toEvidence` 40×4 passaggi: 223 ms.
  - `readableText` su 3 MB: 281 ms.
  - `chunk()` su 2 MB: 76 ms.
  - `passages` con domanda incollata di 10 KB su pagina da 2 MB: 1,3–1,5 s (#97, aperto, basso).
- **Formule**: 300 formule in 49–66 ms al primo render. Oltre 500 la cache KaTeX si svuota e ogni frame riconverte tutto (#96, aperto, basso).
- **Web**: i timeout scattano a 15 s, `Stop` ferma la lettura in circa 0,3 s; limite di 3 MiB rispettato al byte.
- **Stress E2E**: 25 messaggi in 3 chat e 4 modalità, 2 Interrompi, 1 riavvio pulito, 1 chiusura brusca. Nessun errore di pagina, nessuna risposta a metà dopo il riavvio. Passi da 43 a 1248 ms.
- **Suite**: unit 25 s, E2E 32 s, build portable 46 s.

## 6. Problemi ancora aperti
Nessuno critico o alto. Restano aperti per scelta: richiedono decisioni di prodotto, prove con modelli reali, oppure riguardano casi rari. Sono riproducibili con le sonde archiviate.

**Medi (15)**
- **Intenti della modalità Automatica** (`src/main/task.ts`, #48–#54, #56, #57): parole con più significati attivano web, grafici, lezioni o profondità sbagliati. Esempi:
  - "prezzo" in un problema di matematica;
  - "traccia" nel senso di abbozzare;
  - "simula" nel senso di fingere;
  - "report" su testi personali;
  - "in detail" in inglese.
  - Sono euristiche a parole chiave (ADR 016): vanno ritarate su domande reali, insieme alla prova dal vivo già prevista per la Fase 4.5.
- **#16** Una risposta di una riga con `\r\n` letterali viene riformattata dall'euristica del doppio escape. Lo stesso vale per un percorso Windows con `\n`.
- ~~**#70**~~ (risolto il 2026-11-26: quiz scartato dal piano, lezioni salvate invariate) Un'opzione sbagliata senza feedback è accettata nel piano. La lezione mostra "Sbagliato" senza spiegazione, mentre l'ADR 019 promette il feedback su ogni opzione sbagliata.
- ~~**#80, #86**~~ (risolti il 2026-11-26: spesa illeggibile = budget esaurito; limiti illeggibili → run `failed`) DB danneggiato a mano:
  - colonna `used` di Ultra illeggibile → budget azzerato;
  - colonna `limits` illeggibile → `openUltraRun` lancia a ogni apertura della chat.
- **#84** Il VACUUM una tantum va perso se la prima apertura si interrompe dopo le migrazioni.
- ~~**#92**~~ (risolto in 1.0.0) `e2e/portable.spec.ts` non prova ciò che dichiara: su un profilo nuovo senza provider, Invio non invia nulla.

**Bassi (51), per area**
- Web (#14, #17, #19–#22):
  - charset dichiarato solo nel `<meta>`;
  - report vuoto con il solo marcatore di analisi;
  - `<…>` tolto dai titoli dei risultati;
  - `Location` non valido;
  - `deflate` grezzo e `Content-Encoding` multiplo.
- Verifica (#28–#31):
  - surrogati spezzati nel contesto;
  - contraddizione con due lati uguali in fonti diverse;
  - affermazioni duplicate;
  - `parseEvidence` permissivo sui dati salvati.
- Ultra (#36, #37): verifica fallita indistinguibile da "nessuna affermazione"; letture già in coda partono dopo l'annullamento.
- Ultra, senza numero di segnalazione: una lacuna la cui ricerca restituisce solo pagine già lette chiude la run come `complete` con la lacuna aperta.
- Formule e grafici (#43, #45, #46/#64):
  - due prezzi con `$` nella stessa frase resi come formula;
  - costo superlineare con molti `\(` non chiusi;
  - serie oltre 1000 punti troncate.
- Risposte (#58–#61, #66–#68):
  - intenti minori;
  - opzioni dopo la riga di soluzione;
  - `<style>` lasciato nel DOM (lo blocca comunque la CSP);
  - messaggio oltre 100.000 caratteri con errore IPC grezzo.
- Lezioni (#72–#77):
  - limiti contati in caratteri invece che in byte;
  - prosa con `<` presa come mini-app;
  - tre backtick dentro il codice della mini-app troncano il blocco;
  - risposte di quiz con opzione inesistente;
  - tetto dei contatori diverso tra schermata e salvataggio.
- Sicurezza (#78, #79): `[::7f00:1]` trattato come loopback; forme NAT64/6to4 di `169.254.169.254` solo confermabili, non rifiutate. È sempre richiesta la conferma dell'utente, e la chiave non va su http verso host non locali.
- DB (#81–#83, #85):
  - pagina danneggiata non rilevata all'apertura;
  - `optimize` FTS sincrono;
  - file di un'altra app migrato in parte;
  - surrogati isolati salvati come U+FFFD.
- Router (#89–#91):
  - sintesi della Ricerca profonda su modelli sotto il contesto minimo;
  - server che ignora `stream: true`;
  - flag di guasto del modello fissato non azzerato da un successo.
- UI e chat (#4, #8–#13):
  - provider duplicato con un secondo "Aggiungi";
  - focus dell'error bar chiusa con Invio;
  - annuncio in italiano dopo il cambio lingua;
  - chat nuova assente dalla cronologia durante la risposta;
  - errore di lunghezza con il testo dell'IPC;
  - id delle chat riusati;
  - chiusura brusca che lascia una chat vuota.
- Varie (#1–#3, #93, #96, #97):
  - chiave di ricerca scritta dopo il cambio di motore;
  - due asserzioni deboli nei test;
  - promessa non gestita nel worker;
  - `LEARNAING_DATA_DIR` vuota;
  - cache KaTeX;
  - `passages` lento con domanda lunga.

**Dipendenze**: `npm audit` riporta 6 vulnerabilità moderate, tutte nella catena di build: `electron-builder` → `app-builder-lib` → `minimatch`, un DoS su glob costruiti apposta. Non entrano in `app.asar`; nessuna correzione senza aggiornamenti incompatibili.

**Non verificato in questa fase**:
- provider reali (prove dal vivo delle Fasi 4.5–7 ancora da fare);
- avvio dell'exe impacchettato: Smart App Control lo blocca in locale, CI non eseguita;
- export e import dei dati: non ancora implementati.

## 7. Valutazione di stabilità
**Stabile per l'uso con i provider mock**: nessun problema critico o alto aperto, suite completa verde e funzioni principali verificate end-to-end in Electron:
- chat con streaming e Interrompi;
- Ricerca e Ricerca profonda con fonti e verifica;
- Conoscenza Ultra con budget;
- lezioni con mini-app isolate;
- impostazioni e provider, temi;
- riavvio con dati persistenti.

La QA ha trovato i difetti più gravi dove il comportamento dipende da casi limite numerici o da errori a metà di un processo lungo: costo Ultra, chiusura `complete` dopo un errore, stream tagliati, ciclo infinito delle tacche. Sono le aree dove i test esistenti provavano solo il caso felice.

I 15 problemi medi aperti non causano perdita di dati né rischi di sicurezza. I più visibili sono i falsi positivi degli intenti in Automatica (#48–#57). La loro priorità va decisa dopo una prova con un modello reale.

Restano rischi non coperti:
- comportamento con modelli reali;
- exe firmato su Windows client.
