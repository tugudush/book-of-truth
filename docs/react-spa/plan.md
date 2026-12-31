# React SPA migration (Vite + React + TypeScript) — implementation plan

Status: **implemented** on `feature/migrate-to-react-spa` — Phases 0–6 are done; the Astro app has been removed. See
[Progress](#progress) for evidence and the two items still needing a real Vercel deployment / manual visual pass.

Written 2026-12-31 against the current `main` (Astro 5 static site, read-aloud + search + bookmarks shipped).

---

## Progress

### 2026-12-31 — Phases 2–6 complete (data layer, routes, read-aloud fix, tests, cutover)

- **Phase 2 — data build and data layer.** `scripts/build-data.mjs` splits the frozen snapshots into
  `public/data/manifest.json` (566 kB raw / 119 kB gzip), `public/data/pages/<slug>.json` (1,510 files, 3.4 kB avg /
  10.1 kB max, 2 kB gzip), `public/data/resources/index.json` + `resources/<slug>.json` (61 resources, 10 categories),
  and `public/data/search-index.json` (1,571 entries, 4.6 MB raw / 1.46 MB gzip). Internal links are emitted with a
  `__BASE__` token resolved by `src/lib/data.ts` from `import.meta.env.BASE_URL`. `data.ts` caches and dedupes fetches
  and prefetches the next page. `ArchiveProvider` loads the manifest once. `tests/build-data.test.ts` replaces
  `tests/archive.test.ts` and asserts counts, ordering, prev/next, tokens, PDFs and search entries.
- **Phase 3 — app shell and routes.** `src/main.tsx` composes `ThemeProvider`, `BookmarksProvider`, `ArchiveProvider`,
  `SpeechProvider` and a `react-router` 8 `createBrowserRouter` (`/`, `/search`, `/bookmarks`, `/resources`,
  `/resources/:slug`, `/pages/:slug`, `/:section`, `*`). `AppLayout` ports the header/nav/bookmark count/footer; route
  components port Home, Section, Message, Resources, Resource, Search (query debounce, exact phrase, type/section/date
  filters, invalid-URL notices, URL sync, show-more, retry), Bookmarks (two-step clear, cross-tab storage sync) and
  NotFound. Article HTML renders via `dangerouslySetInnerHTML` with a delegated SPA link handler; `src/styles/global.css`
  is reused unchanged.
- **Phase 4 — read-aloud and the continuation fix.** One `SpeechController` lives in `SpeechProvider` above the router;
  `controller.setPage({ slug, next, extract })` swaps pages on the same engine and, when a continuation is pending,
  calls `play(0, { auto: true })` without disposing or cancelling. `handleQueueEnd` sets `pendingContinuation` and calls
  `onNavigate`; `stop()`, manual `play()` and engine switches clear it. The `bot-tts-continue` sessionStorage marker and
  its helpers were deleted (D3); the watchdog and **Continue reading** fallback remain. `SpeechEngine.load()` / `play()`
  skip `synth.cancel()` when the engine is already idle, so the same engine speaks the next page without the
  cancel-then-speak hazard. `ListenBar.tsx` + `SettingsPopover.tsx` port the bar and popover (focus/Escape/outside click,
  MOSS key/voice/model/filters, rate, auto-next); `BlockPlayButtons.tsx` renders per-block buttons through React portals.
- **Phase 5 — tests.** Vitest: 18 files, 107 tests (14 ported suites + `build-data` + `tests/ui/{ListenBar,BookmarksPage,
  SearchPage,SpeechProvider}` component tests with a jsdom speech stub). Playwright: `playwright.config.ts` (chromium +
  mobile-chromium, `webServer` builds and previews) and 8 specs in `e2e/` — 34 tests pass, including
  `continuation.spec.ts` (continues on the next page with no alert, no cancel, no marker; blocked autoplay shows
  **Continue reading** without looping; last page does not navigate). `.github/workflows/ci.yml` runs lint, format check,
  typecheck, unit tests and e2e.
- **Phase 6 — cutover.** Deleted `astro.config.mjs`, `src/pages`, `src/layouts`, `src/components/*.astro`,
  `src/lib/archive.ts`, `eslint.config.mjs`, `.prettierrc.mjs`, `.prettierignore` and the Astro/ESLint/Prettier
  dependencies. Runtime dependencies are now only `react`, `react-dom`, `react-router`. Added `vercel.json` (SPA rewrite
  that excludes `/api/*`), `.github/workflows/ci.yml`, `public/data/` to `.gitignore`; updated `README.md`,
  `docs/read-aloud/plan.md` §7.14 and `docs/search-engine/plan.md` to point here.
- **Verification (2026-12-31).** `npm run lint` (oxlint), `npm run format:check` (oxfmt), `npm run typecheck`
  (TypeScript 7.1 `tsc --noEmit`), `npm test` (107 passing), `npm run build` (Vite 8: 398 kB JS / 125 kB gzip, 13 kB CSS)
  and `npm run test:e2e` (34 passing) all green. `vite build --base /bot/` emits `/bot/assets/...` and the data fetcher
  resolves `/bot/data/...`. `/api/moss/config` returns `{"serverKey":false}` on both `vite dev` and `vite preview`;
  `POST /api/moss/speech` without a key returns `401 moss_key_missing`.
- **Not verified here:** a real Vercel preview deployment (deep-link refresh + `/api/moss/*` behind `vercel.json`) and a
  manual screenshot pass of every route in both themes; the automated specs cover the routes on desktop and 390 px
  mobile-chromium.

### 2026-12-31 — Phase 1 complete (scaffold and tooling)

- **Stack installed:** `react` 19.3.1, `react-dom` 19.3.1, `react-router` 8.5.5; dev: `vite` 8.4.6,
  `@vitejs/plugin-react` 6.4.0, `typescript` 7.1.2 (native compiler — `tsc --noEmit` works cleanly), `vitest` 5.1.2,
  `jsdom` 31.3.0, Testing Library, `@playwright/test` 1.66.1, `oxlint` 1.100.0, `oxfmt` 0.85.0.
- **Scaffold:** `index.html` (pre-paint theme script), `src/main.tsx` placeholder, `vite.config.ts` with the `moss-api`
  plugin mounted in **both** `configureServer` and `configurePreviewServer`. Verified on `vite preview`:
  `GET /api/moss/config` → `{"serverKey":false}`, `POST /api/moss/speech` without a key → `401 moss_key_missing`; on
  `vite dev`: `GET /api/moss/config` → `{"serverKey":false}`, `POST /api/moss/config` → `405 method_not_allowed`.
  `vite build` succeeds.
- **Lint/format:** `.oxlintrc.json` (typescript, unicorn, oxc, react, react-perf, jsx-a11y, vitest, node plugins; noisy
  unicorn rules off), `.oxfmtrc.json` (`singleQuote`, `printWidth: 100`, `trailingComma: es5`). One pre-existing
  `prefer-string-starts-ends-with` fixed in `src/lib/markdown.ts`. `oxlint` and `oxfmt --check` pass. ESLint/Prettier
  files and dev dependencies are still present until Phase 6.
- **Tests:** all 14 `node:test` suites ported to Vitest (`tests/*.test.mjs` → `tests/*.test.ts`), 91 tests passing.
  `tests/setup.ts` wires jest-dom + RTL cleanup only under a DOM environment. Legacy JS-authored suites carry
  `// @ts-nocheck` (they were never type-checked under `allowJs`); new tests are fully typed. `tsc --noEmit` passes.
- **Decisions taken (plan §10):** D2 in-place replacement on `feature/migrate-to-react-spa`; D3 retire the
  `bot-tts-continue` marker on the SPA path; D4 one on-demand `search-index.json`; D5 TypeScript 7.1; D7 `react-router`;
  D1 pure SPA accepted. D6 CI added in Phase 5.
- **Baseline:** `npm test` 91 passing (node:test) before the port; `vite build` 1 page, 218 kB JS (placeholder).

---

## 1. Why this migration

### 1.1 The reported bug

"Continue to the next message" (the `bot-tts-auto-next` setting) is unreliable. The screenshot taken on
`/pages/first-message-from-our-saviour-jesus-christ` shows the failure mode: after a message finishes, the next message
opens with the alert **"The speech engine is busy or unavailable. Try again."** (with _Use browser voice_ / _Dismiss_)
instead of continuing to read, while _Continue to the next message_ is ticked.

That message is `describeSpeechError('audio-busy' | 'audio-hardware' | 'network')` in
[`src/lib/tts/engine.ts`](../../src/lib/tts/engine.ts).

### 1.2 Root causes in the current design

The feature is built on **destroy-and-recreate across a document swap**, which is exactly the fragile part:

1. **The controller never survives a navigation.** [`ListenBar.astro`](../../src/components/ListenBar.astro) creates a
   `SpeechController` on `astro:page-load` and destroys it on `astro:before-swap` / `pagehide`
   (`teardownListenBar()` → `controller.dispose()` → `engine.dispose()` → `speechSynthesis.cancel()`), then builds a brand
   new controller for the next page.
2. **Continuation is reconstructed from a one-shot `sessionStorage` marker.** On queue end the controller calls
   `armContinuation(session, nextSlug)` and `navigate(href)`
   ([`controller.ts`](../../src/lib/tts/controller.ts) `handleQueueEnd`, [`settings.ts`](../../src/lib/tts/settings.ts)
   `armContinuation` / `consumeContinuation`, 60 s TTL, consumed once). The next page's controller calls
   `maybeContinue()` **in its constructor** and `play(0, { auto: true })`.
3. **`cancel()` immediately followed by `speak()` is a known browser hazard.** The comment at the top of
   [`engine.ts`](../../src/lib/tts/engine.ts) already documents "Chrome dropping `speak()` when it is called synchronously
   after `cancel()`". Teardown on `astro:before-swap` and autoplay on `astro:page-load` are separated only by the swap, so
   the new engine speaks into a synthesis queue that was just cancelled — which surfaces as `audio-busy` /
   `audio-hardware` / `network`, i.e. the alert in the screenshot.
4. **The error is reported instead of the graceful fallback.** `handleError` only converts an error into the _Continue
   reading_ button while `autoAttempt` is still set; `handleStarted` clears `autoAttempt`, so any error after the first
   `onstart` becomes a hard alert. The 2.5 s auto-start watchdog (30 s for MOSS) races the swap, first paint, and — for
   MOSS — network synthesis of the first segment.
5. **MOSS work is thrown away on every hop.** `dispose()` aborts in-flight synthesis, stops the `HTMLAudioElement` and
   revokes object URLs, so the prefetched remainder of a message is discarded and re-requested on the next page
   (latency + cost).
6. **Imperative lifecycle on a swapping DOM.** Module-level singletons (`activeController`, `activeRoot`, `activeAbort`)
   plus `astro:page-load` / `astro:before-swap` re-init guards, DOM-scraped blocks (`extractFromDom` against the rendered
   `<article>`), and DOM-injected per-block buttons. Any missed event (prefetch, bfcache `pageshow`, router version
   change) leaves a stale bar or a dead controller. React removes this entire class of bug by making the lifecycle
   declarative.

### 1.3 What a React SPA changes

- **One long-lived `SpeechController`**, created once in a provider mounted **above** the router. Route changes never
  dispose it, never call `cancel()`, and never re-arm a marker.
- **Continuation becomes "load the next page's blocks into the same engine"**: router `navigate()` + provider
  `setPage()` → `engine.load(nextSegments)` → `play(0)`. The user activation stays in the same document, so autoplay is
  allowed; no watchdog race, no marker, no queue churn.
- **Prefetch survives navigation**, so MOSS can warm the next message's audio before the current one ends.
- Everything else (speech engine, MOSS client/cache/adapter, segmentation, extraction, highlighting, search, bookmarks,
  MOSS proxy) is already framework-agnostic TypeScript and is reused as-is.

---

## 2. Goals, non-goals, constraints

### Goals

1. Replace Astro with a **Vite + React + TypeScript** SPA that keeps every existing URL, feature and storage key.
2. Make "Continue to the next message" reliable: message N → message N+1 keeps speaking with no error alert, no
   `cancel()`/`speak()` churn, and no lost MOSS prefetch. Covered by a Playwright regression test.
3. Swap ESLint + Prettier for **oxlint + oxfmt**; swap `node --test` for **Vitest**; add **Playwright** e2e.
4. Keep the site static, dependency-light, base-path safe, and deployable on Vercel with the unchanged `api/moss/*`
   functions.

### Non-goals

- Redesigning the visual layer. [`src/styles/global.css`](../../src/styles/global.css) is reused; markup is ported
  1:1 (same class names).
- Changing read-aloud behaviour that already works (engines, voices, speed, error copy, per-block buttons).
- Re-crawling or changing the frozen data snapshots in `data/`, `book-of-truth/`, `assets/`.
- Server rendering / per-route HTML (see §10, decision D1).

### Constraints

- **Data size.** `data/messages.json` is 13 MB (1,510 pages: `bodyHtml` 4.0 MB, `bodyMarkdown` 3.8 MB,
  `bodyText` 3.75 MB; average page HTML 2.7 KB, max 9.5 KB). It cannot be bundled — it must be split at build time and
  fetched per route (§4.3).
- **URLs must not change**: `/`, `/:section`, `/pages/:slug`, `/resources`, `/resources/:slug`, `/search`,
  `/bookmarks`, plus `/search-index.json` semantics for anything that links to it.
- **Storage keys must not change**: `bot-theme`, `bot-bookmarks`, `bot-tts-*` (readers keep their settings).
- **MOSS proxy stays server-side**; keys are never logged, exported, or committed.
- Base-path builds must keep working (`vite build --base /bot/` equivalent of today's
  `astro build --base /bot/`).

---

## 3. Current architecture (inventory)

| Area                     | Today                                                                                                                            | Fate                                                     |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Pages                    | `src/pages/{index,[section],bookmarks,search}.astro`, `src/pages/pages/[slug].astro`, `src/pages/resources/{index,[slug]}.astro` | Port to React routes (§4.2)                              |
| Endpoint                 | `src/pages/search-index.json.ts`                                                                                                 | Becomes a build artefact `public/data/search-index.json` |
| Layout                   | `src/layouts/BaseLayout.astro` (`<ClientRouter />`, header, footer, bookmark count)                                              | `AppLayout.tsx` + providers                              |
| Components               | `ListenBar.astro` (29 KB), `BookmarkButton.astro`, `ThemeSwitch.astro`                                                           | React components (§4.5, §4.6)                            |
| Lib (framework-agnostic) | `src/lib/{bookmarks,dates,markdown,paths,search,types}.ts`                                                                       | Reuse unchanged                                          |
| Lib (Node/build only)    | `src/lib/archive.ts` (reads `data/*.json` + `book-of-truth/resources/*.md` via `node:fs`)                                        | Moves to `scripts/build-data.mjs`                        |
| TTS core                 | `src/lib/tts/**` (types, text, segments, extract, voices, engine, browser, settings, highlight, controller, `moss/*`)            | Reuse unchanged except `controller.ts` (§4.5)            |
| Proxy                    | `api/moss/{_shared,config,speech,voices}.ts` (Vercel Functions) + dev middleware in `astro.config.mjs`                           | Unchanged; middleware ported to a Vite plugin            |
| Scripts                  | `scripts/sync-assets.mjs` (PDFs + images → `public/resources/`)                                                                  | Unchanged; add `scripts/build-data.mjs`                  |
| Tests                    | 14 `node --test` suites in `tests/*.test.mjs` (89 tests), no jsdom, no e2e                                                       | Port to Vitest; add Playwright                           |
| Tooling                  | Astro 5.7, ESLint 10 + typescript-eslint + eslint-plugin-astro, Prettier 3 + prettier-plugin-astro, `tsc --noEmit`               | Vite + React + TS, oxlint, oxfmt, Vitest, Playwright     |
| Deploy                   | Vercel zero-config Astro preset, static `dist/`, root `api/` as Node functions, no `vercel.json`                                 | Vercel Vite preset + `vercel.json` SPA rewrite (§4.7)    |

---

## 4. Target architecture

### 4.1 Stack (versions verified with `npm view` on 2026-12-31)

| Package                                                 | Version         | Role                                                                                                                                                 |
| ------------------------------------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vite`                                                  | 8.4.x           | Dev server + build                                                                                                                                   |
| `@vitejs/plugin-react`                                  | 6.4.x           | React transform (SWC/oxc-based)                                                                                                                      |
| `react` / `react-dom`                                   | 19.3.x          | UI                                                                                                                                                   |
| `react-router`                                          | 8.5.x           | Client routing (`createBrowserRouter`, `basename`)                                                                                                   |
| `typescript`                                            | 7.1.x           | Type-check (`tsc --noEmit`); **pin** — TS 7 is the native compiler, verify oxlint/Vitest/Vite compatibility before adopting, otherwise stay on 5.9.x |
| `vitest`                                                | 5.1.x           | Unit + component tests                                                                                                                               |
| `jsdom` (or `happy-dom`)                                | 31.x / 21.x     | DOM environment for DOM-touching tests                                                                                                               |
| `@testing-library/react`, `@testing-library/user-event` | 16.3.x / 14.6.x | Component tests                                                                                                                                      |
| `@playwright/test`                                      | 1.66.x          | E2E                                                                                                                                                  |
| `oxlint`                                                | 1.100.x         | Linter (replaces ESLint)                                                                                                                             |
| `oxfmt`                                                 | 0.85.x          | Formatter (replaces Prettier)                                                                                                                        |
| `@types/react`, `@types/react-dom`                      | 19.3.x          | Types                                                                                                                                                |

Runtime dependencies stay minimal: `react`, `react-dom`, `react-router`. Everything else is dev-only.

### 4.2 Directory layout and route map

```text
index.html                  # Vite entry; keeps the pre-paint theme script
vite.config.ts              # react plugin + moss-api plugin (dev + preview) + base
src/
  main.tsx                  # createRoot, router, providers
  app/
    layout/AppLayout.tsx    # header, nav, footer, <Outlet/>
    routes/HomePage.tsx           /
    routes/SectionPage.tsx        /:section
    routes/MessagePage.tsx        /pages/:slug
    routes/ResourcesPage.tsx      /resources
    routes/ResourcePage.tsx       /resources/:slug
    routes/SearchPage.tsx         /search
    routes/BookmarksPage.tsx      /bookmarks
    routes/NotFoundPage.tsx       *
  components/
    ListenBar.tsx, SettingsPopover.tsx, BlockPlayButtons.tsx
    BookmarkButton.tsx, ThemeSwitch.tsx, Pager.tsx, Crumbs.tsx
  providers/
    ArchiveProvider.tsx     # manifest + fetch/cache helpers
    ThemeProvider.tsx       # bot-theme
    BookmarksProvider.tsx   # bot-bookmarks (+ storage event)
    SpeechProvider.tsx      # the single SpeechController (§4.5)
  lib/
    bookmarks.ts dates.ts markdown.ts paths.ts search.ts types.ts   # unchanged
    data.ts                 # fetch + in-memory cache + prefetch for public/data/*
  lib/tts/**                # unchanged except controller.ts
  styles/global.css         # unchanged
scripts/
  sync-assets.mjs           # unchanged
  build-data.mjs            # NEW: data/*.json + book-of-truth/resources/*.md -> public/data/*
api/moss/**                 # unchanged
tests/                      # Vitest unit suites (ported) + component tests
e2e/                        # Playwright specs + fixtures
```

Route notes:

- `/:section` must not swallow `/search`, `/bookmarks`, `/resources`; declare the static routes first and validate the
  section slug against the manifest (404 otherwise).
- Deep links and refreshes must work → SPA fallback rewrite (§4.7).
- Scroll to top on route change; keep `history.state` semantics for search's URL sync.

### 4.3 Data layer (the main new piece)

`scripts/build-data.mjs` runs in `predev` / `prebuild` (next to `sync:assets`) and emits:

| Output                              | Contents                                                                                                                                                                                                                        | Size (est.)            |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `public/data/manifest.json`         | `source`, `fetchedAt`, `counts`, `introSlug`, ordered `pages[]` (`slug`, `number`, `title`, `date`, `sectionSlug/Title`, `groupSlug/Title`, `groupDirect`), `sections[]` → `groups[]` → page slugs, and `order[]` for prev/next | ~250 KB raw            |
| `public/data/pages/<slug>.json`     | `slug`, `url`, `number`, `title`, `date`, `bodyHtml` (already localised with a `__BASE__` token), section/group labels, `prev`, `next`                                                                                          | 2.7 KB avg, 9.5 KB max |
| `public/data/resources/index.json`  | categories → resources (`id`, `slug`, `title`, `category`, `date`, `fileInfo`, `pdfHref`, `directDownload`)                                                                                                                     | small                  |
| `public/data/resources/<slug>.json` | rendered `bodyHtml` (via the existing `renderResourceMarkdown`), `description`, `pdfHref`, meta                                                                                                                                 | small                  |
| `public/data/search-index.json`     | same `SearchEntry[]` shape as today's endpoint (title, date, dateIso, section, text, download)                                                                                                                                  | ~4 MB raw, ~1 MB gzip  |

Design points:

- **`bodyMarkdown` / `bodyText` are dropped from page payloads** (they only feed the search index), keeping page fetches
  at ~3 KB.
- **Base path**: the build script cannot know the deploy base, so internal links inside `bodyHtml` are emitted with a
  `__BASE__` token (or root-relative) and resolved at render time with the existing
  [`withBase`](../../src/lib/paths.ts) / [`localiseBodyHtml`](../../src/lib/paths.ts) logic.
- **Article links must stay in the SPA.** Raw HTML is rendered with `dangerouslySetInnerHTML`, so a delegated click
  handler on the article container intercepts same-origin `/pages/...`, `/resources/...`, `/:section` links and calls
  `navigate()` (falls back to normal navigation for external/`download` links).
- **Caching / prefetch**: `src/lib/data.ts` keeps an in-memory `Map` per URL, dedupes in-flight requests, and prefetches
  (a) the next message in archive order when a message page mounts, (b) the manifest at app start, (c) the search index
  on idle or on first focus of the search box.
- **Search**: keep [`search.ts`](../../src/lib/search.ts) unchanged. Initial version loads `search-index.json` on the
  `/search` route exactly like today; a Web Worker and/or per-section index chunks are a later optimisation (§10, D4).
- The archive content is a frozen local snapshot rendered as HTML, exactly as today; no new sanitisation is introduced
  (note it in the README, as now).

### 4.4 App shell and providers

- `index.html` keeps the inline pre-paint `bot-theme` script so there is no flash of the wrong theme.
- `ThemeProvider` (`bot-theme`, `data-theme` on `<html>`, system preference listener).
- `BookmarksProvider` (`bot-bookmarks`, `BOOKMARKS_CHANGED_EVENT`, `storage` event, `pageshow`) with
  `useSyncExternalStore`; the header count and every `BookmarkButton` subscribe instead of re-querying the DOM.
- `ArchiveProvider` loads `manifest.json` once, exposes `getPage(slug)`, `getNeighbours(slug)`, `sections`, and the
  prefetch helpers.
- Route-level loading/error states: skeletons for message pages, an error boundary with retry, and a 404 route for unknown
  slugs.

### 4.5 Read-aloud redesign (the fix)

**One controller, above the router.**

```mermaid
flowchart TD
  R[Router] -->|route change| MP[MessagePage]
  MP -->|article ref + slug + next| SP[SpeechProvider]
  SP -->|setPage slug, blocks, next| C[SpeechController]
  C -->|queue end + autoNext| SP
  SP -->|navigate next href| R
  R -->|new page registers blocks| MP
  MP -->|setPage nextSlug, blocks| SP
  SP -->|play 0, continuation| C
  C --> E[SpeechEngine - same instance, no cancel]
```

- `SpeechProvider` creates **one** `SpeechController` (module singleton or ref guarded against StrictMode double-mount)
  and disposes it only when the provider unmounts. It exposes state through `useSyncExternalStore`
  (`controller.getState()` + `onState`).
- `MessagePage` / `ResourcePage` register their page with the provider after the article is in the DOM:
  `setPage({ slug, next, extract })` where `extract` still uses `extractFromDom([article])` against a `ref` (the `<h1>`
  title is not read) — this
  keeps text-node ranges for the CSS Custom Highlight API and keeps block counts identical to today.
- **Controller changes (small, additive)** in [`src/lib/tts/controller.ts`](../../src/lib/tts/controller.ts):
  - new `setPage({ slug, next, extract })` that swaps page context, clears cached blocks, and — when a continuation is
    pending for this slug — immediately `play(0, { auto: true })` on the **existing** engine (no `dispose()`, no
    `cancel()`);
  - `handleQueueEnd` with `autoNext` no longer writes a marker: it records `pendingContinuation = next.slug` and calls
    `onNavigate(next.href)`; the provider's `onNavigate` uses router `navigate()`;
  - `stop()`, manual `play()`, and engine switches clear `pendingContinuation`;
  - keep the watchdog and `continueBlocked` fallback for hard reloads / bfcache / browsers that still refuse.
- **Retire the marker on the happy path.** `armContinuation` / `consumeContinuation`
  ([`settings.ts`](../../src/lib/tts/settings.ts)) stay only as a hard-reload fallback (or are deleted — §10, D3); no
  marker means no 60 s TTL, no double-consume, no stale-state class of bugs.
- **MOSS prefetch across pages**: with a persistent engine, the adapter's prefetch of the remaining segments is no longer
  discarded on navigation. Warming the _next_ message's first segments before the current one ends is a follow-up
  optimisation (needs text-only blocks for the next page, e.g. `DOMParser` over the prefetched `bodyHtml`).
- **Per-block "Read from here" buttons**: render them with React **portals** into the block elements found after render
  (instead of imperative `appendChild`), so React reconciliation and the highlight/`<mark>` fallback never fight. The
  article itself is rendered once per slug (`useMemo` + `dangerouslySetInnerHTML`) and never re-rendered while playing.
- **Scroll/highlight**: keep `createDomHighlighter` and the existing off-screen-only `scrollBlockIntoView`, driven by
  `onBlockChange` from the provider (not per-page listeners).
- `ListenBar.tsx` = markup port of [`ListenBar.astro`](../../src/components/ListenBar.astro) (same classes, ids,
  `data-*` attributes, aria wiring) plus `SettingsPopover.tsx` extracted from it. Popover state, escape/outside-click
  handling and focus return become React state/effects.

### 4.6 Other pages

- **Home / Section / Resources index**: straightforward ports of the three `.astro` templates over manifest data.
- **Search**: same markup, filters, URL sync (`q`, `exact`, `type`, `section`, `from`, `to`), 50-per-batch "Show more",
  retry, and status messages; data from `public/data/search-index.json`.
- **Bookmarks**: same empty state, list, remove, and two-step "Clear all" confirmation.
- **Resource page**: same breadcrumbs, meta row, PDF link, `ListenBar` with `contentSelector` → article ref and
  `next: null`.

### 4.7 MOSS proxy, dev server, deployment

- `api/moss/*.ts` is **unchanged** (Vercel Functions at `/api/moss/*`).
- `vite.config.ts` carries a `moss-api` plugin ported from [`astro.config.mjs`](../../astro.config.mjs), mounting the
  same handlers in **both** `configureServer` (dev) and `configurePreviewServer` (preview) — this also fixes today's
  "`astro preview` does not run the plugin" gap, so `vite preview` can exercise MOSS.
- **SPA fallback is required on Vercel**: a Vite SPA must rewrite unknown paths to `/index.html` for deep links and
  refreshes, without shadowing the API. Add a minimal `vercel.json`:
  `{ "rewrites": [{ "source": "/((?!api/).*)", "destination": "/index.html" }] }` — verify in a preview deployment that
  `/api/moss/config` still reaches the function and that `/pages/<slug>` returns the app.
- `PUBLIC_MOSS_PROXY_BASE` override and base-path-aware default (`withBase('api/moss', base)`) are preserved.

### 4.8 Base path

`vite.config.ts` reads `base` from the CLI/env (`vite build --base /bot/`); `import.meta.env.BASE_URL` keeps working, so
[`withBase`](../../src/lib/paths.ts) is reused verbatim; the router gets `basename={import.meta.env.BASE_URL}`; the data
fetcher prefixes `BASE_URL`. Acceptance includes a non-root build check (precedent: today's
`npx astro build --base /bot/`).

---

## 5. Tooling

### 5.1 Lint and format

- **oxlint** replaces ESLint: `.oxlintrc.json` (`oxlint --init`), `npm run lint` → `oxlint`, `npm run lint:fix` →
  `oxlint --fix`. Keep the current ignores (`dist`, `public`, `data`, `book-of-truth`, `node_modules`). oxlint is not
  type-aware by default — type safety stays with `tsc --noEmit`; consider oxlint's type-aware mode only if it is stable
  for the pinned TS version.
- **oxfmt** replaces Prettier: `npm run format` → `oxfmt`, `npm run format:check` → `oxfmt --check`. Configure via its
  config file (CLI style flags are intentionally not supported); match today's `singleQuote: true`,
  `printWidth: 100`, `trailingComma: 'es5'` where oxfmt supports them. `.astro` support is no longer needed.
- Delete `eslint.config.mjs`, `.prettierrc.mjs`, `.prettierignore` and their dev dependencies.

### 5.2 Scripts

| Script                     | Command                                                                                  |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| `predev` / `prebuild`      | `npm run sync:assets && npm run build:data`                                              |
| `dev`                      | `vite`                                                                                   |
| `build`                    | `vite build`                                                                             |
| `preview`                  | `vite preview`                                                                           |
| `typecheck`                | `tsc --noEmit`                                                                           |
| `lint` / `lint:fix`        | `oxlint` / `oxlint --fix`                                                                |
| `format` / `format:check`  | `oxfmt` / `oxfmt --check`                                                                |
| `test` / `test:watch`      | `vitest run` / `vitest`                                                                  |
| `test:e2e` / `test:e2e:ui` | `playwright test` / `playwright test --ui`                                               |
| `ltfb`                     | `npm run lint && npm run typecheck && npm run format && npm run build` (plus `npm test`) |

### 5.3 Config files

- `tsconfig.json`: Vite/React flavour (`jsx: react-jsx`, `moduleResolution: bundler`, `types: ["vite/client"]`,
  `noEmit`), include `src`, `tests`, `e2e`, `api`, `scripts`, `vite.config.ts`, `vitest.config.ts`,
  `playwright.config.ts`.
- `vitest.config.ts`: default `environment: 'node'`; DOM suites opt in with `// @vitest-environment jsdom`.
- `playwright.config.ts`: `webServer` = `npm run build && npm run preview -- --port 4173 --strictPort`, base URL
  `http://localhost:4173`, projects `chromium` (desktop) and `mobile-chromium` (390×844), HTML + list reporters,
  `test-results/` already git-ignored.

---

## 6. Phases

Each phase ends with `npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run build` green.
The Astro app keeps building until Phase 6 so the site is never broken mid-migration.

### Phase 0 — Decisions and branch

- [x] Confirm the open decisions in §10 (prerendering/SEO, marker retirement, search index strategy, TS 7 vs 5.9).
- [x] Create `feature/react-spa`; record the baseline (`npm test`, `npm run build` output sizes, page counts).

### Phase 1 — Scaffold and tooling

- [x] Vite + React + TS scaffold **in place** (Astro stays buildable until cutover); `index.html`, `src/main.tsx`,
      `vite.config.ts` with the ported `moss-api` plugin (dev **and** preview).
- [x] oxlint + oxfmt configs and scripts; remove ESLint/Prettier wiring.
- [x] Vitest config; port the 14 existing suites (`tests/*.test.mjs` → `tests/*.test.ts`) with no behavioural change;
      keep the 1,510-page corpus sweeps in the node environment.
- [x] Verify `GET /api/moss/config` in `vite dev` **and** `vite preview`.

### Phase 2 — Data build and data layer

- [x] `scripts/build-data.mjs` emitting manifest, per-page JSON, resources, and `search-index.json`; unit-test it
      (counts, ordering, prev/next, `__BASE__` links, resource markdown rendering) — this replaces
      `tests/archive.test.mjs`.
- [x] `src/lib/data.ts` (fetch, cache, dedupe, prefetch) + `ArchiveProvider`.
- [x] Size check: manifest and a page fetch stay small; `search-index.json` only loads on demand.

### Phase 3 — App shell and content routes

- [x] `AppLayout`, providers (theme, bookmarks), header nav with bookmark count, footer, 404 route, scroll restoration.
- [x] Home, Section, Message, Resources index, Resource detail — markup and CSS parity with the `.astro` versions.
- [x] Article rendering (`dangerouslySetInnerHTML`, `__BASE__` resolution, delegated SPA link handling), breadcrumbs,
      pager, bookmark button.
- [x] Search and Bookmarks pages.
- [ ] Manual parity pass against the current site (screenshots of every route, light/dark, 390 px) — automated specs cover the routes on desktop + 390 px mobile-chromium; visual screenshots not taken.

### Phase 4 — Read-aloud React binding and the continuation fix

- [x] `SpeechProvider` (single controller above the router), `useSpeech` hook via `useSyncExternalStore`.
- [x] `ListenBar.tsx`, `SettingsPopover.tsx`, portal-based per-block buttons, highlighter + scroll wiring.
- [x] `controller.ts`: `setPage`, continuation via `onNavigate` + `pendingContinuation`, no dispose on navigation.
- [x] Retain/replace the `sessionStorage` marker per decision D3; keep the _Continue reading_ fallback.
- [x] Unit tests for the new controller behaviour (continuation on the same engine, no `dispose`, stop/manual play clears
      pending continuation).

### Phase 5 — Tests: component + e2e

- [x] Component tests (jsdom + Testing Library): `ListenBar`, settings popover, bookmarks page, search page, provider
      continuation with a fake engine.
- [x] Playwright fixtures (§7.2) and the spec list (§7.3), including the continuation regression.
- [x] Optional: `.github/workflows/ci.yml` running lint, format check, typecheck, unit tests, build, e2e.

### Phase 6 — Cutover

- [x] Delete Astro: `astro.config.mjs`, `.astro/`, `src/pages`, `src/layouts`, `src/components/*.astro`,
      `src/lib/archive.ts`, Astro/ESLint/Prettier dev dependencies.
- [ ] `vercel.json` SPA rewrite — added; a real Vercel preview deployment (deep-link refresh, `/api/moss/*`, non-root base) has not been verified from this environment.
- [x] Update [`README.md`](../../README.md), [`docs/read-aloud/plan.md`](../read-aloud/plan.md) (§7.14 page-lifecycle
      section is superseded) and [`docs/search-engine/plan.md`](../search-engine/plan.md); link this plan.

---

## 7. Test strategy

### 7.1 Vitest (unit + component)

| Suite                                                                    | Environment                    | Notes                                                                                   |
| ------------------------------------------------------------------------ | ------------------------------ | --------------------------------------------------------------------------------------- |
| `tests/build-data.test.ts`                                               | node                           | Replaces `archive.test.mjs`; asserts manifest/page/search outputs against `data/*.json` |
| `tests/bookmarks.test.ts`, `tests/search.test.ts`, `tests/dates.test.ts` | node                           | Ported unchanged                                                                        |
| `tests/tts-{text,voices,segments,engine,settings,controller}.test.ts`    | node                           | Ported; controller suite extended for `setPage` / continuation                          |
| `tests/tts-{extract,highlight}.test.ts`                                  | jsdom                          | Now allowed to use real DOM (still keep the `NodeLike` seam for corpus sweeps)          |
| `tests/tts-moss-{client,cache,adapter,voices}.test.ts`                   | node (jsdom for adapter audio) | Ported unchanged                                                                        |
| `tests/ui/*.test.tsx`                                                    | jsdom                          | New: ListenBar, settings popover, bookmarks, search, SpeechProvider                     |

Keep the corpus sweeps over all 1,510 pages (segmentation invariants, block counts).

### 7.2 Playwright fixtures

- **`speech` stub** (`page.addInitScript`): a fake `window.speechSynthesis` + `SpeechSynthesisUtterance` that records
  every `speak()`/`cancel()`/`resume()` into `window.__speechLog`, fires `onstart`/`onend` on short timers, and can be
  told to fail with `not-allowed`, `audio-busy`, or to never start. Assertions can therefore check "no error alert", "no
  `cancel()` between messages", and "playback continued on the next page".
- **`moss` stub**: `page.route('**/api/moss/**')` for `config` / `voices` / `speech` (tiny valid MP3 or a stubbed `Audio`
  element injected by init script) so MOSS paths are testable without network or credits.
- **`settings` helper**: seeds `localStorage` (`bot-tts-auto-next: 'on'`, engine, rate) before load.

### 7.3 Playwright specs

1. `smoke.spec.ts` — home, nav, theme persistence, footer, no console errors.
2. `navigation.spec.ts` — contents → section → message → pager → next/prev; deep link + refresh on `/pages/<slug>`;
   unknown slug → 404; non-root base run.
3. `read-aloud.spec.ts` — play/pause/resume/stop, paragraph counter, highlight applied and cleared, per-block button
   starts at paragraph N, settings popover (engine, voice, speed, model, filters) and persistence, error strip and its
   recovery actions, unsupported-speech fallback.
4. **`continuation.spec.ts` (regression for the reported bug)** — with `bot-tts-auto-next=on` and the speech stub:
   finishing message A navigates to message B, `__speechLog` shows the next utterance started, **no** error alert, **no**
   _Continue reading_ button, at most one engine teardown (no `cancel()` between the two messages), and the URL/pager
   match archive order. Second case: stub refuses with `not-allowed` → _Continue reading_ appears, nothing loops, no
   marker left behind. Third case: last message → no navigation.
5. `bookmarks.spec.ts` — toggle, header count, list, remove, clear-all confirmation, cross-tab `storage` event.
6. `search.spec.ts` — query, exact phrase, filters, date-range validation, URL sync, show-more, retry on failed index.
7. `resources.spec.ts` — categories, direct-download Seal of the Living God, converted page + PDF link, listen bar on a
   resource page.
8. `moss-proxy.spec.ts` — `GET /api/moss/config`, `POST /api/moss/speech` 401 without a key, 400 on invalid body, 405 on
   GET.

Audible output still cannot be asserted; the manual matrix in
[`docs/read-aloud/plan.md`](../read-aloud/plan.md) §9.2 remains the acceptance gate for real audio.

---

## 8. Validation and acceptance

- `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e` all green.
- **Continuation acceptance:** `e2e/continuation.spec.ts` passes on chromium and mobile-chromium; manually, three
  consecutive messages play through with no alert, and MOSS playback continues across a message boundary without
  re-synthesising already-cached audio.
- Every existing URL works on a hard refresh (SPA rewrite) and under a non-root base (`vite build --base /bot/`).
- `/api/moss/*` behaves identically in `vite dev`, `vite preview`, and a Vercel preview deployment.
- No console errors or warnings on any route; no MOSS key in DOM, URL, console, or network log for other endpoints.
- First load stays small: app shell + manifest only; a message page adds one ~3 KB fetch; `search-index.json` loads only
  on demand.
- Parity checklist against the current site: all 1,510 message pages, 61 resources (18 parsed pages), search, bookmarks,
  theme, read-aloud controls and copy.

---

## 9. Risks and mitigations

| Risk                                                                    | Impact                           | Mitigation                                                                                                                                         |
| ----------------------------------------------------------------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| SPA loses per-page HTML, `<title>`, meta and crawlability               | Lower SEO / link previews        | Decision D1; if needed, add a build-time prerender step (e.g. `vite-plugin-ssg`-style) that writes static HTML per route without changing app code |
| 13 MB dataset split wrong (too many files, slow first paint)            | Slow loads                       | Manifest-only first load, per-page JSON, prefetch next page, measure in Phase 2                                                                    |
| React re-renders fight the DOM highlighter / injected buttons           | Broken highlighting              | Render article once per slug; portals for buttons; keep CSS Custom Highlight API                                                                   |
| StrictMode double-mount creates two controllers                         | Double speech, leaks             | Module-level singleton or ref + idempotent create/dispose; unit-test it                                                                            |
| Autoplay still blocked on some browsers after client navigation         | Continuation stops               | Keep watchdog + _Continue reading_ fallback; e2e case for `not-allowed`                                                                            |
| Vercel rewrite shadows `/api/*`                                         | MOSS breaks in production        | Negative-lookahead rewrite; verify in preview before cutover                                                                                       |
| oxlint/oxfmt/TS 7 compatibility or missing rules (e.g. type-aware lint) | Tooling gaps                     | Pin versions; keep `tsc --noEmit` as the type gate; fall back to TS 5.9 if needed                                                                  |
| Porting 14 test suites + new e2e adds time                              | Schedule                         | Phase 1 ports tests mechanically; e2e scoped to the 8 specs above                                                                                  |
| Raw HTML rendering (`dangerouslySetInnerHTML`)                          | XSS surface unchanged from today | Content is a frozen local snapshot; keep the README note; never inject user input                                                                  |
| MOSS prefetch of the next message could over-spend                      | Cost                             | Only warm the next message when `autoNext` is on; reuse the existing cache/concurrency limits                                                      |

---

## 10. Open decisions (need owner input before Phase 1)

| #   | Question                                                                            | Recommendation                                                                                                                             |
| --- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| D1  | Accept a pure SPA (single `index.html`, client-rendered content, no per-page meta)? | **Accept** for a personal offline archive; add prerendering later only if SEO matters                                                      |
| D2  | Keep Astro in the repo during migration, or replace in place on a branch?           | **Replace in place on `feature/react-spa`**, deleting Astro in Phase 6 (shared `api/`, scripts, libs and tests make a parallel app costly) |
| D3  | Retire the `bot-tts-continue` `sessionStorage` marker entirely?                     | **Retire it** on the SPA path; keep the in-memory `pendingContinuation` flag and the _Continue reading_ fallback                           |
| D4  | Search index: one ~4 MB file on demand, per-section chunks, or a Web Worker?        | **One file on demand** for parity in v1; revisit chunks/worker after measuring                                                             |
| D5  | TypeScript 7.1 (native) or stay on 5.9?                                             | Try **7.1** in Phase 1; fall back to 5.9 if oxlint/Vitest/Vite integration is not clean                                                    |
| D6  | Add a GitHub Actions CI workflow (lint, typecheck, unit, build, e2e)?               | **Yes**, after Phase 5 — there is no CI today                                                                                              |
| D7  | Router: `react-router` v8 vs a hand-rolled router?                                  | **react-router** (declarative, `basename`, loaders, well known)                                                                            |

---

## 11. Reference

- Current read-aloud design and page-lifecycle notes: [`docs/read-aloud/plan.md`](../read-aloud/plan.md) (§7.14 is
  superseded by §4.5 here).
- Current search design: [`docs/search-engine/plan.md`](../search-engine/plan.md).
- Speech core to reuse: [`src/lib/tts/`](../../src/lib/tts/) — `types.ts`, `text.ts`, `segments.ts`, `extract.ts`,
  `voices.ts`, `engine.ts`, `browser.ts`, `settings.ts`, `highlight.ts`, `controller.ts`, `moss/*`.
- Proxy to keep: [`api/moss/`](../../api/moss/).
