# Book of Truth — local archive snapshot

A complete local archive snapshot of the **Book of Truth Mission** website at <https://www.botmission.org/index.php>.

Captured 2026-12-14: 1510 pages (Introduction, Volumes I–V, Crusade Prayers, Litanies) plus 61 downloadable resources.

> **What "offline" means here:** once dependencies are installed and `npm run build` has produced `dist/` (with local PDFs
> and data copied into it), serving the static `dist/` folder or running `npm run preview` on your own machine works
> without an internet connection. A hosted deployment such as Vercel is **not** an offline-capable PWA: there is no
> service worker or app-install cache, and the browser fetches `public/data/*` pages on demand whenever your device is
> online. Whether built-in browser voices are network-backed also depends on your OS/browser. MOSS AI read-aloud and
> Seal of the Living God PDF downloads over a remote connection require internet access (downloaded PDFs and files
> inside `dist/` or `public/resources/` are already local).

## Web app (Vite + React + TypeScript)

```sh
npm install
npm run dev            # start the Vite dev server (http://localhost:5173)
npm run build          # build the static SPA to dist/
npm run preview        # preview the built dist/ site (http://localhost:4173)
npm run typecheck      # run tsc --noEmit
npm run lint           # run oxlint
npm run lint:fix       # run oxlint --fix
npm run format         # format files with oxfmt
npm run format:check   # check formatting with oxfmt
npm test               # run Vitest unit and component tests
npm run test:watch     # run Vitest in watch mode
npm run test:e2e       # run Playwright end-to-end tests (builds + previews first)
npm run ltfb           # lint, typecheck, format, build
```

`npm run dev` and `npm run build` first run `scripts/sync-assets.mjs` (copies PDFs and resource images into
`public/resources/`) and `scripts/build-data.mjs` (splits `data/*.json` and the resource Markdown into per-route JSON
under `public/data/`). Both output folders are generated and git-ignored. For **Daily Crusade Prayers** (resource 68),
additional separate Markdown pages under `book-of-truth/resources/daily-crusade-prayers/` are built into their own
resource pages: a **Daily Prayers** page with the prayers recited every day, plus **seven separate pages (Monday–Sunday)**
holding each day's theme and themed Crusade Prayers. Both the Downloads & Resources list and the booklet's page
(`/resources/daily-crusade-prayers.68`, now a directory of those pages) link to each separate page, with day-switcher
buttons and previous/next day links between them.

Includes full-text client-side search (`/search`) with phrase matching, content/section filters, date-range filtering, and
incremental results, plus **notes search scopes** (`Archive` / `My notes` / `Bookmark notes`, `?scope=personal` or
`?scope=bookmarks`) that search your browser-local notes with the same phrase/exact matching and kind/section filters —
without downloading the archive search index; local browser bookmarks stored in `localStorage` and accessible in a header dialog or directly at `/bookmarks`, with optional **bookmark notes** (bookmarking a message or resource immediately saves it and opens a small prompt where you can enter and save a note, or Skip/Escape to keep it without one),
note/title — or section — search, and an All / Messages / Resources filter, **personal notes** you write on message or
resource pages and browse on the **Notes** page (`/notes`, a badge in the header shows their count), a **Reading position**
card on the home page that automatically remembers and resumes the last message or resource read (`bot-last-reading` in
`localStorage`, falling back to the Introduction), read-aloud on every message and resource page, all
volumes/prayers/litanies, the Downloads & Resources section with converted text + original PDFs (43 Seal of the Living God
entries link directly to their PDF download, and also offer a **Read text** link beside the title — and **Open resource
page** in Archive search results — to read the converted text, bookmark, add notes, and listen in the app), a Light / Dark /
System colour-mode switch in the header, a **Back up or restore data** dialog (download icon in the header), and a
**Clear app data** button (bin icon in the header) that opens a dialog to selectively or completely clear bookmarks,
personal notes, reading position, read-aloud/MOSS settings (including the API key and cached MOSS audio), and appearance
stored in this browser, with confirmation before deleting. Clearing reports completion only after both browser storage
removal and cached MOSS audio deletion finish, and reports partial failures explicitly if IndexedDB audio deletion fails.
Backup, Clear app data, and Bookmarks modal dialogs keep Tab focus inside, make the background inert, close on Escape, and
return focus to the control that opened them.

### Backup and restore

- **Export** downloads `book-of-truth-backup-YYYY-MM-DD.json` (a human-readable, versioned `book-of-truth-backup` JSON
  containing bookmarks with their notes, personal notes, reading position, non-secret read-aloud preferences, and theme).
  Every category field is always written, including explicit empty lists/`null` defaults. If localStorage is blocked,
  unreadable, or holds malformed saved lists/settings/reading positions rather than absent values, export stops and
  shows an error instead of producing a misleading empty backup; editing or merging likewise refuses to overwrite
  unreadable stored bookmark/personal-note arrays (use Clear app data or restore a valid backup to recover).
- **Import** accepts a file from the picker or drag-and-drop. It is validated before anything is written: malformed,
  truncated, foreign, newer-schema, or **incomplete-schema** files (any missing top-level `data` field) are rejected
  untouched without modifying local data. Only explicit empty values (`bookmarks: []`, `personalNotes: []`,
  `lastReading: null`) trigger clearing in **Replace** mode. Invalid/duplicate individual entries are skipped with warnings. You can choose which categories to import and pick **Merge** (adds missing bookmarks, keeps existing
  bookmark notes, updates personal notes only when the incoming note is newer, and only fills unset preferences) or
  **Replace** (overwrites the selected categories).
- Bookmarks, personal notes, reading position, and theme refresh immediately after import. Your **MOSS API key is never
  exported** (and never overwritten or cleared by an import), in either storage mode.

The site is a single-page app: `index.html` loads `src/main.tsx`, which sets up `react-router` routes for `/`,
`/:section`, `/pages/:slug`, `/resources`, `/resources/:slug`, `/search`, `/bookmarks`, and `/notes`. On Vercel, `vercel.json`
rewrites unknown paths (except `/api/*`) to `index.html` so deep links and refreshes work. Archive content is a frozen
local snapshot rendered as HTML; user-authored bookmark and personal notes are stored as plain text and rendered with
React text nodes (never injected HTML).

## Read aloud

Every message page and resource page has a sticky **Listen** bar under the title. It reads the page paragraph by paragraph
(previous/next paragraph, pause, resume, stop), highlights the paragraph being spoken, and scrolls to it only when it is
off-screen. A small play button next to each paragraph starts reading from there.

Two voice engines are available in the **Voice and speed** popover:

- **Browser (built-in)** — the default. Uses the Web Speech API (`window.speechSynthesis`); voices come from the browser
  and operating system, nothing is sent anywhere, and it works offline. Some browser voices are network-backed.
- **MOSS AI** — opt-in per device. Natural neural TTS from `api.moss.cn`, billed by MOSS (CNY 0.20 per 10K characters).
  Paste your own API key from [platform.moss.cn](https://platform.moss.cn/en/app/api-keys); it is kept in
  `sessionStorage` by default, in `localStorage` only when "Remember on this device" is ticked, and is never written to
  backups or logs. Once playback starts, the rest of the message is synthesized in the background and cached in
  IndexedDB so replays are free. With **MOSS voice** set to **Automatic (recommended)**, messages
  from Mary (closed with _Your beloved Mother_ / _Mother of Salvation_, or titled _Mother of
  Salvation_ / _Virgin Mary_) are read with **Iona**, and messages from Jesus (e.g. _Your Jesus_)
  **or any message that cannot be mapped** (such as sign-offs from God the Father or prayers) with
  **Osric** — including when **Continue to the next message** moves between speakers. Picking a
  specific voice in **MOSS voice** uses that voice for every message.

Preferences (`bot-tts-engine`, `bot-tts-voice`, `bot-tts-rate`, `bot-tts-auto-next`, `bot-tts-moss-voice`,
`bot-tts-moss-model`) live in `localStorage`. "Continue to the next message" is off by default; when enabled, finishing a
page navigates to the next message inside the same document (React Router) and loads its blocks into the same speech
engine, so playback continues without tearing the engine down. If the browser blocks autoplay, a **Continue reading**
button appears and nothing loops.

### MOSS proxy

MOSS only allows CORS requests from `localhost`, so the browser talks to a same-origin proxy instead of `api.moss.cn`
directly:

- `api/moss/{speech,voices,config}.ts` — Vercel Functions (production), with field validation, an 8,000-character input
  cap, a model allow-list, a 60 s upstream timeout, and no logging of keys or text. An optional server env var
  `MOSS_API_KEY` lets a deployment provide a shared key (protected by a per-IP token bucket); `/api/moss/config` reports
  whether it is set and the UI then hides the key field.
- `vite.config.ts` mounts the same handlers on `/api/moss/*` in both `npm run dev` and `npm run preview` (via a Vite
  plugin), so local runs match production. The browser engine works without the proxy.
- `PUBLIC_MOSS_PROXY_BASE` overrides the proxy base URL (default `/api/moss`, base-path aware). If the proxy is missing,
  MOSS reports "not available on this deployment" and the browser voice keeps working.

## Where to read

- **Web app (works without an internet connection when served locally):** run `npm run dev` (or build with `npm run build`
  and serve `dist/` with any static file server using SPA fallback rewrites). Hosted access still loads JSON over HTTP.
- **Markdown mirror:** [`book-of-truth/index.md`](book-of-truth/index.md) — one Markdown file per message, organised by
  volume and category, plus [`book-of-truth/resources/`](book-of-truth/resources/README.md) for the downloaded PDFs
  converted to Markdown.
- **Structured data:** [`data/messages.json`](data/messages.json) and [`data/resources.json`](data/resources.json) — all
  pages/resources with titles, dates, categories, HTML and text.
- **Original PDFs:** [`assets/resources/files/`](assets/resources/files/) — the 61 downloadable PDFs from the source
  site's Downloads section.

## Layout

- `src/main.tsx` — router and provider composition.
- `src/app/` — layout and route pages (`HomePage`, `SectionPage`, `MessagePage`, `ResourcesPage`, `ResourcePage`,
  `SearchPage`, `BookmarksPage` (notes, search, kind filter), `NotesPage` (personal notes), `NotFoundPage`).
- `src/components/` — `ListenBar`, `SettingsPopover`, `BlockPlayButtons`, `BookmarkButton`, `ThemeSwitch`,
  `PersonalNoteSection` (editor on message/resource pages), `BackupDialog` (export/import), `ClearDataDialog`
  (selective/complete local data clearing).
- `src/providers/` — `ArchiveProvider` (manifest + data loaders), `BookmarksProvider`, `SpeechProvider` (one long-lived
  `SpeechController` above the router), `ThemeProvider`.
- `src/lib/` — framework-agnostic helpers: `bookmarks`, `personalNotes` / `personalNoteStore` / `usePersonalNotes`,
  `backup` (versioned backup schema, validation, merge/replace apply), `dates`, `markdown`, `paths`, `search`, `types`,
  `data` (fetch, cache, prefetch for `public/data/*`), `bookmarkStore`, `lastReading` and `lastReadingStore` (last reading
  position), `appData` (summary and clearing of app-owned storage categories).
- `src/lib/tts/` — read-aloud core: block extraction from the rendered page, sentence segmentation, the DOM-free
  `SpeechEngine`, the browser adapter, the `SpeechController`, and `moss/` (client, cache, audio adapter, voices).
- `api/moss/` — Vercel Functions proxying MOSS TTS (`/api/moss/speech`, `/api/moss/voices`, `/api/moss/config`).
- `scripts/sync-assets.mjs` — syncs PDFs from `assets/resources/files/` and extracted resource images into
  `public/resources/`.
- `scripts/build-data.mjs` — splits `data/messages.json`, `data/resources.json` and `book-of-truth/resources/*.md` into
  `public/data/{manifest.json,pages/*.json,resources/*.json,search-index.json}`. Each run stages and verifies all output
  in a private temporary folder first, writes only changed files using atomic file replacement (never renaming or
  deleting the watched `public/data` folder itself), removes obsolete per-item JSON only after new indexes are in place,
  and serializes concurrent writers with a lock file (`public/.data.build.lock`) including stale-lock recovery.
- `e2e/` — Playwright specs (smoke, navigation, read-aloud, continuation regression, bookmarks, bookmark/personal notes
  and backup restore, search, resources, MOSS proxy).
- `tests/` — Vitest unit suites and `tests/ui/` component tests.
- `assets/resources/files/` — the original downloadable PDFs (tracked; the crawl tooling is no longer part of this repo,
  so `data/` and `book-of-truth/` are frozen snapshots).

## Notes

- All content is reproduced from the source site; copyright and all rights remain with the original publisher.
- This is an unofficial personal archive, provided as-is, and does not imply endorsement of the content.
- The source site's "Other Book of Truth Prayers" category is empty; it is included for completeness.
- The source site notes on resource downloads: "The file may be downloaded for your personal use. Modifications in any
  form are not permitted." The converted Markdown/HTML is a format conversion for personal offline reading only.
