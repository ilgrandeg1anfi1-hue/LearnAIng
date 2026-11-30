# 017 — Verification Engine: affermazioni, citazioni verificate, contraddizioni

**Stato:** accettata (2026-11-22). Richiesta dell'utente "Fase 5 — Verification Engine": ogni affermazione rilevante di un report deve avere uno stato visibile e una fonte consultabile.

**Contesto.** Fino alla 0.6 il report citava le fonti con `[n]` e il codice controllava solo i numeri (`unsupportedNumbers`, ADR 014): il pulsante `[n]` mostrava il testo dato al modello (passaggi nella Ricerca, fatti estratti dal modello nella Ricerca profonda), non la prova che la fonte dicesse davvero quella cosa. Le contraddizioni della revisione profonda erano testo del modello, mai controllato. `ARCHITECTURE.md` (decisione 5) prevedeva già la verifica deterministica delle citazioni.

**Decisione.**
1. **Un passo di verifica dopo il report**, in Ricerca e Ricerca profonda (`verifyMessages` in `research.ts`, fase `synthesize`, JSON con un nuovo tentativo come gli altri passi). Il modello riceve il report e le fonti e restituisce:
   - fino a 40 **affermazioni**, ciascuna con il **tipo** (`fact` = la fonte lo dà per stabilito, `hypothesis` = congettura, interpretazione, previsione o deduzione del report, `uncertain` = fonti incerte, in disaccordo o quasi assenti) e, per ogni fonte che la sostiene, un **passaggio copiato** dalla fonte;
   - fino a 10 **contraddizioni** tra fonti, ciascuna con una nota e i passaggi delle due parti.
2. **Il codice non si fida del modello** (`src/main/verify.ts`, puro e testato). Un passaggio vale solo se è una **sottostringa normalizzata** della pagina così come è stata scaricata (non dei fatti estratti, che sono parole del modello). Normalizzazione: NFC, poi per carattere NFKC (legature, forme a larghezza piena, spazi non separabili), minuscole, apici e trattini tipografici in ASCII, «…» in «...», caratteri invisibili tolti, spazi compressi. Lettere e accenti restano: «perche» non trova «perché». I puntini di sospensione saltano testo, ma le parti devono comparire in ordine. Sotto i 12 caratteri un passaggio non prova nulla. Viene annullato l'escape `&lt;` del recinto dei prompt.
   - Un'affermazione è **verificata** solo se ha almeno un passaggio e **tutti** i suoi passaggi sono trovati: una citazione inventata, o di una fonte che non esiste, la rende non verificata.
   - Una contraddizione è verificata se tutti i passaggi sono trovati in almeno due fonti diverse.
   - Aggiunto il 2026-11-30 (screenshot con un modello locale da 7B, che elencava affermazioni inventate in inglese sotto un report in italiano): un'affermazione con meno della metà delle sue parole di 4+ caratteri presenti nel report non è del report e viene scartata (senza parole di 4+ caratteri resta); una contraddizione senza nessun passaggio trovato viene scartata.
   - Per ogni passaggio trovato si salvano il testo della pagina nel punto esatto e 300 caratteri prima e dopo: il pannello non deve conservare né ricaricare la pagina intera.
3. **Cosa vede il verificatore.** Nella Ricerca i passaggi già dati alla risposta (righe della pagina). Nella Ricerca profonda, al posto dei fatti estratti, le righe della pagina (la parte letta dall'estrazione) che condividono più radici con quei fatti (`passages()`).
4. **Salvataggio.** Migrazione 11: `messages.evidence` (JSON). Una verifica senza risposta valida salva un elenco vuoto e la UI lo dice; i messaggi precedenti alla 0.7 non hanno verifica e non mostrano nulla.
5. **UI** (`src/renderer/src/Evidence.tsx`). Sotto il report: "Verifica: affermazioni verificate N su M · contraddizioni tra le fonti: K", in avviso se qualcosa non torna. Il clic apre il pannello accanto al thread (lo stesso posto del pannello `[n]`, uno alla volta):
   - prima le contraddizioni, evidenziate, poi le affermazioni, ciascuna con stato, tipo e i passaggi come pulsanti `[n] titolo`;
   - il clic su un passaggio mostra il testo della fonte con il passaggio evidenziato (`<mark>`, focus e scorrimento) e un link che apre la pagina **a quel passaggio** (frammento di testo `#:~:text=`, dopo la solita conferma). Un passaggio non trovato mostra cosa ha scritto il modello e che non compare nella fonte;
   - Esc torna all'elenco (focus sul passaggio aperto) e poi chiude (focus sul riepilogo).
   I pulsanti `[n]` dentro il report restano come prima.

**Alternative scartate.**
- *Citazioni con il testo dentro il report* (`[1: "…"]`): appesantiscono la lettura e lo streaming, e i modelli deboli rompono il formato più spesso di un JSON separato.
- *Salvare la pagina intera e caricarla su richiesta*: un nuovo canale IPC e megabyte nel DB per ogni ricerca profonda; il contesto attorno al passaggio basta, e la pagina vera si apre al passaggio nel browser.
- *Stato "verificata" se almeno una citazione combacia*: una citazione inventata accanto a una vera passerebbe; il requisito dice che una citazione che non combacia rende il claim non verificato.
- *Contraddizioni trovate solo nel codice* (numeri diversi per la stessa affermazione): troppi falsi allarmi senza capire il soggetto; il modello le propone, il codice ne verifica i passaggi.
- *Verifica con un modello diverso, più piccolo*: il router non ha ancora una fase "economica" affidabile (ADR 012); stessa fase del report.

**Conseguenze.**
- Una chiamata in più al modello per ogni ricerca, dopo che la risposta è già visibile (avanzamento "Verifico le affermazioni sulle fonti…").
- La qualità dell'elenco delle affermazioni e del tipo dipende dal modello; la verifica delle citazioni no. Un modello che parafrasa invece di copiare produce affermazioni non verificate: è il comportamento voluto, ma va osservato dal vivo.
- shortcut: le affermazioni sono nel pannello, non evidenziate nel testo del report (servirebbe trovare la frase nel Markdown reso); aggiungerlo se il pannello non basta.
- Le risposte della Chat con documenti (ADR 009) non passano da questa verifica.
