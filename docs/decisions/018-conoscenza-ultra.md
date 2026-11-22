# 018 — Conoscenza Ultra: ricerca iterativa con budget, annullabile e riprendibile

**Stato:** accettata (2026-11-22). Richiesta dell'utente "Fase 6 — Conoscenza Ultra": ogni ricerca approfondita deve essere controllabile, limitata e riprendibile.

**Contesto.** La Ricerca profonda (ADR 014) fa due ondate fisse di agenti, senza limiti scelti dall'utente né stato salvato: un crash o un'interruzione perde tutto il lavoro. Per una ricerca lunga servono un ciclo che continua finché restano lacune e budget rigidi su iterazioni, fonti, token, costo e tempo.

**Decisione.**
1. **Ciclo** (`src/main/ultra.ts`, testabile con dipendenze finte). Ogni iterazione: analisi delle lacune (il modello riceve il report attuale, le affermazioni non verificate e le ricerche già fatte, e restituisce fino a 4 lacune con una query ciascuna; alla prima iterazione, se non risponde, si cerca la domanda) → ricerca → lettura (pagine nuove, al massimo 3 per sito, `ceil(fonti / iterazioni)` per iterazione, max 8) → estrazione dei fatti → report aggiornato → verifica (ADR 017). Si ferma quando non restano lacune (`complete`) o al primo limite raggiunto. Riusa `Reader`, `extractMessages`, `reportMessages` e `verifyMessages` di `research.ts`.
2. **Limiti** (`src/shared/ultra.ts`, gli stessi numeri in main e renderer): iterazioni 1–10, fonti 1–100, token 10k–5M, costo 0–100 USD, tempo 1–240 minuti; validati a mano all'IPC (`isUltraLimits`).
3. **Contatore (`Meter`)**, controllo anche *durante* le chiamate:
   - token stimati come caratteri / 3 (nessun tokenizer: `shortcut:`), costo in micro-USD interi arrotondati per eccesso, al prezzo del modello più caro che la run può raggiungere (`priceOf`); modelli locali gratuiti; prezzo sconosciuto → costo non applicabile, vale il limite dei token;
   - prima di ogni tentativo l'input viene addebitato e l'output **prenotato** per intero: le chiamate parallele non possono superare il limite insieme; `max_tokens` della richiesta = quanto resta;
   - lo streaming conta l'output e taglia la chiamata appena tocca il consentito; la scadenza del tempo è un `AbortSignal.timeout`;
   - prima di leggere un'altra pagina resta una riserva per report e verifica; il 25% del tempo è riservato alla chiusura.
   Il primo report tagliato dal budget si consegna marcato come troncato; senza alcun report la run fallisce con `budget`.
4. **Stato nel DB** (migrazione 12, `ultra_runs`): checkpoint completo (query, lacune, fonti, pagine lette, report, verifica) al termine di ogni iterazione; la spesa dopo ogni chiamata, in una colonna separata, così una ripresa non riparte da una spesa più bassa del vero. All'avvio dell'app le run `running` diventano `interrupted`. Ripresa = ultimo checkpoint + spesa salvata (stesso orologio): l'iterazione in corso al crash si rifà, le precedenti no.
5. **Annullamento**: Interrompi (o chiusura dell'app, o chat eliminata) abortisce il segnale; nessuna operazione nuova parte dopo l'abort e le chiamate in corso si chiudono. La run resta `interrupted`: si può riprendere o scartare (`cancelled`).
6. **UI** (`src/renderer/src/Ultra.tsx`): quarta modalità del composer. Prima dell'avvio un modulo con i cinque limiti e la stima (token, costo, minuti, chiamate); senza conferma non parte nulla. Durante: iterazione k di N con la fase, barre di token, costo, fonti e tempo, lacune aperte, fonti raccolte. Una run interrotta compare nella chat con Riprendi e Scarta. Il report finale è salvato come una risposta di ricerca (fonti, verifica, analisi) con il riepilogo dei budget e il motivo dell'arresto.

**Alternative scartate.**
- *Contare i token dall'`usage` del provider*: non tutti i provider lo mandano in streaming e arriva solo alla fine, troppo tardi per fermare una chiamata; la stima per eccesso basta a non superare il limite.
- *Checkpoint dopo ogni chiamata*: lo stato di un'iterazione a metà (fatti di metà pagine) complica la ripresa; si salva solo la spesa, il lavoro si rifà dall'ultima iterazione completa.
- *Interrompi = annulla definitivamente*: perde lavoro già pagato; scartare resta un clic.
- *Report in streaming nella UI a ogni iterazione*: le bozze si susseguirebbero nello stesso posto; il pannello mostra l'avanzamento, il report arriva alla fine.

**Conseguenze.** Budget rispettati per costruzione, anche con modelli che ignorano `max_tokens` o con ritentativi. La stima dei token è prudente (≈ 3 caratteri per token): con testo normale la spesa reale è più bassa del contatore. Una ripresa rifà l'iterazione interrotta (le sue chiamate sono già contate nella spesa).
