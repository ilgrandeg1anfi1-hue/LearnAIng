# Fase 4 — problemi rimasti (aggiornato 2026-11-21, sera)

Stato: tre modalità distinte (Chat, Ricerca, Ricerca profonda) e azioni di studio implementate (ADR 012). Unit 277, E2E 13 verdi + 3 saltati, `dist:local` verde.
**Fase chiusa il 2026-11-21 (v0.4.0-fase4) con i limiti qui sotto.**

## Qualità delle risposte
1. ~~**Estrazione dei fatti a un modello minuscolo.**~~ — deciso (ADR 012): `extract` usa il modello migliore come `chat`, senza vincolo JSON; la Ricerca veloce non estrae più con il modello. Costo: la Ricerca profonda fa fino a 13 estrazioni sul modello migliore.
2. **Errori di sintesi del modello.** Mitigato solo nei prompt (numeri, date e nomi "come scritti nelle fonti", distinzione stabilito/incerto/inferito). Il passo "verifica" automatico dell'ADR 002 resta non implementato.
3. **Il secondo giro della ricerca profonda può non aggiungere nulla.** Invariato.
4. **Se il piano fallisce, si cerca la domanda intera come query.** Ora è anche il comportamento voluto della Ricerca veloce (domande ≤ 200 caratteri senza conversazione precedente). Con domande lunghe resta la pianificazione.
15. **Ricerca veloce: nessun giudizio di pertinenza.** Senza estrazione, una pagina fuori tema diventa comunque una fonte (il modello la ignora, ma compare nell'elenco). `passages()` usa solo la sovrapposizione di radici: niente sinonimi, parole di 3 lettere (es. «api») ignorate.
16. ~~**Formule LaTeX non renderizzate.**~~ — risolto (ADR 013, KaTeX MathML). I modelli scrivono `(E = h\nu)` o `[ K = h\nu - \Phi ]`: appaiono come testo. Servirebbe un renderer matematico (nuova dipendenza, da approvare).

## Tempi e UX
5. ~~**Report lento senza avanzamento.**~~ — Ricerca veloce: risposta in streaming (primo testo a ~2,5 s dal vivo). Ricerca profonda: il report resta JSON senza streaming (90–120 s con modelli lenti, per scelta: è la modalità approfondita).
6. **SearXNG va avviato a mano.** Nella Ricerca veloce l'errore arriva subito (nessuna chiamata al modello prima della ricerca); nella profonda dopo la pianificazione.
7. **Timeout per chiamata uguale per ogni fase**: invariato.
8. ~~**Dopo "Interrompi", il worker Readability resta attivo fino a 15 s.**~~ — risolto il 2026-11-23 (QA-011).
9. **Finestre strette**: il suggerimento sotto il composer è nascosto. Invariato; i nomi delle modalità sono più lunghi ("Ricerca profonda"), il test di layout passa a tutte le misure.
17. ~~**Ripiego silenzioso su un modello locale.**~~ — risolto (ADR 013: avviso sotto la risposta e sotto il composer). Se la chiave del provider cloud non si decifra (o il provider dà errore), "Automatico" passa al candidato successivo, anche un modello locale minuscolo, senza dirlo: le risposte peggiorano molto senza avviso. Visto nella prova dal vivo con una copia dei dati senza `Local State`.

## Sicurezza (sotto la soglia della review, non sfruttabili)
10. ~~`data-message` scritto dal modello~~ — corretto, ora con E2E (`e2e/chat.spec.ts`, provato per mutazione: senza la regola il test fallisce).
11. ~~`App.tsx`: `new URL(s.url)` lancia un errore su un URL malformato e smonta la vista.~~ — risolto il 2026-11-23 (QA-016).
12. **Ipotesi non verificate.** La protezione contro gli IPv4-mapped si basa sui test esistenti. La conclusione "niente XSS" presuppone che la CSP del `index.html` resti intatta nel pacchetto finale.

## Non provato
13. Brave Search non provato dal vivo (manca la chiave). Provato solo SearXNG locale.
14. Endpoint `https` diretto e adapter `anthropic` (limite già noto della Fase 2).
18. Ricerca profonda con un modello grande dal vivo: il gateway FREELLMAPI ha risposto 503 "All models exhausted" (limiti delle chiavi, reset ~18 h). Provata solo con il ripiego su `qwen2.5:0.5b` (comportamento corretto, 101 s, 8 fonti, qualità scarsa).
19. Exe portable avviato su questo PC: bloccato da Smart App Control. Menu assente verificato via E2E sullo stesso codice dell'`app.asar`.

## Chiusura della Fase 4
- Fatta il 2026-11-21: verifica completa verde, commit e tag `v0.4.0-fase4`. I punti 16 e 17 passano al blocco "qualità e resa", 2 e 3 alla Ricerca profonda multi-agente.
