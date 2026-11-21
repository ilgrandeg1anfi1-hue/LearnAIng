# 015 — Percorsi di studio (sistema di apprendimento persistente)

**Stato:** accettata (2026-11-21). Richiesta dell'utente "Studio e Ricerca", blocco 4: "un vero sistema di apprendimento, non una chat con una cronologia più organizzata". Deve servire sia per programmi d'esame sia per l'esplorazione libera.

**Contesto.** Oggi lo studio è una chat con le azioni Approfondisci, Esempi ed esercizi e Ripasso (ADR 012). Non c'è struttura: niente argomenti né capitoli, nessun ordine dalle basi all'avanzato, nessuna traccia di ciò che lo studente ha capito e nessun posto per gli appunti. Riprendere dopo giorni vuol dire ritrovare la chat giusta e rileggerla.

**Funzionalità essenziali** (una per ogni richiesta dell'utente; niente di decorativo):
| Richiesta | Come |
|---|---|
| Sessioni di studio su qualsiasi argomento, per esami o per curiosità | **Percorso**: titolo + obiettivo libero (si può incollare il programma d'esame o descrivere cosa si vuole esplorare). |
| Argomenti, capitoli, sottoargomenti; dalle basi all'avanzato | **Struttura a due livelli** (capitoli → argomenti), generata dal modello in ordine di propedeuticità. Si può modificare: rinominare, aggiungere ed eliminare. |
| Domande e approfondimenti senza perdere il contesto; riprendere dopo giorni | **Una chat per argomento**, salvata. Ogni risposta riceve il **contesto del percorso**: obiettivo, struttura con lo stato di ogni argomento, argomento corrente e lacune note. |
| Spiegazioni, esempi, esercizi, verifiche di comprensione | Le azioni di studio esistenti, più **Verificami** (domande una alla volta, senza soluzioni) e **Valuta le mie risposte**. |
| Traccia di argomenti compresi, lacune e progressi | **Stato per argomento**: da iniziare, in corso, compreso, da rivedere. Lo stato si aggiorna dalla valutazione del modello (con le lacune scritte) o a mano. Il percorso mostra quanti argomenti sono compresi e quali vanno rivisti. |
| Appunti, schemi, formule, materiali prodotti | **Appunti del percorso**: Markdown, legati all'argomento (o al percorso intero). Si scrivono a mano o si salvano da una risposta con "Salva negli appunti". Sono resi come le risposte, quindi con formule, tabelle e schemi. |
| Guidare invece di dare solo soluzioni | Nel contesto del percorso: prima indizi e domande, poi la soluzione; costruire su ciò che è già compreso; prerequisito mancante → ripasso breve prima. |
| Riprendere un percorso | **Riprendi** apre il primo argomento da rivedere, altrimenti quello in corso, altrimenti il primo da iniziare, nell'ordine del percorso. |

**Architettura.**
- **Dati** (migrazione 9): `courses(title, goal)`, `units(course_id, parent_id, position, title, summary, status, gaps, chat_id)` (capitolo = `parent_id NULL`), `notes(course_id, unit_id, title, content)`. Le chat degli argomenti sono normali righe di `chats`, quindi modalità, documenti, ricerca e citazioni funzionano invariati. Sono escluse dalla cronologia generale e compaiono sotto il loro percorso. Eliminare un percorso elimina anche le sue chat.
- **Logica pura** in `src/main/study.ts`, testata come `research.ts`: prompt e validatore della struttura (`outlineMessages`, `toOutline`), contesto del percorso (`studyContext`), prompt e validatore della valutazione (`assessMessages`, `toAssessment`), prossimo argomento (`nextUnit` in `src/shared/`, usato anche dalla UI).
- **Modelli.** Struttura e valutazione sono JSON validato con un tentativo di correzione (ADR 002), con il modello di fase `synthesize` (il migliore disponibile: la struttura decide l'intero percorso). Il contesto del percorso entra come dati delimitati (`fence`): obiettivo e titoli li scrive l'utente o il modello, e non sono istruzioni.
- **IPC**: `courses:*`, `units:*`, `notes:*` con validatori scritti a mano come gli altri canali.
- **UI**: sezione "Percorsi" nella barra laterale, sopra la cronologia. Vista del percorso (`Course.tsx`): progresso, Riprendi, struttura con stati e lacune, appunti. La chat di un argomento mostra in alto il percorso e l'argomento, lo stato modificabile e le azioni Verificami, Valuta e Salva negli appunti.

**Scartato perché non essenziale o troppo complesso ora:** ripetizione dilazionata (scadenze e promemoria), grafo esplicito dei prerequisiti (l'ordine e il contesto bastano per guidare), riordino con trascinamento, quiz con punteggi, statistiche e grafici, esportazione dei percorsi. Se servono, sono aggiunte compatibili con questo schema.

**Verifica.** Unit test di store, prompt e validatori (`src/main/courses.test.ts`); E2E `e2e/courses.spec.ts` (creazione, contesto nel prompt, Verificami, valutazione, appunti, modifica della struttura, riavvio, eliminazione, errore senza modello) e contrasto delle nuove viste in `e2e/theme.spec.ts`.

**Limiti (`shortcut:`).** La valutazione dipende dal modello e legge solo gli ultimi scambi della chat dell'argomento. Il contesto del percorso arriva solo alla modalità Chat: Ricerca e Ricerca profonda in un argomento usano la cronologia della chat, non lo stato del percorso. La struttura generata va controllata dallo studente, soprattutto per i programmi d'esame.
