# LearnAIng

[Italiano](#italiano) · [English](#english)

## Italiano

Ricerca approfondita verificata e apprendimento interattivo, con i dati sul tuo PC.

LearnAIng è un'app desktop per Windows: risponde come un tutor, cerca sul web e nei tuoi documenti, controlla che ogni citazione compaia davvero nella fonte e trasforma gli argomenti in percorsi di studio e lezioni interattive.

### Installazione
Scarica dalla pagina [Releases](https://github.com/ilgrandeg1anfi1-hue/LearnAIng/releases):
- `learnaing-<versione>-setup.exe`: installa l'app per il tuo utente. Dati in `%APPDATA%\LearnAIng`.
- `learnaing-<versione>-portable.exe`: nessuna installazione, anche da chiavetta USB. Dati nella cartella `LearnAIng-data` accanto all'exe: per spostare tutto basta copiare l'exe insieme a quella cartella.

Gli exe **non sono firmati**: Windows mostra "Autore sconosciuto" (*Ulteriori informazioni → Esegui comunque*) e Smart App Control può bloccarli. Controlla i file con `SHA256SUMS.txt`.

**Microsoft Store** (quando sarà pubblicata): versione firmata da Microsoft, con aggiornamenti automatici. Dati nella cartella del pacchetto; **disinstallarla cancella i dati**: prima esportali (Impostazioni → Dati).

### Primi passi
1. **Impostazioni → Cerca server locali** trova Ollama o LM Studio avviati su questo PC. In alternativa **Aggiungi provider**: OpenAI, Anthropic, Google Gemini, OpenRouter o qualsiasi servizio compatibile con OpenAI, con la tua chiave API.
2. Attiva i modelli da usare (l'app li prova subito) e, se vuoi, indica i prezzi per token: servono a Conoscenza Ultra per rispettare il budget.
3. Le ricerche sul web funzionano subito: LearnAIng include SearXNG e lo avvia da solo sul tuo PC (niente da installare, nessuna chiave). In **Ricerca web** puoi scegliere invece un tuo SearXNG o Brave Search API (con chiave).

Le chiavi API sono cifrate con il tuo account Windows e non lasciano mai il processo principale dell'app.

### Cosa fa
- **Modalità**: *Automatica* decide da sola; *Chat* risponde subito senza web; *Ricerca* legge poche pagine e cita le fonti; *Ricerca profonda* esplora più prospettive in due giri; *Conoscenza Ultra* ripete ricerca e verifica finché la domanda è coperta o finisce il budget che scegli (iterazioni, fonti, token, costo, tempo).
- **Verifica**: dopo ogni ricerca le affermazioni sono classificate (fatto, ipotesi, incerto) e collegate al passaggio della fonte; le contraddizioni tra fonti sono segnalate.
- **Documenti**: allega PDF, DOCX, HTML, Markdown o testo a una chat; le risposte citano il passaggio usato.
- **Percorsi di studio**: un argomento diventa capitoli e lezioni, con appunti, stato di ogni argomento e valutazione.
- **Lezioni interattive**: spiegazioni, grafici, quiz con feedback e piccole simulazioni generate dal modello, eseguite isolate; la difficoltà si adatta ai risultati.
- **Scelta del modello**: "Automatico" sceglie con regole trasparenti. Puoi fissare un modello per una chat (menu sotto il composer) o per una fase (**Impostazioni → Modello per fase**: chat, pianificazione, estrazione, report).

Le risposte sono generate da modelli AI e possono contenere errori: controlla le fonti citate. **Segnala contenuto**, sotto ogni risposta, apre una segnalazione su GitHub per i contenuti inappropriati.

### Dati, backup e cambio di PC
- **Impostazioni → Dati → Esporta dati** crea un file `.learnaing` con tutte le chat, fonti, documenti, percorsi, lezioni e impostazioni. **Le chiavi API non vengono mai esportate.**
- **Importa dati** aggiunge il contenuto del file ai dati presenti; chat e percorsi già presenti non vengono duplicati. Su un altro PC reinserisci le chiavi API. I provider con indirizzi personalizzati vanno aggiunti di nuovo a mano (per sicurezza un file non può aggiungerli). I modelli nuovi arrivano disattivati e senza prezzi: attivali e, se vuoi, reinserisci i prezzi.
- Disinstallare non cancella i dati: elimina a mano `%APPDATA%\LearnAIng` (o `LearnAIng-data` nella versione portable). Dettagli in [PRIVACY.md](PRIVACY.md).

## English

Verified deep research and interactive learning, with your data on your PC.

LearnAIng is a Windows desktop app: it answers like a tutor, searches the web and your documents, checks that every citation really appears in its source, and turns topics into study courses and interactive lessons.

### Install
Download from the [Releases](https://github.com/ilgrandeg1anfi1-hue/LearnAIng/releases) page:
- `learnaing-<version>-setup.exe`: installs the app for your user. Data in `%APPDATA%\LearnAIng`.
- `learnaing-<version>-portable.exe`: no installation, also from a USB stick. Data in the `LearnAIng-data` folder next to the exe: copy the exe together with that folder to move everything.

The exes are **not code-signed**: Windows shows "Unknown publisher" (*More info → Run anyway*) and Smart App Control may block them. Verify the files with `SHA256SUMS.txt`.

**Microsoft Store** (once published): signed by Microsoft, with automatic updates. Data lives in the package folder; **uninstalling it deletes the data**: export it first (Settings → Data).

### Getting started
1. **Settings → Find local servers** finds Ollama or LM Studio running on this PC. Or **Add provider**: OpenAI, Anthropic, Google Gemini, OpenRouter or any OpenAI-compatible service, with your API key.
2. Enable the models to use (the app tests them right away) and, if you like, enter their prices per token: Conoscenza Ultra uses them to stay within budget.
3. Web research works out of the box: LearnAIng includes SearXNG and starts it by itself on your PC (nothing to install, no key). Under **Web search** you can pick your own SearXNG or Brave Search API (with a key) instead.

API keys are encrypted with your Windows account and never leave the app's main process.

### What it does
- **Modes**: *Auto* decides by itself; *Chat* answers at once without the web; *Research* reads a few pages and cites them; *Deep research* explores several angles in two rounds; *Conoscenza Ultra* repeats research and verification until the question is covered or the budget you set runs out (iterations, sources, tokens, cost, time).
- **Verification**: after every research, claims are classified (fact, hypothesis, uncertain) and linked to the passage in the source; contradictions between sources are flagged.
- **Documents**: attach PDF, DOCX, HTML, Markdown or text files to a chat; answers cite the passage they used.
- **Study courses**: a topic becomes chapters and lessons, with notes, the status of each topic and an assessment.
- **Interactive lessons**: explanations, charts, quizzes with feedback and small simulations written by the model, run in isolation; difficulty adapts to your results.
- **Model choice**: "Automatic" chooses with transparent rules. You can pin a model to a chat (menu under the composer) or to a phase (**Settings → Models per phase**: chat, planning, extraction, reports).

Answers are generated by AI models and can contain mistakes: check the cited sources. **Report content**, under every answer, opens a GitHub report for inappropriate content.

### Data, backups and moving to another PC
- **Settings → Data → Export data** writes a `.learnaing` file with all chats, sources, documents, courses, lessons and settings. **API keys are never exported.**
- **Import data** adds the file's contents to the data already here; chats and courses already present are not duplicated. On another PC, enter your API keys again. Providers at custom addresses must be added again by hand (for safety a file cannot add them). New models come in disabled and without prices: enable them and, if you like, enter their prices again.
- Uninstalling does not delete data: remove `%APPDATA%\LearnAIng` by hand (or `LearnAIng-data` for the portable version). Details in [PRIVACY.md](PRIVACY.md).

## Build from source
Requires Node.js 24 and Windows.

```
npm ci
npm run dev        # development
npm test           # unit tests
npm run test:e2e   # end-to-end tests
npm run dist       # installer + portable exe in dist/
```

Documentation (Italian): [architecture](docs/ARCHITECTURE.md), [security](docs/SECURITY.md), [progress](docs/PROGRESS.md), [changelog](CHANGELOG.md).

## License
[MIT](LICENSE)
