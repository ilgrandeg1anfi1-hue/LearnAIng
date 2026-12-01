# Changelog

Formato: [Keep a Changelog](https://keepachangelog.com/it/1.1.0/), versioni [SemVer](https://semver.org/lang/it/).

## [Non rilasciato]

## [1.1.1] - 2026-12-01
Stessa app della 1.1.0: correzioni del solo processo di build, emerse alla prima esecuzione della CI dopo la 0.1.0. La release 1.1.0 su GitHub non è mai stata pubblicata.

### Corretto
- CI: gli unit test di import e PDF superavano il timeout di 5 s sul runner Windows di GitHub (in locale 1-1,5 s): timeout a 30 s.
- Test del pacchetto Store (`e2e/store.spec.ts`): configura un provider finto, perché senza un modello Invio non manda niente (QA #92).
- `cross-spawn` 7.1.2 (GHSA-ghv9-86vm-4v8m): usato solo dagli strumenti di build ed ESLint, non incluso nell'app.

## [1.1.0] - 2026-11-30
Versione per il primo invio al Microsoft Store.

### Aggiunto
- **Segnala contenuto** sotto ogni risposta generata (policy 11.16 del Microsoft Store sui contenuti generati dall'AI): apre, dopo la solita conferma del link, una nuova segnalazione su GitHub con versione e modello; il testo della chat non viene mai messo nel link.
- Materiali per lo Store in `docs/store/` (testi del listing IT/EN, giustificazione di `runFullTrust`, note per la certificazione, screenshot, poster 2:3, box art 1:1 e icona 300×300 generati da `build/icon.svg` con `scripts/render-icons.mjs`).
- **Google Gemini come provider nativo** (ADR 022): preset "Google Gemini" in Impostazioni → Aggiungi provider, con il protocollo di Gemini (non quello compatibile OpenAI). Chiave cifrata come le altre e inviata solo nell'header `x-goog-api-key`; elenco dei soli modelli che generano testo, con il loro limite di input; risposte in streaming e interrompibili; risposte bloccate da Google (sicurezza, recitazione) segnalate come errore e non come risposte complete; chiave non valida segnalata come tale; limiti di frequenza e sovraccarichi riprovati due volte prima del ripiego. Funziona con chat, Ricerca, Ricerca profonda, Conoscenza Ultra (anche la ripresa), percorsi e lezioni. Conoscenza Ultra conta l'output fatturato da Gemini (ragionamento compreso) al posto della stima. I prezzi restano da inserire a mano.
- Migrazione 15: la tabella `providers` accetta il tipo `gemini` (ricostruita mantenendo chiavi, modelli e modelli fissati nelle chat).
- **SearXNG integrato** (ADR 021): LearnAIng include SearXNG con il suo Python e lo avvia da solo su questo PC (solo `127.0.0.1`, porta casuale), quindi Ricerca, Ricerca profonda e Conoscenza Ultra funzionano subito, senza Docker, WSL, Python o chiavi. Il motore parte all'apertura dell'app, viene riavviato se si blocca o va in crash e si chiude con l'app. È il motore predefinito in Impostazioni → Ricerca web; un tuo SearXNG resta selezionabile.

### Corretto (audit di rilascio, 2026-11-30)
- Una risposta bloccata dal filtro dei contenuti (OpenAI e compatibili) o rifiutata dal modello (Anthropic) viene segnalata come errore invece di essere salvata come completa.
- "Cerca server locali" non cancella più tutti i modelli di Ollama o LM Studio quando il server risponde con un elenco vuoto.
- Ricerca: una pagina che non si riesce a scaricare non impedisce più di leggere un'altra pagina dello stesso sito (prima la Ricerca poteva finire senza fonti).
- Ricerca profonda: il report dice esplicitamente ciò che le fonti non coprono.
- Automatica: se il modello non riesce a preparare una lezione interattiva, arriva una spiegazione normale con un avviso invece di un errore.
- Una finestra vuota all'avvio se le impostazioni non si leggono: ora compare l'errore. Dopo un errore di apertura di una chat non restano i messaggi della chat precedente.
- L'avviso "modello piccolo" resta visibile anche con la finestra stretta; il messaggio di benvenuto non copre più la conferma di Conoscenza Ultra; chiudere un errore riporta il focus al messaggio.
- Titoli di chat e nomi di modelli troppo lunghi mostrano il testo intero al passaggio del mouse; gli indirizzi lunghi nel pannello di Conoscenza Ultra vanno a capo.
- Un file importato con contatori delle mini-app non validi non blocca più la lezione.
- Conoscenza Ultra: un report tagliato al limite di lunghezza viene segnalato come interrotto; se il modello non riesce a indicare cosa manca ancora, la ricerca si ferma dicendolo invece di dichiararsi completa.
- Un server compatibile OpenAI che non supporta lo streaming dà un errore chiaro invece di "errore di rete".
- Se la scelta del modello di una chat non si salva, il menu torna al modello in uso.
- Se il SearXNG integrato manca dall'installazione, l'errore lo dice (prima: "nessun motore configurato").
- Verifica delle affermazioni: un'affermazione che non compare nel report (alcuni modelli piccoli ne inventano, anche in un'altra lingua) e una contraddizione senza nessun passaggio trovato nelle pagine non vengono più mostrate (trovato negli screenshot con un modello locale da 7B, ADR 017).
- Il codice compilato non contiene più il percorso della cartella del progetto sul PC di build (con il nome utente di Windows): lo inseriva un commento generato per i worker.
- Pacchetto Store: versione minima Windows 10 1809.
- Testi: "Passo successivo" (era "Prosegui l'analisi"), "Models per phase".

### Corretto
- "Impossibile contattare il motore di ricerca (… ECONNREFUSED 127.0.0.1:8888)": chi aveva salvato il vecchio indirizzo SearXNG precompilato lo ritrova com'era (potrebbe essere un suo server); se non risponde, l'errore spiega il motivo e indica "SearXNG integrato" in Impostazioni → Ricerca web.
- "Interrompi" mentre SearXNG integrato sta ancora partendo ferma subito la ricerca (prima aspettava fino a 60 s); dopo un avvio fallito le ricerche successive falliscono subito per 30 s invece di riprovare ognuna per 60 s.
- Una risposta del motore di ricerca interrotta a metà è trattata come errore di rete (riavvio del motore integrato, ripiego di Automatica) invece di un errore tecnico in inglese.
- Ricerche: una richiesta al modello che sta ancora scrivendo non viene più tagliata dopo 180/300 s (un report lungo da un modello locale lento falliva e si perdeva tutto); il limite vale ora per il silenzio, primo token compreso. Restano i limiti complessivi.
- Ricerche: una pagina raggiunta con un redirect non viene letta due volte (fonte duplicata, anche alla ripresa di Conoscenza Ultra).
- Conoscenza Ultra: il tempo passato a cercare e leggere prima di "Interrompi" resta contato; una run nuova nella stessa chat sostituisce quella interrotta (prima ricompariva dopo o restava irraggiungibile); una spesa illeggibile nel DB vale come budget esaurito (prima come zero); limiti illeggibili chiudono la run come fallita invece di impedire l'apertura della chat (QA #80, #86).
- Lezioni interattive: un quiz con un'opzione sbagliata senza spiegazione viene scartato, come promesso dall'ADR 019 (QA #70); le lezioni già salvate si aprono come prima.
- Mentre il modello ragiona (`<think>`) la risposta mostra l'indicatore di attesa invece di una bolla vuota.
- Creazione di un percorso: se nel frattempo apri un'altra vista, a fine generazione non vieni riportato al percorso.
- Automatica: l'avviso di ricerca non riuscita indica anche il motore non disponibile, non solo "nessuna pagina utilizzabile".
- Versione portable in una cartella di sola lettura: l'errore "Impossibile aprire il database" ora compare anche quando un'altra copia di LearnAIng è già aperta (prima l'app si chiudeva senza dire nulla).

### Sicurezza (audit del 2026-11-29)
- Un DOCX che dichiara dimensioni piccole ma si espande oltre 100 MB viene rifiutato prima della lettura (prima poteva esaurire la RAM e chiudere l'app).
- Un file `.learnaing` con un checkpoint di Conoscenza Ultra o evidenze malformati (es. elementi `null`) non fa più diventare bianca la pagina della chat: il checkpoint viene rifiutato all'import, le evidenze ignorate.
- Conoscenza Ultra conta il testo cinese, giapponese e coreano come circa un token per carattere: prima i limiti di token e costo potevano essere superati fino a 3 volte con domande o pagine CJK.
- Una mini-app non può più trasformare il proprio riquadro nella mini-app di un'altra lezione.
- Difesa in profondità: stili vietati nel Markdown anche senza CSP, dispositivi HID/USB/seriali negati, finestra aperta solo dopo il blocco di WebRTC, file temporanei di SQLite in memoria invece che in `%TEMP%`.

### Sicurezza (audit finale, `docs/FINAL_SECURITY_AUDIT.md`)
- Una pagina web con corpo compresso (gzip, br, deflate) che si interrompe a metà non blocca più la ricerca per sempre: timeout e "Interrompi" la chiudono (prima la chat restava "occupata" fino al riavvio).
- Import: un file `.learnaing` non può più allargare il budget di Conoscenza Ultra (spesa negativa o checkpoint con iterazioni negative vengono rifiutati) né far usare ad "Automatico" modelli scelti dal file: i modelli che aggiunge entrano disabilitati e non verificati, con il contesto solo se valido e i prezzi sempre sconosciuti (un prezzo 0 nel file non può più far sembrare gratuito un modello a pagamento né far stimare 0 $ a Conoscenza Ultra; i modelli già presenti tengono i propri prezzi); provider e motore di ricerca passano dagli stessi controlli delle impostazioni.
- Chat con documenti: se il modello locale fallisce (anche per un errore del server), i documenti non passano più al cloud dal messaggio successivo; il modello locale viene riprovato. Per usare il cloud con i documenti si sceglie un modello cloud per la chat.

### Sicurezza e privacy (2026-11-26)
- SearXNG integrato: tolti i motori che scrivevano la query in chiaro nella cache su disco (`europepmc`, `duckduckgo web`, `metacrawler`, `zoo search`), anche tramite `!bang`.

### Documentazione
- `docs/SECURITY.md`: rischio noto (non risolto) della zip bomb DOCX fuori dall'heap del worker.
- ADR 014 (filtro di pertinenza dopo QA-010), ADR 021 (migrazione 14, porta, cache), PRIVACY, SECURITY, ARCHITECTURE allineati al codice.

## [1.0.0] - 2026-11-24
Prima versione stabile (Fase 8 — Dati e rilascio, ADR 020).

### Aggiunto
- **Esporta dati**: Impostazioni → Dati scrive un file `.learnaing` (copia del database fatta con `VACUUM INTO`) con chat, fonti, documenti, percorsi, appunti, lezioni, provider, modelli e impostazioni. Le chiavi API non vengono mai esportate.
- **Importa dati**: aggiunge il contenuto di un export ai dati presenti. Il file viene controllato prima (export di LearnAIng, versione non più recente dell'app, integrità, schema, tipi dei valori) e unito in un'unica transazione: in caso di errore non cambia nulla. Chat e percorsi già presenti non vengono duplicati; gli export delle versioni precedenti vengono aggiornati. Accettati anche i file `.airl`.
- **Modello per fase**: in Impostazioni si può scegliere il modello per chat, pianificazione delle ricerche, estrazione dei fatti e report/lezioni/verifica. Il modello scelto per una chat ha la precedenza; "Automatico" mostra il modello che userà davvero.
- README per gli utenti in italiano e inglese.

### Corretto
- Exe portable alla radice di una chiavetta USB: la cartella dati è sempre accanto all'exe, anche quando l'unità eredita dal prompt dei comandi una cartella corrente diversa (prima i dati sarebbero finiti in `%APPDATA%`).
- Test dell'exe portable (QA #92): ora aggiunge un modello prima di scrivere, quindi prova davvero il salvataggio della chat.

### Sicurezza
- Un file importato è trattato come non affidabile: niente trigger o viste estranee, nessun provider o motore di ricerca verso indirizzi che richiederebbero conferma, nessuna chiave, impostazioni solo tra quelle note.
- Il rilascio avvia l'exe portable che sta per pubblicare prima di caricarlo.

### Corretto (QA multi-agente della Fase 7.5, dettagli in `docs/QA_REPORT.md`)
- **Conoscenza Ultra non supera più il limite di costo** quando i modelli economici falliscono e le chiamate passano a uno più caro: il prezzo della run considera tutti i modelli che Automatico può usare.
- Conoscenza Ultra: un errore del modello o della ricerca, o un budget esaurito, dalla seconda iterazione in poi ferma la run con il motivo invece di chiuderla come completa.
- Verifica: una citazione con un numero di fonte non valido, o oltre la quarta, rende l'affermazione non verificata invece di essere ignorata; parole sparse unite da "..." o parti molto distanti non contano come passaggio copiato; il riepilogo con sole contraddizioni apre il pannello.
- Una risposta interrotta dal server senza fine dello stream viene segnalata come errore invece di essere salvata come completa.
- Un errore "richiesta troppo lunga" (HTTP 400) non disattiva più il modello in tutte le chat.
- Grafici: un asse con valori molto grandi non blocca più l'app; un'espressione troppo lunga o un numero malformato rendono il grafico non valido invece di disegnarlo sbagliato.
- Esercizi e quiz con una riga che inizia con `>` nella domanda (es. codice Python) restano a scelta multipla.
- Formule: un `$$` non chiuso non inghiotte più i paragrafi successivi. Lezioni con `\alpha`, `\sqrt` e simili non scritti come JSON valido non vengono più scartate.
- Un `<think>` citato nel testo non cancella più il resto della risposta.
- Ricerca: la stessa pagina con `www.` o parametri di tracciamento conta una volta; la pertinenza non confonde più parole che contengono la domanda (es. "api" in "capitale").
- Chat lunghe: l'apertura di una chat da 1000 messaggi legge il database in 13 ms invece di circa 400 ms.
- Contrasto della conferma di eliminazione portato a 4,5:1 nei due temi; nel percorso di studio Esc e Annulla riportano il focus al pulsante di partenza.

## [0.9.0] - 2026-11-23
### Aggiunto
- **Lezioni interattive** (Fase 7, ADR 019). Quando serve davvero a capire (richiesta esplicita, oppure imparare matematica o scienze), la risposta diventa una lezione: spiegazioni, esempi, grafici, quiz e fino a tre attività interattive (simulazioni, diagrammi, esercitazioni) scelte dal modello e alternate alla teoria. C'è anche l'azione "Lezione interattiva" sotto le spiegazioni.
- **Piano JSON validato**: ogni passo è controllato come i blocchi delle risposte. Un piano non valido si richiede una volta; un'attività che non si riesce a generare lascia la sua spiegazione, con un avviso.
- **Mini-app generate dal modello** (HTML/JS), con Chart.js locale: parametri modificabili, grafici che si aggiornano, esercizi generati e corretti in codice. Teoria e attività si mostrano e nascondono a scelta.
- **Correzione con feedback**: un'opzione sbagliata di un quiz mostra perché è sbagliata (anche negli esercizi delle risposte, con le righe `! perché`).
- **Persistenza**: quiz, stato delle attività (es. i cursori) e risposte giuste e sbagliate restano salvati; riaprendo la chat la lezione torna com'era.
- **Difficoltà adattiva**: la lezione successiva ("Prossima lezione") sale di livello con almeno l'80% di risposte giuste e scende sotto il 50%; riparte dagli errori della precedente.

### Sicurezza
- Mini-app in `<iframe sandbox="allow-scripts">` senza `allow-same-origin`, servite dal protocollo `learnaing-app://` con CSP `default-src 'none'`/`connect-src 'none'` (header e `<meta>`), comunicazione solo con `postMessage` a schema fisso validato nel renderer e di nuovo nel main.
- Tutte le richieste http(s)/ws(s) delle pagine sono cancellate a livello di sessione (l'app usa la rete solo dal main). WebRTC ammesso solo tramite un proxy inesistente: l'E2E con una mini-app ostile aveva mostrato una connessione TURN su TCP che né la CSP né il filtro vedevano.
- SEC-03 chiuso: l'interfaccia arriva da `learnaing://app/` invece che da `file://`, con il fuse `GrantFileProtocolExtraPrivileges` spento.

### Modificato
- Migrazione 13: lezione della risposta (`messages.lesson`) e progressi delle attività (`lesson_progress`).
- `blocks.ts` spostato in `src/shared/` (usato anche dal main per validare le lezioni).
- Nuova dipendenza di sviluppo `chart.js` 4.6.1, impacchettata come testo nel main e servita solo alle mini-app.
### Corretto
- Interrompi ferma subito anche la lettura della pagina in corso (prima il lettore continuava fino a 15 s); nessun listener lasciato sul segnale per ogni pagina letta (QA-011, QV-001).
- Ricerca: le pagine fuori tema non diventano più fonti quando non c'è nulla di pertinente; le pagine indicate dall'utente contano sempre (QA-010).
- Ricerca profonda: un errore del modello su una pagina o nella revisione non fa più fallire l'intera ricerca.
- Conoscenza Ultra: un errore del modello in tutte le estrazioni lascia la run riprendibile con l'errore vero, invece di chiuderla come "nessuna fonte".
- Un indirizzo di fonte non valido nel database non smonta più la vista della chat (QA-016).

## [0.8.0] - 2026-11-22
### Aggiunto
- **Conoscenza Ultra** (Fase 6, ADR 018), quarta modalità del composer: ricerca iterativa che a ogni giro trova le lacune del report, cerca, legge le pagine nuove, aggiorna il report e lo verifica, finché la domanda è coperta o finisce un budget.
- **Limiti scelti prima dell'avvio**: iterazioni, fonti, token, costo (USD) e tempo, con la stima di token, costo, minuti e chiamate. Senza conferma non parte nulla.
- **Budget mai superati**, controllati anche durante le chiamate: l'output viene prenotato prima di ogni chiamata e lo streaming si taglia appena tocca il limite; la scadenza del tempo interrompe anche una chiamata in corso.
- **Pannello di avanzamento**: iterazione e fase, barre di token, costo, fonti e tempo, lacune aperte, fonti raccolte.
- **Interrompi e riprendi**: Interrompi ferma tutto subito; la run resta nella chat con **Riprendi** (dall'ultima iterazione completa, con il budget già speso) e **Scarta**. Anche dopo un crash o la chiusura dell'app.
- Il report finale ha fonti, verifica delle affermazioni e, nell'analisi, il riepilogo dei budget e il motivo dell'arresto.

### Modificato
- Migrazione 12: run di Conoscenza Ultra (`ultra_runs`), con lo stato salvato a ogni iterazione e la spesa dopo ogni chiamata.

## [0.7.0] - 2026-11-22
### Aggiunto
- **Verifica delle affermazioni** (Fase 5, ADR 017) dopo ogni Ricerca e Ricerca profonda. Il modello elenca le affermazioni del report, le classifica (fatto, ipotesi, incerto) e per ogni fonte copia il passaggio che le sostiene. L'app accetta un passaggio solo se compare davvero nella pagina scaricata (confronto normalizzato: maiuscole, apici, trattini, spazi). Una citazione inventata, o di una fonte inesistente, lascia l'affermazione **non verificata**.
- **Contraddizioni tra fonti**: i passaggi in conflitto di due fonti, segnalati ed evidenziati, verificati allo stesso modo.
- **Pannello di verifica**: sotto il report, quante affermazioni sono verificate e quante contraddizioni ci sono; il clic apre l'elenco con stato e tipo di ogni affermazione. Ogni citazione si apre sul testo della fonte con il passaggio evidenziato, e un link apre la pagina nel browser direttamente a quel passaggio.

### Modificato
- Migrazione 11: verifica salvata con la risposta (`messages.evidence`).
- Colori più scuri per i pulsanti `[n]` e il pannello su sfondi colorati: il controllo di contrasto li trovava sotto 4,5:1.

## [0.6.0] - 2026-11-22
### Aggiunto
- Modalità **Automatica**, ora predefinita (ADR 016). Il motore dei compiti (`task.ts`) capisce da solo se la richiesta è una ricerca, una spiegazione, matematica, scienze, esercizi, un confronto, una guida o una lezione, anche più cose insieme. Sceglie la profondità (rapida, normale, approfondita), il web (nessuno, Ricerca, Ricerca profonda) e gli strumenti (passaggi, autoverifica, grafici, esercizi), senza chiamate in più al modello. Chat, Ricerca e Ricerca profonda restano selezionabili a mano.
- Risposte costruite per tipo di richiesta: spiegazioni progressive, passaggi in LaTeX con verifica finale, leggi con unità e misconcezioni, tabelle di confronto, guide passo passo con controlli, lezioni con domande di verifica.
- **Grafici** disegnati dall'app in SVG: funzioni (con slider per i parametri), linee, punti e barre. Hanno la palette validata per il daltonismo in tema chiaro e scuro, la legenda, i valori al passaggio del mouse e la tabella dei dati. Il modello li propone solo quando servono.
- **Esercizi interattivi**: scelta multipla o domanda aperta, con formule, Verifica, Suggerimento e Mostra la soluzione. Le soluzioni restano nascoste finché non si chiedono. Le risposte si salvano e la chat riaperta mostra gli esercizi come erano stati lasciati.
- Nuove azioni di studio: **Prosegui l'analisi**, **Semplifica**, **Esempi**, **Esercizi** e **Grafico** (solo dove un grafico aiuta). Mantengono la materia della risposta precedente e non avviano nuove ricerche web.
- Sotto le risposte di Automatica: cosa è stato scelto (es. "spiegazione, scienze"). Quando serviva il web ma non c'è un motore di ricerca, o la ricerca non ha trovato pagine utilizzabili, c'è un avviso e la risposta arriva comunque dal modello.

### Modificato
- "Esempi ed esercizi" diviso in **Esempi** ed **Esercizi**; il riassunto per il ripasso propone le domande di autoverifica come esercizi interattivi.
- Composer stretto: Ricerca e Ricerca profonda mostrano solo l'icona (il nome resta per i lettori di schermo e nel suggerimento).
- Migrazione 10: compito di ogni risposta (`messages.task`) e risposte agli esercizi (`exercise_answers`).

## [0.5.0] - 2026-11-21
### Aggiunto
- Formule matematiche, fisiche e chimiche rese come MathML (KaTeX con mhchem): `$…$`, `$$…$$`, `\(…\)`, `\[…\]`, `\ce{…}`; i prezzi con il dollaro restano testo; il TeX non valido appare come codice (ADR 013).
- Sotto ogni risposta: il modello che l'ha scritta e gli avvisi quando Automatico ha ripiegato su un altro modello, quando il modello è piccolo o quando la risposta è stata tagliata al limite di lunghezza (con l'azione **Continua**).
- Avviso sotto il composer quando il modello scelto è piccolo.
- Test E2E di contrasto WCAG AA su tutte le viste, in tema chiaro e scuro.
- Ricerca profonda multi-agente (ADR 014): il modello capo divide la domanda in 3–5 prospettive, un agente per prospettiva cerca, legge ed estrae in parallelo; i fatti ripetuti da più siti si fondono in affermazioni con più fonti; una revisione trova lacune, affermazioni da verificare e contraddizioni, e una seconda ondata di agenti le copre; il report arriva in streaming, con l'analisi delle fonti e le prospettive esplorate piegate sotto.
- Percorsi di studio (ADR 015): un percorso nasce da titolo e obiettivo (anche un programma d'esame incollato); il modello propone capitoli e argomenti dalle basi all'avanzato, modificabili. Ogni argomento ha la sua chat, che riceve il contesto del percorso (struttura, stati, lacune) e un tutor che guida con indizi e domande. Stato per argomento (da iniziare, in corso, compreso, da rivedere) aggiornato da **Valuta le mie risposte** (con le lacune) o a mano; **Verificami** pone domande una alla volta; **Riprendi** apre il prossimo argomento utile; appunti in Markdown (formule incluse), scritti a mano o salvati da una risposta.
- Controllo automatico dei numeri (Ricerca e Ricerca profonda): i numeri citati che non compaiono nelle fonti indicate vengono segnalati sotto la risposta.

### Modificato
- La lingua della risposta è dichiarata nel prompt (italiano per le domande in italiano, anche con fonti in inglese).
- Regola di formato comune a Chat e Ricerca: formule in LaTeX, codice in blocchi, diagrammi come tabelle, elenchi o schemi in testo.
- Durante lo streaming la vista segue il testo solo se si è già in fondo.
- Ricerca: al massimo una pagina per sito (due nella profonda); le pagine senza alcuna parola della domanda non diventano fonti.
- Automatico mette in fondo i modelli piccoli (≤ 4B): prima un modello da 0,5B già verificato veniva scelto al posto di decine di modelli grandi non ancora verificati.
- Al massimo due ricerche web alla volta, per non far scattare i blocchi anti-bot dei motori gratuiti.

### Corretto
- `\(`, `\[`, `\frac`, `\nu` non vengono più rovinati dagli escape di Markdown.
- I blocchi `<think>` dei modelli di ragionamento non compaiono più né vengono salvati.
- Contrasto insufficiente: testo bianco sui pulsanti blu (3,9:1 → 5,2:1) e testo degli errori in tema chiaro.
- Le formule nel report della Ricerca profonda non si rompono più (il report non è più JSON).

## [0.4.0-fase4] - 2026-11-21
### Aggiunto
- Research Engine: ricerca web con SearXNG o Brave (`search.ts`), lettura delle pagine con SSRF guard e Readability in worker (`web.ts`), pipeline a stati con avanzamento in UI e fonti salvate con la chat (`research.ts`, ADR 002).
- Tre modalità di studio distinte (ADR 012): **Chat** (risposta immediata del tutor, senza web), **Ricerca** (veloce: una sola chiamata al modello, risposta breve in streaming con fonti), **Ricerca profonda** (due giri, estrazione per pagina, report strutturato con sezione di ripasso e analisi delle fonti).
- Chat come tutor: spiegazioni progressive, termini definiti, collegamenti tra concetti, distinzione tra fatti stabiliti, incerti e inferenze, esempi ed esercizi con soluzioni.
- Azioni di studio sotto l'ultima risposta: Approfondisci, Esempi ed esercizi, Riassunto per il ripasso (mantengono il contesto della conversazione).

### Modificato
- Ricerca: domande autonome cercate senza pianificazione, query in parallelo, massimo 4 pagine, passaggi scelti per parole chiave invece che dal modello, risposta in streaming. Dal vivo: primo testo a ~2,5 s, risposta completa in ~4 s (prima 1–2 minuti).
- Router: pianificazione ed estrazione usano il modello migliore (non più il più economico con JSON, che con un gateway locale finiva su un modello da 0,5B).
- Nessuna barra dei menu (File, Modifica, Visualizza, Finestra) anche nelle esecuzioni non impacchettate; resta solo nel dev server.

### Sicurezza
- SEC-01: Readability gira in un worker thread con timeout di 15 s e limite di memoria; una pagina che non si legge in tempo viene saltata invece di bloccare l'app.
- SEC-02: nell'app impacchettata niente menu predefinito di Electron; DevTools e tasti di ricarica (F5, F12, Ctrl+R, Ctrl+Shift+I/J/C) bloccati.
- SEC-05: il dialogo di conferma dei link mostra host e URL normalizzato (IDN in punycode) e apre esattamente quello.
- SEC-06: l'indirizzo SIIT `::ffff:0:0:0/96` non è più considerato pubblico.
- SEC-07: redirect da https a http rifiutati.
- SEC-08: provider e motore di ricerca verso host non locali e non preset chiedono conferma in un dialogo nativo; host link-local rifiutati.
- SEC-09: il testo non fidato nei prompt neutralizza ogni `<` (anche `＜`), non solo i tag noti.
- SEC-10: regex degli URL utente con lunghezza massima e senza backtracking quadratico.
- SEC-11: release CI diviso in `build` (sola lettura) e `publish` (scrittura solo per la release); checkout senza credenziali persistite.
- SEC-12: Markdown sanitizzato senza form, input, id, name e class (le checkbox delle task list non compaiono più).
- SEC-13: una sola istanza per cartella dati; `.claude/settings.local.json` in `.gitignore`.

### Privacy
- PRIV-01: `secure_delete` attivo su ogni connessione; VACUUM una tantum sui database esistenti all'aggiornamento, per i residui di chat e documenti.
- PRIV-02: indice di ricerca ottimizzato dopo l'eliminazione di chat e documenti.
- PRIV-03: i residui delle chiavi API rimosse vengono azzerati da `secure_delete` (limite DPAPI documentato in PRIVACY.md).
- PRIV-05: nelle chat con documenti "Automatico" usa solo modelli locali se ne esiste uno utilizzabile, senza ripiegare sul cloud.
- PRIV-09: `PORTABLE_EXECUTABLE_DIR` accettata solo con `PORTABLE_EXECUTABLE_FILE` coerente ed esistente.
- PRIV-12: dettagli d'errore di provider e motori di ricerca senza query string e fragment, tagliati a 200 caratteri.

### Limiti noti
- Formule LaTeX mostrate come testo; "Automatico" ripiega su un altro modello senza avvisare; nessuna verifica automatica delle affermazioni.
- Ricerca profonda non provata dal vivo con un modello grande (gateway esaurito); Brave non provato dal vivo. Dettagli in `docs/fase4-problemi-aperti.md`.

## [0.3.2] - 2026-11-21
### Aggiunto
- Stemming nella ricerca dei documenti: stemmer Snowball italiano e inglese al posto del taglio delle ultime lettere, più la famiglia -zione/-tto («eruzione» trova «eruttato», «protetto» trova «protezione») (ADR 011).

### Modificato
- Ricerca in cinese e giapponese per parole (segmentazione ICU con `Intl.Segmenter`) invece che a coppie di caratteri; in coreano viene tolta la particella finale («서울에서» trova «서울의»). Nessuna migrazione: cambia solo la query.

## [0.3.1] - 2026-11-21
### Aggiunto
- Domande di seguito ("e il secondo?") e sinonimi: prima di cercare, il modello riscrive la domanda in parole chiave usando la conversazione; la ricerca letterale e quella riscritta vengono fuse. Se la riscrittura fallisce si usa anche la domanda precedente. Solo nelle chat con documenti, una chiamata breve in più (ADR 010).
- Ricerca nei testi cinesi, giapponesi e coreani (coppie di caratteri). Migrazione 5: l'indice esistente viene ricostruito all'avvio.

### Corretto
- Testo dei PDF con font CJK non incorporati (prima segnalati come scansioni): pdf.js riceve le sue CMap, ora incluse nel pacchetto (+1,5 MB).
- L'analisi dei file non blocca più l'app: gira in un worker thread con limite di memoria e di tempo. Un file troppo pesante riceve un messaggio chiaro.

## [0.3.0-fase3] - 2026-11-21
### Aggiunto
- Documenti nella chat: pulsante "Allega documenti" (PDF, DOCX, TXT, MD, HTML, più file insieme). Senza una chat aperta ne crea una con il nome del primo file. I documenti allegati compaiono sopra il campo del messaggio e si possono rimuovere.
- Parsing (pdf.js, mammoth, linkedom), divisione in passaggi e indice di ricerca FTS5 per singola chat (ADR 009).
- Risposte basate sui documenti: i passaggi più pertinenti vanno al modello numerati; la risposta li cita con `[n]`. Cliccando il numero si apre il pannello evidenze con documento, pagina (per i PDF) e passaggio citato. Le citazioni restano anche dopo il riavvio e dopo aver rimosso il documento.
- Messaggi chiari per file non supportati, troppo grandi, vuoti, protetti da password, danneggiati e per i PDF scansionati (l'OCR non è supportato).
- Test: fixture sintetiche generate in memoria (PDF, DOCX, ZIP), recall su 14 domande note in 5 formati, file corrotti e troncati, zip bomb, isolamento tra chat, indice allineato dopo le eliminazioni; E2E con caricamento, errori, citazione del passaggio giusto, pannello evidenze, riavvio e rimozione del documento.

### Sicurezza
- I file arrivano solo dal dialogo di sistema del main; limiti controllati prima della lettura; estratti delimitati come dati non affidabili nel prompt; citazioni accettate solo per gli estratti davvero forniti al modello.

### Limiti noti
- Si cerca solo con l'ultimo messaggio: le domande che rimandano alle precedenti ("e il secondo?") trovano meno passaggi. Ricerca lessicale: sinonimi e parafrasi non vengono trovati.
- PDF con font CJK basati su CMap predefinite: testo non estratto.

## [0.2.0-fase2] - 2026-11-21
### Aggiunto
- Provider reali senza SDK (`fetch` + SSE): `openai-compatible` (OpenAI, OpenRouter, Ollama, LM Studio, endpoint personalizzati) e `anthropic`. Interfaccia unica `stream(messages, {model, json?, maxTokens, signal})`, modalità JSON, errori chiari e tradotti (rete, chiave, modello, limiti, server), annullamento (ADR 008).
- Risposte in streaming nella chat, pulsante "Interrompi" (la parte già ricevuta resta salvata).
- Impostazioni: provider da preset o endpoint personalizzato, chiavi API, modelli scoperti dal provider con contesto, costo e supporto JSON modificabili, ricerca dei server locali (Ollama, LM Studio).
- Registro modelli e router a regole per fase (chat, estrazione, sintesi); scelta del modello per singola chat, "Automatico" come predefinito.
- Verifica dei modelli: automatica quando si attiva un modello, e su richiesta per un modello o per tutti quelli attivi. Lo stato ("Funziona", "Non funziona" con il motivo, "Da verificare") compare nelle impostazioni e nel selettore. "Automatico" sceglie solo tra i modelli che funzionano e, se uno fallisce prima di rispondere, passa al successivo.
- Test: adapter contro un server HTTP mock (stream, chunk spezzati, errori, timeout, redirect, abort); E2E con provider mock che verificano che la chiave non arriva mai al renderer, alle risposte IPC, ai log o in chiaro su disco; E2E su verifica dei modelli e passaggio al modello successivo.

### Sicurezza
- API key cifrate con `safeStorage` (DPAPI, varianti asincrone con ricifratura quando Windows la chiede) in una tabella separata, decifrate solo nel main al momento della richiesta; il renderer sa solo se una chiave c'è. Endpoint immutabile, niente redirect con la chiave, chiave solo su `https` o loopback, chiave mascherata in ogni errore.
- Chiave API mascherata anche quando il provider la restituisce solo in parte (prefisso, ultime cifre, forma `sk-…****abcd`) o codificata (JSON, URL) nei messaggi d'errore: prima veniva nascosta solo se ripetuta per intero, quindi frammenti potevano arrivare alla barra d'errore, ai log e al motivo della verifica salvato nel database. Sanitizzatore unico `redactKey()` in `src/main/security.ts`.
- Download bloccati a livello di sessione: un link `download` nel testo del modello non può salvare file senza passare dalla conferma dei link.

### Rimosso
- Provider finto `echo`.

### Modificato
- Restyling grafico: superfici grafite, un solo accento blu inchiostro, font Inter (variabile, incluso nell'app) per tutta l'interfaccia e la chat, domande in bolle, sidebar e composer ridisegnati, animazioni brevi che rispettano "riduci movimento".
- Nuova icona (piuma stilizzata con pennino blu su piastra grafite) per exe e pacchetto Microsoft Store; sorgente vettoriale in `build/icon.svg`, PNG rigenerati con `npx electron scripts/render-icons.mjs`.
- La finestra si apre già del colore del tema (niente lampo bianco in modalità scura).
- Eliminazione di chat e provider con conferma in linea al posto della finestra di sistema, che in Electron lasciava il campo di testo senza focus.

### Corretto
- Exe portable in una cartella non scrivibile: messaggio d'errore tradotto e uscita pulita invece di un'eccezione con stack trace all'avvio.
- Elenchi a discesa (modello, lingua, tema) illeggibili in tema scuro: testo chiaro su un popup bianco.
- Finestra ridimensionata: sotto i 760 px l'app usciva dalla finestra (titolo di chat lungo), l'elenco delle chat spariva e le preferenze finivano sopra la conversazione; nelle impostazioni la colonna "Stato" dei modelli restava tagliata (con nomi di modello reali già a 1200×800). Ora la sidebar stretta scorre, il nome del modello si accorcia con "…" e, quando la tabella non entra, ogni modello va su due righe con le etichette accanto ai campi. Dimensione minima della finestra: circa 400×360 di contenuto.
- Avviata con `npm run dev` la finestra mostrava l'icona di Electron invece di quella dell'app.
- Eliminare una chat mentre risponde ora interrompe la richiesta (prima continuava a consumare token e finiva in errore).
- Chat lunghe: il markdown dei messaggi già ricevuti non viene più rielaborato a ogni token e a ogni tasto premuto.
- Seconda istanza dell'app: attende fino a 5 s il lock del database invece di fallire subito con "database is locked".
- Su schermi touch le azioni rinomina/elimina della cronologia sono sempre visibili.

### Limiti noti
- Provata dal vivo con Ollama e con modelli cloud raggiunti da un gateway locale `openai-compatible`; non ancora con un endpoint `https` diretto né con l'adapter `anthropic` (coperti solo dai test con server mock).

### Test
- E2E di regressione per la cartella dati non creabile; E2E di persistenza su percorso con spazi, accenti e caratteri CJK.

## [0.1.0-fase1] - 2026-11-20
### Aggiunto
- Storage SQLite (`node:sqlite`) con migrazioni versionate (`PRAGMA user_version`, transazionali, rifiuto di DB più nuovi); tabelle chat, messaggi, impostazioni (ADR 007).
- Chat persistenti: crea (al primo messaggio), lista, rinomina, elimina, continua; provider finto "echo".
- UI chat con sidebar, area messaggi e composer; tema Sistema/Chiaro/Scuro; identità grafica propria.
- Markdown sanitizzato con `marked` + DOMPurify; i link passano dalla conferma del main.
- i18n italiano/inglese con dizionari JSON e `translate()` condivisa da main e renderer.
- Cartella dati portable accanto all'exe (`LearnAIng-data`).
- Test: unit su migrazioni, repository, validatori IPC e dizionari; E2E chat → riavvio → chat presente, impostazioni persistenti, sanitizzazione.
- `npm run dist:local`: build locale solo portable, finché Smart App Control blocca il passo NSIS non firmato.

### Corretto
- Crash del renderer: in Electron 45 `scrollIntoView()` restituisce una Promise che React prendeva per funzione di cleanup.

### Modificato
- App rinominata **LearnAIng** (appId `app.learnaing.desktop`, estensione export `.learnaing`); licenza MIT, repository pubblico.
- README, privacy policy, code signing policy; workflow di release in GitHub Actions (pre-release con checksum).

### Sicurezza
- Electron fuses sull'exe impacchettato (niente RunAsNode, NODE_OPTIONS, `--inspect`; integrità asar).
- CI: E2E, scansione segreti con gitleaks, action fissate per SHA.
- Preparazione firma commerciale: config `signing/ov.yml` e `signing/azure.yml` con firma obbligatoria, `npm run verify:signature`, ADR 006.
- Pacchetto Microsoft Store (`npm run dist:store`, `signing/store.yml`): firma gratuita da parte di Microsoft.

## [0.0.0-fase0] - 2026-11-20
### Aggiunto
- Scaffold Electron 45 + electron-vite + React 19 + TypeScript.
- Baseline di sicurezza: contextIsolation, sandbox, CSP, blocco navigazione/webview/`window.open`, permessi negati, preload minimo, IPC con verifica mittente e validazione.
- ESLint, Vitest, Playwright per Electron, CI GitHub Actions (lint, test, `npm audit`).
- gitleaks come hook pre-commit (`.githooks/`).
- electron-builder: target NSIS e portable.
- Documentazione: CLAUDE.md, architettura, sicurezza, progresso, ADR 001–005.
