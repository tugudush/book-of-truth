# Read aloud (Web Speech API + MOSS AI) — implementation plan

Status: **implemented** — speech core, reader UI, MOSS engine, Vercel Functions proxy, per-block buttons and tests are in
place. Working branch: `feature/read-aloud`.

## Progress

### 2026-12-31 — Implementation complete

- **Speech core** (`src/lib/tts/`): `types.ts`, `text.ts`, `extract.ts`, `segments.ts`, `voices.ts`, `engine.ts`
  (block-based, plus an `onStarted` hook used by the continuation watchdog), `browser.ts`. Unit tests in
  `tests/tts-{text,voices,segments,extract,engine}.test.mjs`, including corpus sweeps over all 1,510 message pages.
- **Reader UI**: `settings.ts`, `highlight.ts`, `controller.ts` (vanilla `SpeechController`), `ListenBar.astro`, styles
  in `global.css`, and the bar wired into `pages/[slug].astro` and `resources/[slug].astro`. Tests in
  `tests/tts-{settings,controller}.test.mjs`.
- **MOSS engine**: `src/lib/tts/moss/{settings,client,cache,adapter,voices,voiceFilters,support}.ts` with tests in
  `tests/tts-moss-{client,cache,adapter,voices}.test.mjs`.
- **Proxy**: `api/moss/{_shared,config,speech,voices}.ts` as Vercel Functions; `astro.config.mjs` mounts the same
  handlers on `/api/moss/*` in dev via a Vite plugin (`configureServer`). Verified on `npm run dev`:
  `GET /api/moss/config` → `{"serverKey":false}` and `POST /api/moss/speech` without a key → `401 moss_key_missing`.
  `astro preview` does **not** run the Vite plugin hook, so `/api/moss/*` is 404 there (see §7.7); no `vercel.json` is
  needed (see §5.1).
- **Per-block "Read from here" buttons** (phase 4) were implemented together with the bar: appended to block elements,
  or inserted inline after the last text node when one `<p>` holds several `<br><br>` paragraphs.
- **Verification**: `npm test` (89 passing), `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm run build`
  (1,540 pages) and `npx astro build --base /bot/` all pass. Browser check on `npm run dev` (Playwright): the bar
  renders (14 paragraphs on `first-message-from-the-virgin-mary`), browser voices populate the select, Listen → Pause →
  Resume → Stop updates the label and controls, the CSS Custom Highlight applies while playing and clears on stop, and
  the per-block button for paragraph 3 starts at "Paragraph 3 of 14". The resource page `holy-rosary.64` reports 156
  paragraphs with 156 per-block buttons.
- **Title merged into the first block**: `MessagePage` and `ResourcePage` pass the page title with the speech page, and
  `withLeadingTitle` attaches it as a `lead` on the first block. The title is spoken together with the opening text in
  the same utterance (no separate block, audio clip, or per-block button).
- **Bug found and fixed during verification**: the browser adapter passed a plain voice descriptor to
  `SpeechSynthesisUtterance.voice`, which the DOM rejects; `browser.ts` now resolves the real `SpeechSynthesisVoice`
  from `speechSynthesis.getVoices()` by `voiceURI`.
- **Not done here**: the manual audio matrix in §9.2 (audible output, cross-browser voice behaviour, a real MOSS key,
  Vercel production deployment) cannot be verified in this environment.

Decisions confirmed with the repository owner on 2026-12-31 (see §12):

- **Deployment:** production runs on **Vercel**, so the MOSS proxy is a set of Vercel Functions under `api/moss/`, with a
  dev middleware mounting the same handlers locally (`astro preview` does not run it).
- **Scope:** the 1,510 message pages **and** the 18 parsed resource pages.
- **Continuation:** reading on to the next message is attempted after a full page load, with a graceful fallback when
  the browser blocks speech without a user gesture.

Reference implementation: [`tugudush/bible-journey`](https://github.com/tugudush/bible-journey) (private), which already ships a
read-aloud feature with a browser engine (Web Speech API) and a MOSS AI engine. This plan ports the parts that fit this
repository and replaces the parts that do not (React hook + SPA routing vs. static Astro pages; verse units vs. paragraph
blocks).

## 1. Goals and constraints

### Goals

1. Read the current message or resource page aloud from the top, block by block (paragraph), with play / pause / resume /
   stop and previous / next block.
2. Offer two engines behind one control set: **Browser (Web Speech API)** — the default, offline, free — and
   **MOSS AI** (neural TTS at `api.moss.cn`) as an opt-in per device.
3. Highlight the block being spoken and scroll it into view only when it is off-screen.
4. Let the reader pick engine, voice, and speed (0.5×–2×), persisted locally like the existing theme and bookmarks.
5. Optionally continue to the next message when a page finishes, and fall back to a visible "Continue reading" action
   whenever the browser refuses to start speech without a user gesture (§7.14).
6. Degrade cleanly: no speech controls when nothing can speak; a clear message (never a silent failure) when MOSS is
   unavailable, unauthorised, out of credit, rate-limited, or offline.
7. Keep the archive static, dependency-free, base-path safe, and testable with the existing `node --test` setup.

### Constraints

- `astro.config.mjs` sets `output: 'static'`; there is **no adapter, no server, and no `vercel.json`** in the repo.
  Production is on Vercel (confirmed), so the MOSS proxy is added as Vercel Functions plus a dev middleware — see §5.1
  and §7.7. `vercel.json` is not required: Vercel's zero-config Astro preset serves `dist/` and deploys the root `api/`
  directory as Node.js Functions at `/api/*`; a catch-all rewrite would be the only thing that could shadow it.
- The build output must stay static: adding a proxy must not switch the site to server rendering or add an adapter.
- No new runtime dependencies. Browser APIs only: `speechSynthesis`, `fetch`, `Blob`, `URL.createObjectURL`,
  `HTMLAudioElement`, `IndexedDB`, `crypto.subtle`, `AbortController`, `CSS.highlights`.
- Client code must stay DOM-light and unit-testable: tests run under `node --test tests/*.test.mjs` with **no jsdom**, so
  every DOM/browser seam has to be injectable (same pattern as [`StorageLike`](../../src/lib/bookmarks.ts)).
- Base path support (`import.meta.env.BASE_URL`, [`withBase`](../../src/lib/paths.ts)) must survive; the read-aloud code
  must not hard-code root-relative URLs.
- Never store, log, or commit a MOSS API key. Never send page text anywhere unless the reader has explicitly chosen the
  MOSS engine.

### Non-goals

- Replacing the Web Speech API or making MOSS the default engine.
- Word-level highlighting (neither engine exposes usable timings for it).
- Background / lock-screen playback, Media Session, service-worker audio.
- Pre-generated or server-stored audio; server-side accounts; usage analytics.
- Languages other than English in v1 (see §11).
- Reading page chrome (breadcrumbs, meta row, bookmark button, pager, footer) or search results.

## 2. What the reference implementation gives us

Read and summarised from `tugudush/bible-journey` (branch `main`). Paths below are theirs, not ours.

| Reference path                                      | What it does                                                                                                                                                                                                                  | Reuse                                                  |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `src/lib/tts/types.ts`                              | `SpeechStatus`, `SpeechEngineKind`, `SpeechSegment`, `SpeechError(Code)`, `SpeechSettings`, char limits                                                                                                                       | Port                                                   |
| `src/lib/tts/engine.ts`                             | `SpeechEngine`: queue, state machine, generation counter, deferred start, 10 s `resume()` heartbeat, pause = cancel + restart segment, item jumps, optional `prefetch`, buffering flag, error mapping                         | Port nearly verbatim                                   |
| `src/lib/tts/text.ts`                               | `normalizeSpeechText`, entity decoding, HTML → speech text, commentary abbreviation expansion                                                                                                                                 | Port the generic half; drop commentary-specific rules  |
| `src/lib/tts/segments.ts`                           | `splitIntoUtterances(text, maxChars)`: sentence split with abbreviation guard, comma groups, word fallback, greedy packing, join-invariant                                                                                    | Port; replace verse units with block units             |
| `src/lib/tts/voices.ts`                             | `sortVoices`, `pickVoice`, `describeVoice`                                                                                                                                                                                    | Port                                                   |
| `src/lib/tts/browser.ts`                            | `isSpeechSupported`, `createBrowserSpeechEngine` (real `SpeechSynthesisUtterance` behind the `SpeechSynthesisLike` seam)                                                                                                      | Port                                                   |
| `src/lib/tts/moss/settings.ts`                      | Model IDs, `MOSS_LANGUAGE`, proxy base, timeouts, concurrency limit, cache limits                                                                                                                                             | Port                                                   |
| `src/lib/tts/moss/client.ts`                        | `MossTtsClient`: `synthesize` / `listVoices` / `fetchConfig`, bearer auth, timeout + single retry, HTTP → error-code mapping, response-shape validation                                                                       | Port                                                   |
| `src/lib/tts/moss/cache.ts`                         | Memory LRU in front of an IndexedDB LRU; SHA-256 (FNV-1a fallback) key over `model·voiceId·language·text`; all IDB operations time-boxed and failure-tolerant                                                                 | Port                                                   |
| `src/lib/tts/moss/adapter.ts`                       | `SpeechSynthesisLike` over MOSS: fetch → `Blob` → object URL → `HTMLAudioElement`, `playbackRate` + `preservesPitch`, whole-message background prefetch, in-flight dedupe, abort on cancel, request-id guards, URL revocation | Port                                                   |
| `src/lib/tts/moss/voices.ts`, `voiceFilters.ts`     | Voice parsing/sorting/picking, English-only filter, narration-first defaults, 100-per-page cursor pagination, voice-ID lookup                                                                                                 | Port                                                   |
| `api/moss/{_shared,config,speech,voices}.ts`        | Stateless same-origin proxy: field whitelist, 8,000-char input cap, model allow-list, client key → server-env key resolution, per-IP token bucket in shared-key mode, 60 s upstream timeout, no logging                       | Port as Vercel Functions (§5.1, §7.7)                  |
| `src/features/reader/useSpeech.ts`, `ListenBar.tsx` | React binding and UI (engine select, key field, voice/model pickers, speed, error strip, buffering state)                                                                                                                     | Re-implement as a vanilla controller + Astro component |
| `docs/text-to-speech/{web-speech-api,moss}/plan.md` | Their design rationale, verified browser/API facts, decisions, risks                                                                                                                                                          | Use as source; re-verify facts before implementing     |

What does **not** transfer:

- **Auto-continue to the next chapter.** Their reader is a SPA, so "queue end → navigate → keep speaking" happens inside
  one document. Here we use Astro's `<ClientRouter />` (static pages, client-side swap) so the same flow keeps the
  document's user activation; it still degrades to a visible "Continue reading" action when the browser blocks speech
  (§7.14).
- **Verse-level units and per-verse play buttons.** Our pages have no verse markup; the natural unit is the paragraph
  block (§7.1).
- **Their `storage.ts` / `backup.ts` / data-category wiring.** This repo has no backup feature; persistence is a handful
  of `localStorage` keys (§7.11).

## 3. State before implementation and evidence in this repo

- **Static Astro site, no backend yet.** [`astro.config.mjs`](../../astro.config.mjs) is `output: 'static'`; `package.json`
  has one dependency (`astro`) and scripts `dev` / `build` / `preview` / `check` / `lint` / `format` / `test`. There is no
  `vercel.json`, no adapter, and no CI workflow in the repo. Production is deployed on **Vercel** (confirmed by the
  owner, 2026-12-31), which is what makes a same-origin MOSS proxy possible (§5.1).
- **How the reference handles dev vs production.** `bible-journey` deploys `api/moss/*.ts` as Vercel Functions and mounts
  the same handlers in dev/preview through a small Vite plugin (`configureServer` / `configurePreviewServer` in
  `vite.config.ts`), so local development exercises exactly the production validation, key resolution, and rate limiting.
  The same shape is used here (§7.7), with one difference: `astro preview` does not invoke the Vite preview hook, so only
  `npm run dev` runs the handlers locally.
- **Message bodies are flat HTML with `<br><br>` paragraphs.** Across all 1,510 pages in `data/messages.json`, `bodyHtml`
  contains only `<br>` (36,053), `<b>` (6,214), `<i>` (1,051), `<font>` (176) and `<p>` (3); 1,498 of 1,510 pages separate
  paragraphs with a double `<br>`, and the only entity present is `&nbsp;` (24 occurrences). One page has up to 98 `<br>`
  runs. Consequence: `bodyText` (already flattened to single spaces) loses paragraph structure, so the read-aloud queue
  must be derived from the rendered `<article>` in the browser, not from `bodyText`.
- **Sizes.** 1,510 pages, 3,742,071 characters of body text, average 2,478, minimum 249 (`crusade-prayer-10`), maximum
  9,134 (`2011-year-of-the-purification`). Queues are therefore small (tens to low hundreds of utterances per page).
- **Resource pages use real block markup.** [`renderResourceMarkdown`](../../src/lib/markdown.ts) emits `h2`–`h6`, `p`
  (with `<br>` for hard breaks), `ul`/`li`, `table`, and `figure.res-img`/`img`. 18 resources render as pages
  ([`resources/[slug].astro`](../../src/pages/resources/[slug].astro)); the other 43 are direct PDF downloads and have no
  page to read. 43 of the 62 resource Markdown files contain images and 5 contain tables. All 18 parsed resources are
  English.
- **Page templates.** [`pages/[slug].astro`](../../src/pages/pages/[slug].astro) renders `<h1>` + a `.meta-row`
  (date, original link, [`BookmarkButton`](../../src/components/BookmarkButton.astro)) + `<article set:html>` + a pager
  with `prev` / `next` neighbours. Resource pages have the same shape.
- **Existing client-script conventions.** [`BaseLayout.astro`](../../src/layouts/BaseLayout.astro) and
  [`BookmarkButton.astro`](../../src/components/BookmarkButton.astro) ship small `<script>` modules that import
  `../lib/*.ts`; preferences live in `localStorage` under `bot-theme` and `bot-bookmarks`, and cross-component updates
  use a `CustomEvent` (`bot:bookmarks-changed`). Styling is plain CSS with tokens in
  [`global.css`](../../src/styles/global.css) (`--bg`, `--panel`, `--ink`, `--muted`, `--accent`, `--accent-soft`,
  `--rule`, `--mark`) plus `[data-theme='dark']` and a `prefers-color-scheme` fallback.
- **Tests.** `npm test` runs `node --test tests/*.test.mjs`; the suites import TypeScript modules directly
  (`../src/lib/bookmarks.ts`) and use hand-written fakes (`createMemoryStorage`). There is no jsdom and no e2e runner.
- **No existing speech/TTS code** anywhere in `src/` or `tests/` before this change; the new modules and tests are listed
  in §6 and the Progress section.

## 4. Verified external facts

### 4.1 Web Speech API behaviour (from the reference plan, verified 2026-12-29; re-verify during implementation)

| Constraint                                                                                     | Effect on the design                                                                                                      |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `speechSynthesis` / `SpeechSynthesisUtterance` are missing in some WebViews and Linux builds   | Feature-detect once; render no controls when absent; keep the synth injectable for tests                                  |
| `getVoices()` is async in Chrome/Edge (`voiceschanged`); Safari may not fire the event         | Read voices on mount, on `voiceschanged` (or `onvoiceschanged`), and once after ~250 ms; fall back to the browser default |
| Chrome cuts a single utterance off after ~15 s                                                 | Split into ≤ 160-character sentence-sized utterances **and** run a 10 s `resume()` heartbeat while playing                |
| Chrome can drop `speak()` called synchronously after `cancel()`                                | Start every utterance from `setTimeout(…, 0)`; ignore callbacks from cancelled utterances via a generation counter        |
| `pause()` / `resume()` is unreliable on Chrome for Android and Safari                          | Never rely on them: pause = `cancel()` + keep the segment index; resume re-speaks that segment                            |
| `cancel()` fires `error` with `interrupted` / `canceled` and may still fire `end`              | Treat both as expected; ignore them when the generation is stale                                                          |
| `not-allowed` when playback starts without a user gesture (iOS Safari) or is blocked by policy | Every entry point is a click; surface a clear, dismissible message                                                        |
| Speech stops when the tab is hidden or the page unloads                                        | Cancel on `pagehide` and on teardown; do not promise background playback                                                  |
| Some voices are network-backed                                                                 | Say in the settings popover that voices come from the browser/OS and some need a connection                               |
| `voiceURI` is the stable voice identifier                                                      | Persist `voiceURI`, resolve it against the current `getVoices()` list, fall back to automatic when gone                   |

### 4.2 MOSS AI API (reference plan, verified 2026-12-29/30; spot-checked against `platform.moss.cn` docs on 2026-12-31)

| Topic         | Fact                                                                                                                                                                                                                                                                          | Effect on the design                                                                                                 |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Endpoint      | `POST https://api.moss.cn/v1/audio/speech`, `Authorization: Bearer <key>`                                                                                                                                                                                                     | Proxy forwards this path unchanged                                                                                   |
| Models        | `moss-tts-2.0-pro-preview` (default, most natural), `moss-tts-2.0-flash-preview` (faster); older 1.5/1.0 IDs exist                                                                                                                                                            | Allow-list the model IDs; default Pro, Flash selectable                                                              |
| Billing       | CNY 0.20 per 10,000 input characters (4 credits / 10K), same for Pro and Flash                                                                                                                                                                                                | Show the cost in the UI; cache audio so replays are free. Whole archive ≈ CNY 75; average page ≈ CNY 0.05            |
| Rate limits   | 70 requests/minute, 30,000 requests/day, concurrency 4 (shared across model endpoints)                                                                                                                                                                                        | Packed segments (one request per ~600 chars), one prefetch in flight at a time, no automatic retry on 429            |
| Request body  | Required `model`, `input`, `voice_id`; optional `language` (full English name), `response_format` (`mp3` recommended), `delivery_method` (`audio` = binary body, `url` = JSON), `stream`, `stream_format` (`audio`/`sse`), `expected_duration_sec`                            | v1: non-streaming `response_format: "mp3"`, `delivery_method: "audio"`, `language: "English"`                        |
| Input control | `[pause 0.8s]` inserts a 0.1–10 s pause; IPA / Pinyin pronunciation control                                                                                                                                                                                                   | Available later; not injected in v1                                                                                  |
| Limits        | 32,768-token context, up to 7,500 output tokens                                                                                                                                                                                                                               | Cap MOSS chunks at ~600 characters: far from the output ceiling and still inside the proxy's 60 s upstream timeout   |
| Voices        | `GET /v1/audio/voices/public` with `language`, `accent`, `gender`, `age_range`, `scene_tags`, `style_tags`, `tone`, `keyword`, `limit` (≤ 100 — 150 fails upstream with 502), `after` cursor, `has_more`; ~1,000 English voices measured on 2026-12-30                        | Filterable browser: always `language=en-US`, default `scene_tags=narration_knowledge`, 100 per page with "Load more" |
| Errors        | JSON `{ error: { message, type, param, code } }`; 401 `authentication_error`, 403 `permission_error`, 402 `billing_error` / `insufficient_credits`, 404 `voice_not_found`, 429 `rate_limit_error` / `rate_limit_exceeded` / `concurrency_limit_exceeded`, 5xx, 400 validation | Map to user-facing messages and stop playback cleanly (§7.13)                                                        |
| **CORS**      | `OPTIONS` from `localhost` / `127.0.0.1` succeeds; every other origin (including the reference's production domain) gets `403` with no CORS headers                                                                                                                           | **A deployed browser cannot call `api.moss.cn` directly. A same-origin proxy is mandatory.**                         |
| Streaming     | `stream: true` returns raw PCM (`stream_format: "audio"`) or SSE events                                                                                                                                                                                                       | Not used in v1; prefetch + MP3 covers paragraph-sized segments                                                       |
| Key guidance  | MOSS docs: do not put the API key in client-side code or commit it                                                                                                                                                                                                            | Bring-your-own-key in the browser, forwarded per request by a stateless proxy; optional server env key               |

## 5. Key decisions and open questions

### 5.1 MOSS transport (decided: Vercel Functions)

Because of the CORS fact in §4.2, MOSS only works in production if something same-origin forwards the request. The options
considered are recorded below; **option A is chosen** because production runs on Vercel.

| Option                                        | What it means                                                                                                                                                                          | Cost / risk                                                                                                                                      |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **A. Functions on the current host** (chosen) | Add `api/moss/{speech,voices,config}.ts` as Vercel Functions plus a dev middleware (`configureServer`) that mounts the same handlers, so `npm run dev` serves the production code path | Host is Vercel, so this works; confirm after deploy that the framework preset serves `api/*` next to the static output (no `vercel.json` needed) |
| **B. Separate tiny proxy**                    | A small standalone worker (Cloudflare Worker, etc.) in its own repo; the site points at it through a build-time env var                                                                | Extra deployment to own; simplest for a purely static host; needs CORS headers for the site origin                                               |
| **C. No proxy**                               | Ship browser-engine-only read-aloud; MOSS stays unavailable and the UI says so                                                                                                         | Zero risk, zero MOSS value; acceptable as the fallback that must exist anyway                                                                    |

**Decision (2026-12-31): option A.** `api/moss/{speech,voices,config}.ts` are deployed as Vercel Functions, and a Vite
plugin mounts the same handlers in `npm run dev` (`astro preview` does not run the plugin hook; see §7.7). The client
still talks to a configurable base URL (`PUBLIC_MOSS_PROXY_BASE`, defaulting to a base-path-aware `/api/moss`), so **B**
remains a configuration change for anyone self-hosting, and **C** — graceful `moss-unavailable` degradation — must exist
regardless, because a static deployment, a preview URL without functions, or a proxy outage all produce HTML instead of
audio.

Verification status: the dev middleware was verified locally (`GET /api/moss/config` → `{"serverKey":false}`,
`POST /api/moss/speech` without a key → `401 moss_key_missing`). The Vercel production deployment has not been verified
here; after the first deploy check that `GET /api/moss/config` returns JSON (not the HTML 404 page) and that
`POST /api/moss/speech` without a key returns `401 moss_key_missing`. No `vercel.json` is required — see §7.7 for the
optional `functions.maxDuration` entry.

### 5.2 Key handling

Bring-your-own-key: the reader pastes a MOSS key into the settings popover; it is kept in `sessionStorage` by default and
in `localStorage` only when "Remember on this device" is ticked; "Forget key" clears both. The key is never written to
the repo, never placed in a URL, never logged, and never included in any export (this repo has no backup feature). An
optional deployment mode reads `MOSS_API_KEY` from the server environment and hides the key field when
`/api/moss/config` reports `serverKey: true`; in that mode the proxy applies a per-IP token bucket.

### 5.3 Scope of v1

- **In:** the 1,510 message pages (`/pages/[slug]`) **and** the 18 parsed resource pages (`/resources/[slug]`), which are
  all English.
- **Out:** the 43 direct-download resources (no page to read), images and their alt text, and any non-English text.
- Resource pages need the same block extraction, with the extra block kinds their markup produces (headings, list items,
  table rows) — see §7.1.

### 5.4 Units

The unit is the **block**: a paragraph (a run of content between double `<br>`s or block elements), a heading, a list
item, or a table row. The page `<h1>` is not read: playback starts at the message or resource content, and page chrome
is never read.

## 6. Architecture

```text
src/lib/tts/
  types.ts        # SpeechStatus, SpeechEngineKind, SpeechSegment, SpeechError(Code), SpeechSettings, limits
  extract.ts      # DOM → SpeechBlock[] (block boundaries, node ranges for highlighting); works on a tiny NodeLike seam
  text.ts         # normalizeSpeechText, decodeEntities, htmlToSpeechText (pure)
  segments.ts     # splitIntoUtterances(text, maxChars), buildBlockSegments(blocks, maxChars) (pure)
  voices.ts       # sortVoices, pickVoice, describeVoice (pure)
  engine.ts       # SpeechEngine: queue, state machine, generation counter, heartbeat, prefetch hook (DOM-free)
  browser.ts      # isSpeechSupported, createBrowserSpeechEngine (wraps window.speechSynthesis)
  settings.ts     # load/save of the bot-tts-* preference keys, rate clamping, key storage helpers
  controller.ts   # vanilla equivalent of the reference useSpeech hook: support detection, voices, queue, engine switching, errors, teardown
  highlight.ts    # CSS Custom Highlight API with a <mark> fallback; blockElement() for scrolling
  moss/
    settings.ts   # model IDs, language, proxy base, timeouts, concurrency, cache limits
    client.ts     # MossTtsClient: synthesize / listVoices / fetchConfig, auth, timeout, retry, error mapping
    cache.ts      # memory LRU + IndexedDB LRU, hashed keys, time-boxed IDB calls, silent degradation
    adapter.ts    # SpeechSynthesisLike over MOSS: fetch → Blob → object URL → HTMLAudioElement, prefetch, abort, revoke
    voices.ts     # parse/sort/pick/describe MOSS voices
    voiceFilters.ts # English-only filters, narration-first defaults, cursor pagination, voice-ID lookup
    support.ts    # isMossSupported(): fetch, Blob, Audio and object URLs
src/components/
  ListenBar.astro     # sticky bar + settings popover + error strip + per-block buttons (client script imports ../lib/tts/*)
src/pages/pages/[slug].astro      # renders ListenBar with slug + next
src/pages/resources/[slug].astro  # renders ListenBar (no next)
src/styles/global.css # bar, popover, highlight, per-block button, focus and dark-theme styles (existing tokens)
README.md         # read-aloud + MOSS proxy documentation
api/moss/         # Vercel Functions (decided — see §5.1 and §7.7)
  _shared.ts      # key resolution, field whitelist, size caps, upstream timeout, per-IP bucket
  speech.ts       # POST /api/moss/speech  → POST https://api.moss.cn/v1/audio/speech
  voices.ts       # GET  /api/moss/voices  → GET  https://api.moss.cn/v1/audio/voices/public
  config.ts       # GET  /api/moss/config  → { serverKey: boolean }
astro.config.mjs  # Vite plugin mounting the same handlers on /api/moss/* in `npm run dev` only (`astro preview` does not run the hook)
vercel.json       # not added — not required; see §7.7 for the optional `functions.maxDuration` entry
tests/
  tts-text.test.mjs, tts-segments.test.mjs, tts-voices.test.mjs, tts-engine.test.mjs,
  tts-extract.test.mjs, tts-settings.test.mjs, tts-controller.test.mjs, tts-moss-client.test.mjs,
  tts-moss-cache.test.mjs, tts-moss-adapter.test.mjs, tts-moss-voices.test.mjs
```

```mermaid
flowchart LR
  PAGE[pages/[slug].astro] --> LB[ListenBar.astro]
  LB --> CT[tts/controller.ts]
  CT --> EX[extract.ts + segments.ts]
  CT --> BE[SpeechEngine + browser adapter]
  CT --> ME[SpeechEngine + MOSS adapter]
  BE --> SYN[window.speechSynthesis]
  ME --> MC[MossTtsClient]
  MC --> CACHE[MossAudioCache memory + IndexedDB]
  MC --> AUDIO[HTMLAudioElement]
  MC --> PROXY[/api/moss/*]
  PROXY --> MOSS[api.moss.cn/v1]
  LB --> ART[article highlight + auto-scroll]
```

`SpeechEngine` stays DOM-free and framework-free, exactly as in the reference: it receives a `SpeechSynthesisLike`
adapter plus plain utterance descriptors and reports `onStatusChange`, `onSegmentChange`, `onQueueEnd`, `onError`,
`onBufferingChange`. Both adapters are exercised with fakes, so no test touches the network, real audio, or a DOM.

## 7. Detailed design

### 7.1 Block extraction (`extract.ts`)

- Input: the rendered `<article>` element (message pages) or `.resource-article` (resource pages), plus optionally the
  `<h1>`.
- Walk the tree and emit blocks in document order:
  - a block-level element (`p`, `h1`–`h6`, `li`, `blockquote`, `figcaption`, `pre`, `div`, `section`, `article`, `ul`,
    `ol`, `table`, `thead`, `tbody`, `tfoot`, `dl`, `dt`, `dd`, `main`, `header`, `footer`, `aside`) starts a new block;
  - `tr` is handled specially: each cell's inline text is collected and the row becomes one block joined with ", ";
  - inside a block, two or more consecutive `<br>` elements (ignoring whitespace between them) also end the block; a
    single `<br>` is a soft line break and becomes a space;
  - `img`, `figure`, `svg`, `script`, `style`, `noscript`, `template`, `head`, `iframe`, `audio`, `video`, `picture`,
    `canvas`, `form`, `select`, `input`, `textarea`, `button` and `nav` are skipped (no alt-text reading in v1);
  - blocks with no speakable text are dropped; the surviving blocks are re-indexed contiguously (`0…n−1`) in document
    order, so `SpeechBlock.index` is the position in the returned list and matches the `blockIndex` on segments.
- Each block records the DOM text-node slices it covers (`ranges`: node, start, end) so the highlighter can highlight it
  without re-parsing.
- The walker works against a minimal `NodeLike` interface (`nodeType`, `nodeName`, `childNodes?`, `data?`) so unit tests
  can feed a small hand-built tree, in the same spirit as `StorageLike` in
  [`bookmarks.ts`](../../src/lib/bookmarks.ts).
- Only the content element is passed as the root, so the page `<h1>` gets no block or per-block button. The page title
  is passed separately and attached by `withLeadingTitle` as the first block's `lead`, so it is spoken as part of that
  block's opening utterance rather than as its own audio.
- Nothing is read from `bodyText`; the DOM is the single source of truth for what is displayed and therefore for what is
  spoken.

### 7.2 Text normalisation (`text.ts`)

- Collapse whitespace runs (including `&nbsp;` and stray newlines from the source HTML) to single spaces and trim.
- Normalise typographic characters that TTS engines read badly: `’` → `'`, `“”` → `"`, `–`/`—` → ", " or " to " between
  digits, `…` kept as `...`.
- Decode entities; strip any residual tags.
- **No wording changes.** No abbreviation expansion, no number rewriting, no removal of parentheticals — these are
  messages of record and the spoken text must match the page.
- Guard the sentence splitter against the patterns that actually occur in this corpus: decimals and times (`3.30pm`),
  ellipses (`Pause….`), initials and short titles (`St.`, `Mt.`), and the `figures* (see end of Message)` style markers.

### 7.3 Segmentation (`segments.ts`)

- Port `splitIntoUtterances(text, maxChars)` from the reference: split after `.` `?` `!` `;` `:` when followed by
  whitespace and not an abbreviation; greedily pack sentences up to `maxChars`; fall back to comma groups, then to
  words; never split a word.
- `buildBlockSegments(blocks, maxChars, { packBlocks, startBlockIndex })` returns `SpeechSegment[]` with
  `{ kind: 'block', blockIndex, blockEndIndex, text, isStart }`, where `isStart` marks the first utterance of a block
  (used by previous/next block).
- **Block packing (MOSS only, `packBlocks: true`):** consecutive blocks are merged into one utterance while the joined
  text stays within `maxChars`, so a message is a handful of MOSS requests instead of one per paragraph. A segment
  then covers `blockIndex … blockEndIndex`; the highlight and scroll span every packed block while the counter shows
  the first one. A block longer than the limit is split on its own and never merged with its neighbours.
- **`startBlockIndex`:** starting from a block ("Read from paragraph N", per-block button) forces a segment boundary
  at that block, so playback always begins exactly at the requested paragraph.
- Limits: **160 characters** for the browser engine (Chrome's ~15 s cutoff), **600 characters** for MOSS (fewer
  round trips, well under the output-token ceiling, and one request stays inside the proxy's 60 s upstream timeout even
  when MOSS is slow). The browser engine does not pack blocks: its utterances are not network requests, so per-paragraph
  utterances keep paragraph-level highlighting.
- A block's optional `lead` (the page title) is spoken in the same first utterance as the block's opening words, cutting
  the body at a word boundary to stay within `maxChars`; only a title that alone fills the limit falls back to normal
  splitting.
- Tested invariant: joining a block's segment texts with single spaces reproduces the normalised block text (prefixed by
  the lead when present).
- Expected shape: an average 2,478-character page yields roughly 20–40 blocks and 30–60 browser utterances; the longest
  page (9,134 characters) stays well within a few hundred utterances. Measured examples: `first-message-from-the-virgin-mary`
  yields 14 blocks (the title is read with the first block); the `holy-rosary.64` resource page yields 156 blocks.

### 7.4 Engine (`engine.ts`)

Port as-is, with the group key changed from verse/note to `blockIndex`:

```ts
export type SpeechStatus = 'idle' | 'playing' | 'paused';
export type SpeechEngineKind = 'browser' | 'moss';

export interface SpeechSegment {
  kind: 'block';
  blockIndex: number;
  text: string; // exact text sent to the synthesiser
  isStart: boolean; // first utterance of its block
}

export interface SpeechSynthesisLike {
  speak(utterance: SpeechSynthesisUtteranceLike): void;
  cancel(): void;
  resume(): void;
  getVoices(): readonly SpeechVoiceLike[];
  prefetch?(utterances: readonly SpeechSynthesisUtteranceLike[]): void;
  buffersAudio?: boolean;
}
```

`SpeechEngineOptions` also carries `onStarted?: () => void`, fired on the utterance's first `onstart`; the controller uses
it to confirm that an attempted cross-page continuation actually began playing.

Behaviour to preserve exactly (each one is a regression risk if simplified):

- generation counter captured by every callback and checked before acting, incremented on every cancel;
- `speak()` deferred by `setTimeout(…, 0)` so Chrome's `cancel()` has settled;
- 10 s heartbeat calling `synth.resume()` while playing (no-op for the MOSS adapter);
- pause = cancel + keep index; resume re-speaks the current segment; stop resets to idle;
- `setRate` / `setVoice` restart the current segment when playing;
- `nextBlock()` / `previousBlock()` jump to the next/previous segment with `isStart === true` and a different
  `blockIndex` (previous from mid-block restarts the current block first);
- `prefetch` is called once the first segment's audio starts playing (not while it is still being synthesized), with every remaining descriptor of the message;
- `interrupted` / `canceled` errors end quietly; anything else stops playback and reports a mapped `SpeechError`;
- `dispose()` cancels, clears timers, and ignores later calls.

### 7.5 Browser adapter and voices (`browser.ts`, `voices.ts`)

- `isSpeechSupported()` = `window.speechSynthesis` present and `SpeechSynthesisUtterance` is a function.
- The adapter creates a real `SpeechSynthesisUtterance` per descriptor, resolves the descriptor's `voiceURI` back to a
  real `SpeechSynthesisVoice` from `speechSynthesis.getVoices()` (assigning a plain descriptor object to `.voice` throws
  a `TypeError`), and forwards `onend` / `onerror(event.error)` / `onstart`; the engine never sees DOM speech types.
- Voice list: read on mount, on `voiceschanged` (with `onvoiceschanged` fallback), and once after 250 ms.
- `pickVoice`: saved `voiceURI` → local English default → first local English → first English → `null` (browser default).
- `sortVoices` dedupes by `voiceURI` (Chrome reports duplicates), English first, local before network, then by name.
- `describeVoice` renders `Name (en-US)` / `Name (en-US, network)` for the select options.

### 7.6 MOSS engine (`moss/*`)

- **Client.** `synthesize({ text, voiceId, model, language, signal })` POSTs
  `{ model, input, voice_id, language: "English", response_format: "mp3", delivery_method: "audio" }` to `${base}/speech`,
  requires an `audio/*` response, rejects empty blobs and HTML responses (`moss-unavailable`), applies a 65 s timeout
  (just over the proxy's 60 s upstream timeout, so a slow synthesis reports its error instead of being aborted and
  retried), retries **once** after 600 ms for network/5xx failures only, and maps HTTP status + MOSS error codes to
  `SpeechErrorCode`. `listVoices(query, signal)` GETs `${base}/voices` with the documented filters and cursor;
  `fetchConfig()` GETs `${base}/config`.
- **Cache.** Memory LRU (40 entries) in front of IndexedDB (`book-of-truth-tts`, store `audio`; 200 MB or 500 entries, LRU
  by `lastUsed`); key = SHA-256 of `model·voiceId·language·text` with an FNV-1a fallback when `crypto.subtle` is missing.
  Rate is deliberately excluded from the key because it is applied at playback time. Every IndexedDB call is time-boxed
  (1.5 s open, 2 s request, 5 s transaction) and every failure degrades silently to memory-only, so a wedged database can
  never stall playback.
- **Adapter.** One fresh `HTMLAudioElement` per segment (so a late `error`/`ended` from a replaced source can never reach
  the next segment's handlers), object URL revoked on stop/change, `playbackRate = clamped rate`,
  `preservesPitch = true`, `buffersAudio: true` so the UI can show a buffering state, background synthesis of every
  remaining segment of the message (queued incrementally with in-flight dedupe, cache hits skipped, **one** prefetch in
  flight at a time — packed segments are large and MOSS serves the account at a roughly fixed character rate, so
  parallel prefetches only slow the current request down and risk the proxy's 60 s upstream timeout), abort of
  everything on cancel, request-id guards on every callback, and `NotAllowedError` from `play()` mapped to `not-allowed`.
- **Voices.** Parse `id`/`voice_id`, `name`, `language`, `accent`, `gender`, `age_range`, `tone`, `description`, `tags`,
  `voice_tags`; always filter `language=en-US`; default scene filter `narration_knowledge`; page size 100 with
  "Load more" via `after=<next_cursor>`; a pasted exact voice ID bypasses the other filters; "Automatic (recommended)"
  latches the first voice of the first loaded list so re-filtering never swaps the voice mid-playback.
- **Models.** Default `moss-tts-2.0-pro-preview`; `moss-tts-2.0-flash-preview` selectable.

### 7.7 Proxy (`api/moss/*`) — Vercel Functions

- `speech.ts` (POST): client key from `Authorization: Bearer …`, else `process.env.MOSS_API_KEY`, else
  `401 { error: { code: 'moss_key_missing' } }`; strict field whitelist (`model` from the allow-list, `input` ≤ 8,000
  characters — our chunks are ≤ 600 — `voice_id` non-empty, optional `language`, `response_format`, `delivery_method`,
  `stream`, `stream_format`, `expected_duration_sec`); forwards to `https://api.moss.cn/v1/audio/speech` with a 60 s
  timeout and returns upstream status, `Content-Type`, and body; `Cache-Control: no-store`; never logs key or text.
- `voices.ts` (GET): forwards only the documented query parameters (clamping `limit` to 1–100) to
  `https://api.moss.cn/v1/audio/voices/public`.
- `config.ts` (GET): `{ serverKey: Boolean(process.env.MOSS_API_KEY) }` so the UI can hide the key field.
- `_shared.ts`: key resolution, validation, timeouts, and a per-IP token bucket used **only** in shared-key mode.
- Dev: a Vite plugin registered in `astro.config.mjs` (`vite.plugins`) mounts the same three handlers on
  `/api/moss/{config,speech,voices}` through `configureServer`, exactly as the reference does in its `vite.config.ts`, so
  `npm run dev` exercises the production validation, key resolution, and rate limiting with no CORS involved. Do **not**
  proxy `/api/moss` straight to `api.moss.cn`: the client paths (`/speech`, `/voices`, `/config`) do not exist under
  `/v1`.
- Preview: `astro preview` does **not** call Vite's `configurePreviewServer` hook (verified: `/api/moss/config` returns
  404 on `npm run preview`), so use `npm run dev` or `vercel dev` for a full-stack local check. The browser engine needs
  no proxy, and the README records this.
- Vercel: no `vercel.json` is required. The zero-config Astro preset serves `dist/` and deploys the root `api/*.ts` files
  as Node.js Functions at `/api/*`; keep `output: 'static'` — no adapter. After the first deploy verify
  `GET /api/moss/config` returns JSON (not the HTML 404 page) and `POST /api/moss/speech` without a key returns
  `401 moss_key_missing`. An optional `vercel.json` can pin `framework: "astro"`, `outputDirectory: "dist"` and
  `functions: { "api/moss/*.ts": { "maxDuration": 60 } }` (the upstream timeout is 60 s); no `rewrites` are needed, and a
  catch-all rewrite must not shadow `/api/*`.
- Config fallout handled in the same change: `tsconfig.json` `include` gained `api/**/*`; `eslint.config.mjs` already
  lints all `.ts` files with Node globals, so it needed no change; `.prettierignore` needed no change.
- Base path: functions normally live at the site root, while pages may be served under a base path (the search work and
  the `--base /bot/` build were verified). The client resolves the proxy base with `withBase('api/moss', base)`, so under
  a non-root base path the default becomes `/bot/api/moss`; a non-root Vercel deployment should set
  `PUBLIC_MOSS_PROXY_BASE=/api/moss` (or host the proxy under the same prefix).

### 7.8 Controller (`controller.ts`)

The vanilla counterpart of the reference `useSpeech` hook, with no framework:

- Detect support (`isSpeechSupported()` for the browser engine; `isMossSupported()` checks `fetch`, `Blob`, `Audio` and
  object URLs; `supported = browserSupported || mossSupported`). Render nothing when neither is available.
- Build the queue lazily from the extracted blocks when playback first starts, using the active engine's `maxChars`.
- Own the active engine instance; recreate it when engine kind, MOSS model, or MOSS key changes; stop the previous one
  first; if it was playing, restart from the current block.
- Expose: `play(fromBlock?, { auto? })`, `toggle()`, `pause()`, `resume()`, `stop()`, `nextBlock()`, `previousBlock()`,
  `continueReading()`, `setEngine(kind)`, `setBrowserVoice(uri)`, `setRate(rate)`, `setAutoNext(enabled)`,
  `setMossKey(key, remember)`, `forgetMossKey()`, `setMossModel(model)`, `setMossVoice(id)`,
  `setMossVoiceFilter(filter)`, `loadMossVoices(reset)`, `loadMoreMossVoices()`, `clearMossCache()`, `dismissError()`,
  `getState()`, `dispose()`.
- Report state to the UI through `onState`: `supported`, `status`, `buffering`, `engine`, `activeBlockIndex`,
  `blockCount`, `rate`, `autoNext`, `error`, `browserVoices`, `browserVoiceUri`, `mossKeyPresent`, `mossRemember`,
  `mossServerKey`, `mossModel`, `mossVoiceId`, `mossVoices`, `mossVoicesLoading`, `mossVoicesError`,
  `mossVoicesHasMore`, `mossFilter`, `continueBlocked`, `nextHref`. Block changes go through `onBlockChange`.
- Continuation: the constructor calls `maybeContinue()`, which consumes a fresh marker for this page and attempts
  `play(0, { auto: true })` (§7.14).
- Teardown: `dispose()` on `pagehide` and on `astro:before-swap` (before a client-side navigation) disposes the engine,
  clears timers, removes the voices listener, and clears the highlight; `ListenBar.astro` re-initializes on
  `astro:page-load`.

### 7.9 UI (`ListenBar.astro`)

A compact, sticky bar rendered under the `<h1>` on message pages and on the 18 parsed resource pages, with a settings
popover anchored to a gear button:

| State     | Left                                             | Middle                                                           | Right                                                       |
| --------- | ------------------------------------------------ | ---------------------------------------------------------------- | ----------------------------------------------------------- |
| idle      | `▶ Listen` (aria-label "Listen to this message") | `42 paragraphs`                                                  | gear "Voice and speed"                                      |
| playing   | `⏸ Pause`                                        | `◀` prev block · `Paragraph 3 of 42` · next block `▶` · `⏹ Stop` | gear                                                        |
| paused    | `▶ Resume`                                       | same as playing                                                  | gear                                                        |
| buffering | `⏸ Pause` + "Loading audio…"                     | same as playing                                                  | gear                                                        |
| error     | controls above                                   | —                                                                | `role="alert"` strip with message, recovery action, Dismiss |

The primary button's `aria-label` uses the page's `targetLabel`: "Listen to this message" (message pages), "Listen to the
introduction" (intro), "Listen to this resource" (resource pages).

Popover contents:

- **Voice engine** select: "Browser (built-in)" / "MOSS AI (natural)".
- Browser engine: voice select ("Automatic (recommended)" plus a flat list of browser voices, English/local first from
  `sortVoices`), footnote that voices come from the browser/OS and some need a connection.
- MOSS engine: API key field (`type="password"`, `autocomplete="off"`, `spellcheck="false"`), "Remember on this device",
  "Forget key", link to the MOSS API-keys page (`rel="noopener noreferrer"`), model select (Pro / Flash), voice select
  with "Load voices" / "Load more voices", a "Find a voice" keyword field and scene / gender / accent selects (no age or
  style controls in the UI), a voices status line, cost note (CNY 0.20 per 10K characters; cached audio is free),
  privacy note (text being read and the key are sent to MOSS through this app's proxy; nothing is stored server-side),
  and "Clear MOSS audio cache".
- **Speed** range 0.5–2 step 0.1 with a live `1.0×` readout (`aria-valuetext`).
- **Continue to the next message** checkbox, off by default (see §7.14).
- The popover is `hidden` until the gear is clicked (verified in the browser); the error strip offers "Open voice
  settings" / "Use browser voice" / "MOSS usage" / "Dismiss" depending on the error code (§7.13).
- Per-block "Read from here" buttons are added by the bar script once support is confirmed (§7.10).

Styling reuses the existing tokens and patterns in [`global.css`](../../src/styles/global.css) (`.bookmark-btn`,
`.btn-subtle`, `.search-field`, focus-visible outlines) and must work in both colour modes and at a 390 px viewport
without horizontal overflow.

### 7.10 Highlighting and scrolling

- The active block is highlighted without mutating the source markup where possible: prefer the CSS Custom Highlight API
  (`CSS.highlights.set('read-aloud', new Highlight(range))` with a `::highlight(read-aloud)` rule), and fall back to
  wrapping the block's text nodes in `<mark class="tts-active">` where the API is unavailable. The block element also
  gets `data-speaking="true"` in the fallback path.
- Auto-scroll only when the active block is outside the visible area: a `Range` over the block's first-to-last text
  slice gives its rect (so `<br>`-separated blocks inside one `<p>` scroll to the right paragraph), falling back to
  `scrollIntoView({ block: 'center' })` on the block element; smooth scrolling becomes `'auto'` under
  `prefers-reduced-motion`.
- The highlight is visual only; the text is unchanged and the highlight is removed on stop/queue end/error.
- Per-block "Read from here" buttons (implemented): one button per block with `aria-label="Read from paragraph N"`,
  appended to the block element when exactly one block is backed by that element, otherwise inserted inline after the
  last text node of the block (the common `<p>` with several `<br><br>` paragraphs case). Buttons are revealed on
  hover/focus, always visible on `(hover: none)` devices, and clicking starts playback at that block. Inline buttons
  keep 0.5 opacity so they remain discoverable.

### 7.11 Persistence

Follow the existing `bot-` conventions (`bot-theme`, `bot-bookmarks`):

| Key                  | Values                                 | Default     | Storage                                               |
| -------------------- | -------------------------------------- | ----------- | ----------------------------------------------------- |
| `bot-tts-engine`     | `'browser'` / `'moss'`                 | `'browser'` | `localStorage`                                        |
| `bot-tts-voice`      | browser `voiceURI`; absent = automatic | absent      | `localStorage`                                        |
| `bot-tts-rate`       | decimal clamped to 0.5–2               | `1`         | `localStorage`                                        |
| `bot-tts-auto-next`  | `'on'` / `'off'`                       | `'off'`     | `localStorage`                                        |
| `bot-tts-moss-voice` | MOSS `voice_id`; absent = automatic    | absent      | `localStorage`                                        |
| `bot-tts-moss-model` | `'pro'` / `'flash'`                    | `'pro'`     | `localStorage`                                        |
| `bot-tts-moss-key`   | API key string                         | absent      | `sessionStorage`; `localStorage` only when remembered |

All reads are defensive (missing keys, wrong values, out-of-range rate fall back to defaults) and must never throw,
mirroring [`parseBookmarks`](../../src/lib/bookmarks.ts). No backup/export feature exists, so nothing else changes; the
key is never serialised anywhere. One further key, `bot-tts-continue`, lives in `sessionStorage` only and carries the
pending cross-page continuation marker (`{ slug, at }`) described in §7.14; it holds no secret and is removed as soon as
it is consumed.

### 7.12 Accessibility

- Native `<button>`, `<select>`, `<input type="range">`, `<input type="checkbox">` controls with explicit labels; the
  primary button's `aria-label` reflects state ("Listen to this message" → "Pause reading" → "Resume reading").
- Error strip uses `role="alert"` with a focusable recovery action; the paragraph counter is plain text (no `aria-live`)
  so a screen reader is not double-speaking alongside the speech engine.
- The popover closes on `Escape`, on outside click, or on a second gear click, and returns focus to the gear.
- Per-block buttons stay in the tab order while visually hidden (`opacity: 0`), appear on hover/focus and on
  `(hover: none)` devices, and carry a descriptive `aria-label`.
- Smooth scrolling is skipped under `prefers-reduced-motion`; focus rings reuse the existing accent outline.

### 7.13 Errors and fallbacks

| Condition                                      | Code                                        | Message (abridged)                                                            | Behaviour                                                                                   |
| ---------------------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Browser blocked speech                         | `not-allowed`                               | "Your browser blocked speech. Press play again."                              | Stop; next click retries                                                                    |
| Synthesis failed / unavailable                 | `synthesis-failed`, `synthesis-unavailable` | "Speech synthesis failed in this browser."                                    | Stop                                                                                        |
| Voice or language unavailable                  | `voice-unavailable`, `language-unavailable` | "The selected voice is not available. Try another voice."                     | Stop                                                                                        |
| Engine busy / hardware / network (browser)     | `audio-busy`, `audio-hardware`, `network`   | "The speech engine is busy or unavailable. Try again."                        | Stop                                                                                        |
| MOSS selected, no key and no server key        | `moss-key-missing`                          | "Add a MOSS API key in Voice and speed settings…"                             | Do not start; alert offers "Open voice settings" (opens the popover, focuses the key field) |
| 401 / 403                                      | `moss-unauthorized`                         | "MOSS rejected the API key…"                                                  | Stop; alert offers "Open voice settings"                                                    |
| 402 / insufficient credits                     | `moss-credits`                              | "Your MOSS account has insufficient credits."                                 | Stop; alert shows the "MOSS usage" link                                                     |
| 404 `voice_not_found`                          | `moss-voice-not-found`                      | "The selected MOSS voice is not available…"                                   | Stop; alert offers "Open voice settings"                                                    |
| 429 rate / concurrency limit                   | `moss-rate-limited`                         | "MOSS rate limit reached… or switch to the browser voice."                    | Stop; alert offers "Use browser voice"; no automatic retry                                  |
| Network error, timeout, 5xx (after one retry)  | `network`                                   | "Could not reach MOSS… or switch to the browser voice."                       | Stop; alert offers "Use browser voice" (switches engine and starts from the first block)    |
| Non-audio response, empty blob, decode failure | `moss-invalid-response`                     | "MOSS returned audio this browser could not play…"                            | Stop; alert offers "Use browser voice"                                                      |
| Proxy missing / HTML response                  | `moss-unavailable`                          | "MOSS AI is not available on this deployment. The browser voice still works." | Stop; alert offers "Use browser voice"; browser engine stays available                      |
| Autoplay blocked (`play()` rejects)            | `not-allowed`                               | "Your browser blocked audio playback. Press play again."                      | Stop; alert with Dismiss; next click retries                                                |
| Abort from pause / stop / engine switch        | —                                           | —                                                                             | Ignored (generation / request-id check)                                                     |

No silent fallback: the reader opted into a network service and should learn why it failed and what was sent.

### 7.14 Page lifecycle and cross-page behaviour

> **Superseded by the React SPA migration** ([`docs/react-spa/plan.md`](../react-spa/plan.md) §4.5). The site is now a
> Vite + React SPA with one long-lived `SpeechController` above the router: the `bot-tts-continue` `sessionStorage`
> marker has been retired, and "Continue to the next message" loads the next page's blocks into the same engine
> (`setPage`) instead of disposing and recreating it across an Astro `<ClientRouter />` swap. The watchdog and the
> _Continue reading_ fallback are unchanged. The text below documents the Astro implementation and is kept for history.

- Navigation uses Astro's `<ClientRouter />` (view transitions with `transition:animate="none"` on `<html>`), so
  internal links swap the document in place without a full reload. Bundled module scripts execute only once per
  document, so `ListenBar.astro` initializes on `astro:page-load` and tears down its controller on `astro:before-swap`
  and `pagehide`; teardown cancels speech, aborts in-flight MOSS requests, stops audio, and revokes object URLs.
- **Continuing to the next message is attempted, with a fallback.** Client-side navigation keeps the document's sticky
  user activation, so speech/audio is normally allowed on the next page. The flow still degrades gracefully when a
  browser refuses:
  - the templates know `next`; `ListenBar.astro` receives `data-next-href` / `data-next-slug` and renders nothing extra
    when there is no next page;
  - when the queue ends with "Continue to the next message" enabled and a next page exists, the controller writes a
    one-shot marker to `sessionStorage` (`bot-tts-continue` = `{ slug, at }`) and navigates via `navigate()` from
    `astro:transitions/client`;
  - on `astro:page-load`, the freshly initialized controller's `maybeContinue()` consumes the marker only if it matches
    this page and is under 60 s old (the key is deleted immediately, so it can never re-arm), builds the queue and calls
    `play(0, { auto: true })` without a gesture; a hard page load (for example a browser without the router) follows the
    same path through the constructor;
  - if the browser refuses (`onError`) or no `onstart` arrives within 2.5 s (for MOSS, whose first segment is
    synthesized over the network, the watchdog outlasts the client's worst case — one request plus a retry; see
    `MOSS_AUTO_START_TIMEOUT_MS`; `autoStartTimeoutMs`, cleared once `onStarted` fires), playback stops cleanly and the
    bar shows a prominent **Continue reading** button, whose click calls `continueReading()` (`play(0)`) with the
    required user gesture;
  - `continueBlocked` is cleared by a manual play, stop or engine switch; when the setting is off, the existing pager
    next link remains the only way to move on.
- Cached MOSS audio survives navigation (IndexedDB), so re-listening to a page already heard is free and instant.
- Other page scripts follow the router's lifecycle so they keep working across client-side navigations: the theme is
  re-applied on `astro:after-swap`; bookmark buttons and the header count resync on `astro:page-load`; the search and
  bookmarks pages re-initialize on `astro:page-load` with an `AbortController` tearing down previous listeners and
  fetches, and search keeps `history.state` when syncing URL parameters.

## 8. Phases

1. [x] **Speech core (browser engine).** `types.ts`, `text.ts`, `segments.ts`, `voices.ts`, `engine.ts`, `browser.ts`,
       `extract.ts` and their unit tests, including a corpus sweep over all 1,510 pages (segmentation invariants, block
       counts, no segment over the limit unless it is a single token). No UI.
2. [x] **Reader UI.** `settings.ts`, `controller.ts`, `ListenBar.astro` on message **and** resource pages, styles,
       highlighting, auto-scroll, error strip, cross-page continuation (§7.14), accessibility pass, tests against a fake
       synth.
3. [x] **MOSS engine.** `moss/*` modules with unit tests, the Vercel Functions proxy plus the dev middleware, the MOSS
       parts of the popover (key, voice browser, model, cost/privacy notes, cache clearing) and engine switching.
4. [x] **Polish.** Per-block "Read from here" buttons, README and docs updates, and a non-root base-path build check.
       The manual browser matrix in §9.2 has not been run (no audible output in this environment).

Each phase ends with `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check` and `npm run build` passing;
the manual checks in §9.2 remain the acceptance gate for audible behaviour.

## 9. Validation and acceptance

### 9.1 Automated

- **Unit tests** in `tests/tts-*.test.mjs` using `node:test` and hand-written fakes, matching the existing style:
  - _text_: whitespace collapsing, typographic normalisation, entity decoding, empty input, no wording changes.
  - _segments_: every block yields at least one segment; joining segments reproduces the normalised block; no segment
    exceeds `maxChars` unless it is a single token; sentence boundaries preferred; abbreviation/decimal/ellipsis guards;
    `blockIndex` and `isStart` correctness; corpus sweep over `data/messages.json`.
  - _extract_: double `<br>` vs single `<br>`, nested `<b>`/`<i>`/`<font>`, lists, tables, skipped images, empty blocks,
    ranges usable for highlighting.
  - _voices_: saved URI wins; local English default preferred; network fallback; empty list; dedupe and ordering.
  - _engine_ (fake synth): in-order playback; `end` advances; stale `end`/`error` after cancel is ignored; pause cancels
    and resume re-speaks the same segment; next/previous block jumps; error mapping and `interrupted`/`canceled`
    handling; rate/voice applied per utterance; deferred `speak`; no double-queueing; `dispose` clears timers; prefetch
    receives every remaining descriptor once playback starts.
  - _settings_: clamping, invalid JSON, missing keys, key storage in session vs local, forget clears both.
  - _controller_ (fake engine + fake storage): queue built lazily from blocks; an engine switch stops the previous engine
    and restarts the current block; a key or model change recreates the MOSS engine; `pagehide` tears everything down;
    the continuation marker is written on queue end, consumed once on the next page, and cleared by stop or manual play.
  - _MOSS client_: URL/method/headers/body for both models; key omitted in shared-key mode; error mapping for
    400/401/402/403/404/429/5xx with the MOSS error shape; HTML and non-audio responses; abort propagation; timeout →
    `network`; one retry for network/5xx and none for 4xx/429; voice query and pagination; `fetchConfig`.
  - _MOSS cache_: key stability and sensitivity to model/voice/language/text (not rate); memory LRU eviction; IndexedDB
    record/evict/clear against a stub; cache hit bypasses the client; storage failures degrade to memory.
  - _MOSS adapter_ (fake client, cache, audio element): fetch-then-play with `playbackRate`; `ended` → `onend`; `error`
    and `play()` rejection → `onerror`; cancel aborts, stops audio, revokes URLs; stale callbacks ignored; prefetch
    queues every given segment, dedupes with in-flight requests, respects concurrency, skips cached keys, and never
    prefetches the current segment.
- **Existing suites stay green**: `tests/archive.test.mjs`, `tests/bookmarks.test.mjs`, `tests/search.test.mjs`.
- **Project checks**: `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run build`, plus a
  non-root `astro build --base /bot/` verification (the search work set this precedent).
- **Results (2026-12-31)**: `npm test` — 89 passing (the 11 new `tts-*` suites plus the 3 existing ones);
  `npm run lint`, `npm run typecheck` (0 errors), `npm run format:check`, `npm run build` (1,540 pages) and
  `npx astro build --base /bot/` all pass (the non-root build emits `/bot/...` links and resolves the default proxy base
  to `/bot/api/moss`). Dev-server probes: `GET /api/moss/config` → `{"serverKey":false}` and `POST /api/moss/speech`
  without a key → `401 moss_key_missing`; `npm run preview` returns 404 for `/api/moss/config` (expected, §7.7).
  Ad hoc browser check (Playwright against `npm run dev`, not a committed suite): the bar renders 15 paragraphs on
  `first-message-from-the-virgin-mary`, the voice select is populated, Listen → Pause → Resume → Stop updates the label
  and controls, the CSS Custom Highlight is set while playing and cleared on stop, the paragraph-3 button starts at
  "Paragraph 3 of 15", and `holy-rosary.64` renders 156 paragraphs and 156 per-block buttons.
- **No e2e runner exists** in this repo; adding Playwright is out of scope for v1. If a DOM-level regression suite is
  wanted later, it should be a separate proposal.

### 9.2 Manual browser matrix (cannot be automated — no test can hear audio)

Chrome and Edge on Windows, Firefox, Safari on macOS and iOS, Chrome on Android: start, pause, resume, stop,
next/previous block, speed, voice change, engine switch, backgrounding the tab, and the longest page
(`2011-year-of-the-purification`, 9,134 characters) at 0.5× to confirm Chrome's ~15 s cutoff never interrupts a block.
Also verify: no controls when speech is unsupported; error strip and recovery actions; MOSS with a real key (cost-aware),
with a bad key, with no key, and with the proxy absent; no key in the DOM, URL, console, or network log for other
endpoints; both colour modes; 390 px viewport without horizontal overflow. Cross-page continuation must be exercised in
both outcomes — allowed, and blocked with the "Continue reading" fallback visible and no looping. On resource pages,
check that headings, list items, and table rows are read in order and images are skipped.

### 9.3 Acceptance criteria

- Every message page and all 18 parsed resource pages can be read from top to bottom; the segmentation invariant holds
  for all 1,510 pages.
- With "Continue to the next message" enabled, the next page is opened and playback is attempted; when the browser
  blocks it, a visible "Continue reading" action appears, the marker is consumed, and nothing loops.
- Playback starts on the first click, highlights the spoken block, and scrolls only when that block is off-screen.
- Pause / resume / stop work from every state, and stale callbacks from cancelled utterances never advance the queue.
- Settings survive reload; "Forget key" removes the key from both storages.
- MOSS failures always surface a message and a recovery action; a static deployment without a proxy degrades to
  `moss-unavailable` with the browser engine still fully usable.
- No new runtime dependency; `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm run build` (also run
  together by `npm run ltfb`) and `npm test` pass.

## 10. Risks and mitigations

| Risk                                                                 | Mitigation                                                                                                                                             |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| MOSS CORS blocks direct browser calls in production                  | Same-origin proxy (option A/B); configurable proxy base; graceful `moss-unavailable` when absent (option C)                                            |
| Vercel project does not serve `api/*` functions for this Astro setup | Verify after deploy (`/api/moss/config` must return JSON, not the HTML 404 page); fall back to option B (external worker) via `PUBLIC_MOSS_PROXY_BASE` |
| `astro preview` does not run the API middleware                      | Use `npm run dev` or `vercel dev` for a full-stack local check; the browser engine needs no proxy (README documents this)                              |
| Non-root base path points the proxy at `/bot/api/moss`               | Vercel functions live at the site root; set `PUBLIC_MOSS_PROXY_BASE=/api/moss` for a non-root deployment (§7.7)                                        |
| Chrome's ~15 s utterance cutoff                                      | ≤ 160-character sentence segments plus a 10 s `resume()` heartbeat; longest page at 0.5× is the acceptance case                                        |
| Chrome drops `speak()` right after `cancel()`                        | Deferred start via `setTimeout(…, 0)`; fake-timer tests                                                                                                |
| Stale `end` / `error` events advance or stop playback incorrectly    | Generation counter checked in every callback and incremented on every cancel                                                                           |
| `pause()` / `resume()` differ across browsers                        | Never used for user pause; cancel + restart the segment                                                                                                |
| Voices empty on first render, or the saved voice disappears          | `voiceschanged` plus a delayed re-read; fall back to automatic without discarding the saved URI                                                        |
| A wedged IndexedDB stalls playback                                   | Time-boxed open/request/transaction; memory-only degradation; caching is best-effort                                                                   |
| Key leakage (logs, URL, DOM, exports)                                | `type="password"`, no key in URLs or logs, session storage by default, explicit "Forget key", never exported                                           |
| Shared-key deployments burn credits                                  | Optional shared-key mode only; per-IP token bucket; cost note in the UI; cached audio                                                                  |
| Highlighting mutates or breaks the archived markup                   | Prefer the CSS Custom Highlight API; fall back to removable wrappers; never rewrite `bodyHtml` at build time                                           |
| Extraction diverges from what is displayed                           | Derive blocks from the rendered `<article>`, not from `bodyText`; corpus sweep plus manual spot checks                                                 |
| Cross-page "keep reading" is blocked after navigation                | Attempt once, then fall back to a visible "Continue reading" action; consume the marker so it can never loop (§7.14)                                   |
| Screen-reader users hear the page and the engine at once             | No `aria-live` on counters; playback is always user-started and easy to stop                                                                           |

## 11. Out of scope

- Word-level highlight synchronisation; Media Session / lock-screen / background playback; rates above 2×.
- Streaming PCM/SSE playback, async tasks, webhooks, and voice previews in the popover.
- Server-side accounts, server-side audio storage, pre-generated audio for the archive, usage analytics.
- Reading the 43 direct-download resources, images and their alt text, non-English resource text, page chrome, and
  search results.
- Any change to `data/`, `book-of-truth/`, search behaviour, or the existing bookmark/theme features.
- Adding a browser automation (Playwright) suite.

## 12. Decisions and remaining open questions

### Confirmed (2026-12-31)

1. **Transport:** Vercel Functions under `api/moss/`, plus a dev middleware (`configureServer`) mounting the same
   handlers; `astro preview` does not run that hook (use `npm run dev` or `vercel dev`). No `vercel.json` is required;
   the client uses a configurable proxy base (`PUBLIC_MOSS_PROXY_BASE`). Graceful `moss-unavailable` degradation is
   required regardless.
2. **Scope:** the 1,510 message pages and the 18 parsed resource pages; no direct-download resources, images, or
   non-English text.
3. **Continuation:** attempt to continue on the next page and fall back to a visible "Continue reading" action when the
   browser blocks speech without a user gesture (§7.14).

### Decided defaults (implemented)

4. **Keys:** bring-your-own-key only, `sessionStorage` by default; a shared server key stays an opt-in deployment
   feature behind `MOSS_API_KEY`.
5. **Units:** paragraph blocks; the `<h1>` title is not read; per-block "Read from here" buttons are included.
6. **Pause model:** resume restarts the current utterance (no mid-sentence resume).
7. **Voice/speed changes while playing:** restart the current utterance with the new settings.
8. **Continuation default:** the "Continue to the next message" setting is **off** by default.
9. **Chunk sizes:** 160 characters for the browser engine, 600 for MOSS (packed across paragraphs); no `[pause]` tags are injected.
10. **No URL parameter controls playback** (browsers require a user gesture), so there is no shareable autoplay link.
11. **No Playwright suite in v1**; the manual browser matrix in §9.2 is the acceptance gate for audible behaviour.
