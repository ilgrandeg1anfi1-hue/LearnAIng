# 009 — Documenti, indicizzazione e citazioni

**Stato:** accettata (2026-11-21)

**Contesto.** La Fase 3 permette di allegare documenti a una chat e di ottenere risposte che citano i passaggi usati. I file sono dati non affidabili (possono essere corrotti, enormi o contenere istruzioni per il modello); la ricerca resta FTS5/BM25 senza embeddings (ADR 003).

**Decisione.**
- I file arrivano solo dal dialogo di sistema aperto dal main (`docs:add`): il renderer non passa mai percorsi o byte. Formati: PDF (`pdfjs-dist`, build `legacy`, solo estrazione testo), DOCX (`mammoth`), TXT/MD (UTF-8), HTML (`linkedom`, niente script né richieste). Limiti: 20 MB per file (controllati prima di leggerlo), 2 milioni di caratteri di testo, 20 file per volta, 100 MB di contenuto dichiarato nello ZIP di un DOCX (contro gli zip bomb). Ogni errore diventa un codice (`type`, `tooBig`, `tooLong`, `empty`, `scanned`, `encrypted`, `corrupt`) tradotto nella UI; un PDF senza testo è segnalato come scansione (niente OCR).
- Chunking in `src/main/docs.ts`: paragrafi impacchettati fino a 1.000 caratteri, spezzati su fine frase e poi su spazio se troppo lunghi. I chunk di un PDF non attraversano le pagine, così ogni chunk ha il numero di pagina.
- Tabelle `documents` (per chat, `ON DELETE CASCADE`) e `chunks`, indice FTS5 a contenuto esterno `chunks_fts` (`unicode61 remove_diacritics 2`) tenuto allineato da trigger, che scattano anche sulle cascate. La ricerca è filtrata per chat.
- Query: parole del messaggio senza stopword italiane/inglesi, in OR, le parole lunghe come prefisso (togliendo le ultime 2 lettere, minimo 4) per prendere plurali e desinenze. Solo lettere e cifre tra virgolette arrivano a FTS5: nessuna sintassi dall'utente.
- Prompt: i 6 chunk migliori (BM25) vanno in un messaggio di sistema, numerati e delimitati da `<excerpt>`, dichiarati come dati non affidabili; il testo non può chiudere il blocco. Il modello cita con `[n]`.
- Citazioni: alla fine della risposta si tengono solo i numeri `[n]` che corrispondono a un estratto davvero fornito; documento, pagina e testo del passaggio vengono **copiati** in `citations` insieme alla risposta. Una citazione resta consultabile anche se il documento viene rimosso.
- UI: `[n]` diventa un pulsante (fuori da codice e link, dopo DOMPurify, con una seconda sanitizzazione finale) che apre il pannello evidenze con documento, pagina e passaggio.

**Conseguenze.** Tre dipendenze runtime (già ammesse in ARCHITECTURE), circa 2,8 MB in più nel portable: dal pacchetto si escludono le build per browser di pdf.js, le mappe, i font e la sua dipendenza nativa facoltativa `@napi-rs/canvas` (39 MB, serve solo a disegnare le pagine). Limiti noti, segnati come `shortcut:` nel codice: si cerca solo con l'ultimo messaggio (le domande di seguito tipo "e il secondo?" trovano poco); niente stemming vero; i limiti del DOCX si fidano delle dimensioni dichiarate nello ZIP; il parsing gira nel main process e blocca l'IPC finché dura; senza `cMapUrl` i PDF con font CJK basati su CMap predefinite non danno testo. La verifica verbatim delle citazioni (Fase 5) potrà usare il testo copiato in `citations`.
