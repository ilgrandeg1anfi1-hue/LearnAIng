# 016 — Core Experience: motore dei compiti, risposte strutturate, grafici ed esercizi

**Stato:** accettata (2026-11-22). Richiesta dell'utente "Fase 4.5 — Core Experience": fare di LearnAIng un ambiente di ricerca, spiegazione e risoluzione dei problemi, non un semplice chatbot, senza obbligare a scegliere la modalità a mano.

**Contesto.** Fino alla 0.5 l'utente sceglieva tra Chat, Ricerca e Ricerca profonda (ADR 012), e ogni risposta era Markdown libero. Una domanda di matematica, una di attualità e una richiesta di esercizi ricevevano lo stesso prompt, e gli esercizi avevano le soluzioni in fondo al testo, visibili subito. Grafici e contenuti interattivi non esistevano; i diagrammi erano tabelle o schemi testuali (ADR 013, niente Mermaid).

**Decisione.**
1. **Motore dei compiti deterministico** (`src/main/task.ts`, `plan()`). Riconosce gli intenti (ricerca, spiegazione, matematica, scienze, esercizi, confronto, guida, lezione; anche più di uno) con parole chiave IT/EN e segni (formule, `f(x)`, `\ce{}`), e decide:
   - la **profondità**: rapida, normale o approfondita;
   - il **web**: nessuno, Ricerca o Ricerca profonda;
   - gli **strumenti**: ragionamento passo passo, autoverifica, grafico (no / se serve / richiesto) ed esercizi.

   Non fa chiamate in più al modello: una domanda semplice resta immediata e la scelta è testabile e sempre uguale. Il compito si salva con la risposta (`messages.task`, migrazione 10). Una domanda di seguito breve, senza un soggetto proprio, eredita la materia dal compito precedente ("e il grafico?" dopo una derivata resta matematica). "E in Francia?" dopo una ricerca web cerca di nuovo; le azioni di studio no.
2. **Modalità Automatica predefinita.** Chat, Ricerca e Ricerca profonda restano come scelta manuale: lì il web è quello scelto, la forma della risposta la decide comunque il compito. Con documenti allegati il web si usa solo se chiesto esplicitamente (ADR 009). Senza motore di ricerca, o se la ricerca non trova pagine utilizzabili (`SearchError`, `ResearchError` diverso da `badReport`), Automatica risponde in chat e lo segnala sotto la risposta. Il prompt chiede di non inventare fatti recenti.
3. **Prompt per compito** (`taskPrompt()`). È aggiunto al prompt del tutor (Chat) o passato come `guide` alla sintesi delle Ricerche (`research.ts`). Contiene:
   - la struttura per intento (spiegazione progressiva, passaggi in LaTeX, legge, unità e misconcezione, tabella di confronto, passi verificabili, lezione con domande di controllo);
   - l'autoverifica (solo in chat: i numeri delle ricerche li controlla già il codice).

   I formati di grafico ed esercizio sono offerti al modello **solo quando il compito li prevede**.
4. **Risposte strutturate e validate, non HTML del modello.** La risposta resta Markdown (salvata, trasmessa in streaming e rimandata nella cronologia) con due blocchi recintati opzionali:
   - ```` ```chart ````: un oggetto JSON di tipo `function` (espressioni in `x`, fino a 3 parametri con slider), `line`, `scatter` o `bar`, con al massimo 4 serie. Il JSON va bene qui perché contiene solo numeri ed etichette semplici;
   - ```` ```exercise ````: un formato a righe — domanda, opzioni `- [ ]` / `- [x]` con una sola giusta, `? ` per l'indizio, `> ` per la soluzione. Il testo resta Markdown con LaTeX: in JSON i backslash delle formule si rompono (`\f`, `\n`).

   Li analizza e valida `src/renderer/src/blocks.ts` (dalla Fase 7 `src/shared/blocks.ts`), puro e testato. Un blocco non valido resta un blocco di codice leggibile. Un blocco ancora in streaming mostra un segnaposto, perché un esercizio a metà rivelerebbe la `[x]`.
5. **Componenti nostri, una sola resa.** `Prose` (`ui.tsx`) divide la risposta in parti Markdown (sanitizzate con DOMPurify come prima), grafici ed esercizi. Lo usano le risposte, lo streaming e gli appunti dei percorsi.
   - **Grafici in SVG disegnati dall'app**, senza librerie. Le espressioni le valuta un parser a discesa ricorsiva con nomi in whitelist: mai `eval` né `Function`. La palette categoriale è validata per daltonismo e contrasto in entrambi i temi (`--series-1..4`). Per due o più serie c'è la legenda; il passaggio del mouse mostra i valori; la tabella dati è sempre presente; gli asintoti vengono spezzati. L'asse y resta fermo mentre si muove uno slider.
   - **Esercizi interattivi**: scelta, Verifica, indizio e soluzione a richiesta. La risposta data (o "soluzione mostrata") si salva in `exercise_answers` (nuovo canale `messages:answer`, validato), quindi la chat riaperta mostra gli esercizi come erano stati lasciati.
6. **Interazione contestuale.** Le azioni sotto l'ultima risposta sono Prosegui l'analisi (o Continua se tagliata), Approfondisci, Semplifica, Esempi, Esercizi, Grafico (solo per matematica, scienze e confronti, e se la risposta non ne ha già uno) e Ripasso. Sono richieste in linguaggio naturale inviate in Automatica: il classificatore le riconosce (un test le verifica in entrambe le lingue) e non avviano mai una nuova ricerca web.

**Alternative scartate.**
- Classificazione affidata al modello: una chiamata in più a ogni messaggio e una scelta che cambia da un'esecuzione all'altra.
- Risposta interamente in JSON: lo streaming del testo si perde e le formule si rompono.
- Librerie di grafici o Mermaid: dipendenze nuove, e con la CSP rigida molte richiedono stili inline.
- Mini-app in iframe per le simulazioni: non servono per grafici di funzioni e dati.
- Immagini remote: violerebbero la CSP e la privacy, perché caricare un'immagine contatta un server terzo.

**Verifica.**
- Unit: `src/main/task.test.ts` (classificazione IT/EN, richieste miste, profondità, web e falsi positivi, documenti, motore assente, follow-up, azioni di studio nelle due lingue, validazione, prompt), `src/renderer/src/blocks.test.ts` (segmenti, streaming, blocchi non validi, espressioni, attacchi via `constructor`/`__proto__`, campionamento, asintoti, tick) e `src/main/store.test.ts` (compito e risposte salvati, CASCADE).
- E2E: `e2e/core.spec.ts` (Automatica, avviso senza motore, grafico SVG con slider e tabella, blocco non valido come codice, esercizi con formule persistiti dopo il riavvio, azioni di studio con contesto), `e2e/research.spec.ts` (Automatica che cerca da sola e ripiega se la ricerca fallisce), contrasto di grafici ed esercizi in `e2e/theme.spec.ts` e layout con quattro modalità a 408 px.

**Limiti (`shortcut:`).**
- Parole chiave solo IT/EN.
- Diagrammi non cartesiani ancora come tabelle o schemi testuali.
- Nessuna immagine (scelta di privacy).
- Le posizioni degli slider non si salvano.
- Un esercizio già verificato non si può ripetere.
- I grafici non hanno etichette dirette sulle linee: bastano legenda e valori al passaggio del mouse.
- La qualità dei blocchi dipende dal modello: un modello piccolo può non rispettare i formati, e in quel caso si vede il codice.
- Non ancora provato con modelli reali.
