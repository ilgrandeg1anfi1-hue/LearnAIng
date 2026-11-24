# Privacy policy

LearnAIng does not collect, store or transmit any personal data to the developers. There is no account, no telemetry, no analytics and no crash reporting.

The app makes network requests only in the cases below. Each one follows from something you do: sending a message or a research question, checking or activating a model, pressing "Find local servers", or confirming a link. Traffic inside Chromium (the engine under Electron) is not covered here.

## Where your data goes

- **AI providers** (OpenAI, Anthropic, OpenRouter, Ollama, LM Studio, or an endpoint you add): the chat history, document excerpts and, during research, the question, notes from earlier sources and page text. Model checks send a fixed short phrase; the model list is requested from the provider. The provider's privacy policy applies.
- **Query rewrite in chats with documents:** before searching your documents, the model receives your question and the last six messages of the chat (up to 600 characters each), to write search keywords. Without documents this does not happen.
- **Web search:** research sends search queries, written by the model from your question, to the search engine you chose: Brave Search API (with your key, over https only) or SearXNG (a server you run; the default address is on this PC).
- **Web pages:** research downloads the public pages found by search, and up to three URLs written in your question. Each site sees your IP address and a User-Agent that contains "LearnAIng". No cookies are sent or stored. These requests do not use the system proxy.
- **Local servers:** "Find local servers" only checks 127.0.0.1 on the default ports of Ollama (11434) and LM Studio (1234). Nothing leaves the PC.
- **Links:** a web link opens in your browser only after you confirm the host and address shown.

## Unencrypted connections

A provider or search endpoint can use `http://`, for example a server on your network. Then prompts, answers and queries travel unencrypted. API keys are sent only over `https://` or to this PC. A new endpoint that is neither this PC nor a built-in preset must be confirmed in a dialog first.

## "Automatic" in chats with documents

In a chat with documents, "Automatic" uses only local models (on this PC or your private network) as long as one is usable, and never falls back to cloud providers. The query rewrite follows the same rule. Without a usable local model, the usual order applies (cloud models first). A model chosen by hand for a chat is always used.

- If the local model fails with a model error (model not found, empty or invalid answer), it is excluded, and from the next message the usual order applies again.
- If the local server is down (network error), the model stays selected and the message fails. Nothing is sent to the cloud: start the server, or choose a model for the chat.

## Local storage

Chats, messages, documents with their extracted text, research sources and citations are kept in one SQLite file, `learnaing.db`, in the data folder:

- installer: `%APPDATA%\LearnAIng`
- portable: `LearnAIng-data`, next to the exe
- Microsoft Store: the package's data folder under `%LOCALAPPDATA%\Packages\`

The database is **not encrypted**: whoever can read the folder, or your Windows account, can read it. For the portable version, which can be copied to a USB drive, use BitLocker or other disk encryption.

API keys are encrypted with Windows DPAPI (Electron `safeStorage`). The key is tied to your Windows user: any program running as that user can decrypt it, and the app adds no password of its own. If the data folder is moved to another user or PC, the keys cannot be read and must be entered again. The renderer never receives a key, only whether one is saved.

## Deleting

Deleting a chat or a document removes its text from the database and overwrites the freed space in the file with zeros (`secure_delete`). The search index is compacted too. When the app is updated, the database is compacted once (`VACUUM`).

Limits: the temporary journal file and disk blocks freed by NTFS can keep copies until they are overwritten. This is not a secure erase of the disk.

Deleting a document does not remove the excerpts already cited in saved answers: they stay in the chat until the chat itself is deleted.

## Uninstalling

The installer does not remove data. After uninstalling, the folder `%APPDATA%\LearnAIng` remains (database, settings and browser profile). Delete it by hand to remove everything. Builds made under the old name (AI Research & Learning) may have left a folder with that name in `%APPDATA%`: delete it too. Portable: delete `LearnAIng-data`. Store: uninstalling removes the data folder, database included (checked on a test package).

## Export and import

Settings → Data → *Export data* writes a `.learnaing` file (a copy of the database) wherever you choose. It contains all chats, sources, documents, courses, notes, lessons, the list of providers and models and the settings, but **never API keys**: they are removed before the file is written. Anyone who gets the file can read its contents: keep it like the data folder. The file is not encrypted.

*Import data* adds a file's contents to the current data. Only providers and search engines whose address needs no confirmation (the known presets, servers on this PC) come in from a file; any other endpoint must be added again by hand, so a file cannot redirect your questions or keys to a server of its choosing.

Interactive lessons are stored in the same database, like chats.

Contact: open an issue at https://github.com/ilgrandeg1anfi1-hue/LearnAIng/issues
