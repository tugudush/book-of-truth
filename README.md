# Book of Truth — local copy

A complete offline snapshot of the **Book of Truth Mission** website at <https://www.botmission.org/index.php>.

Captured 2026-12-14: 1510 pages (Introduction, Volumes I–V, Crusade Prayers, Litanies) plus 61 downloadable resources.

## Web app (Astro + Vite)

```sh
npm install
npm run dev      # start local Astro dev server (http://localhost:4321)
npm run build    # build static site to dist/
npm run preview  # preview the built dist/ site
npm run typecheck  # run Astro & TypeScript type-checks
npm run check      # alias for typecheck
npm run lint       # run ESLint
npm run format     # format files with Prettier
npm test           # run unit tests
```

Includes full-text client-side search (`/search`) with phrase matching, content/section filters, date-range filtering, and incremental results, local browser bookmarks (`/bookmarks`) stored in `localStorage`, read-aloud on every message and resource page, all volumes/prayers/litanies, the Downloads & Resources section with converted text + original PDFs, and a Light / Dark / System colour-mode switch in the header.

## Read aloud

Every message page and resource page has a sticky **Listen** bar under the title. It reads the page paragraph by paragraph (previous/next paragraph, pause, resume, stop), highlights the paragraph being spoken, and scrolls to it only when it is off-screen. A small play button next to each paragraph starts reading from there.

Two voice engines are available in the **Voice and speed** popover:

- **Browser (built-in)** — the default. Uses the Web Speech API (`window.speechSynthesis`); voices come from the browser and operating system, nothing is sent anywhere, and it works offline. Some browser voices are network-backed.
- **MOSS AI** — opt-in per device. Natural neural TTS from `api.moss.cn`, billed by MOSS (CNY 0.20 per 10K characters). Paste your own API key from [platform.moss.cn](https://platform.moss.cn/en/app/api-keys); it is kept in `sessionStorage` by default, in `localStorage` only when "Remember on this device" is ticked, and is never written to backups or logs. Once playback starts, the rest of the message is synthesized in the background and cached in IndexedDB so replays are free.

Preferences (`bot-tts-engine`, `bot-tts-voice`, `bot-tts-rate`, `bot-tts-auto-next`, `bot-tts-moss-voice`, `bot-tts-moss-model`) live in `localStorage`. "Continue to the next message" is off by default; when enabled, finishing a page opens the next one (via Astro's client-side router, so the document keeps its user activation) and attempts to keep reading, falling back to a **Continue reading** button when the browser blocks speech without a user gesture.

### MOSS proxy

MOSS only allows CORS requests from `localhost`, so the browser talks to a same-origin proxy instead of `api.moss.cn` directly:

- `api/moss/{speech,voices,config}.ts` — Vercel Functions (production), with field validation, an 8,000-character input cap, a model allow-list, a 60 s upstream timeout, and no logging of keys or text. An optional server env var `MOSS_API_KEY` lets a deployment provide a shared key (protected by a per-IP token bucket); `/api/moss/config` reports whether it is set and the UI then hides the key field.
- `astro.config.mjs` mounts the same handlers on `/api/moss/*` in `npm run dev` (via a Vite plugin). `astro preview` does not run that hook, so use `npm run dev` or `vercel dev` to exercise MOSS locally; the browser engine works without the proxy.
- `PUBLIC_MOSS_PROXY_BASE` overrides the proxy base URL (default `/api/moss`, base-path aware). If the proxy is missing, MOSS reports "not available on this deployment" and the browser voice keeps working.

## Where to read

- **Web app:** run `npm run dev` (or build with `npm run build` and serve `dist/`).
- **Markdown mirror:** [`book-of-truth/index.md`](book-of-truth/index.md) — one Markdown file per message, organised by volume and category, plus [`book-of-truth/resources/`](book-of-truth/resources/README.md) for the downloaded PDFs converted to Markdown.
- **Structured data:** [`data/messages.json`](data/messages.json) and [`data/resources.json`](data/resources.json) — all pages/resources with titles, dates, categories, HTML and text.
- **Original PDFs:** [`assets/resources/files/`](assets/resources/files/) — the 61 downloadable PDFs from the source site's Downloads section.

## Layout

- `src/` — Astro pages, layouts, components, styles, and TypeScript archive/markdown helpers.
- `src/lib/tts/` — read-aloud core: block extraction from the rendered page, sentence segmentation, the DOM-free `SpeechEngine`, the browser adapter, the vanilla `SpeechController`, and `moss/` (client, cache, audio adapter, voices).
- `api/moss/` — Vercel Functions proxying MOSS TTS (`/api/moss/speech`, `/api/moss/voices`, `/api/moss/config`).
- `scripts/sync-assets.mjs` — syncs PDFs from `assets/resources/files/` and extracted resource images into `public/resources/` before `dev`/`build`.
- `assets/resources/files/` — the original downloadable PDFs (tracked; the crawl tooling is no longer part of this repo, so `data/` and `book-of-truth/` are frozen snapshots).

## Notes

- All content is reproduced from the source site; copyright and all rights remain with the original publisher.
- This is an unofficial personal archive, provided as-is, and does not imply endorsement of the content.
- The source site's "Other Book of Truth Prayers" category is empty; it is included for completeness.
- The source site notes on resource downloads: "The file may be downloaded for your personal use. Modifications in any form are not permitted." The converted Markdown/HTML is a format conversion for personal offline reading only.
