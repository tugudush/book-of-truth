# Project, feature, and codebase review

**Reviewed:** 2027-01-02  
**Revision reviewed:** `3419726` (working tree subsequently updated for resolved items)  
**Last status update:** 2027-01-02  
**Scope:** Repository architecture, major user features, data handling, deployment, and representative tests. This is a targeted review, not an exhaustive security, accessibility, content-authenticity, or legal audit.

**Status key:** ✅ **Resolved** in the current working tree · ⏳ **Open** (unchanged or still recommended).

## Executive summary

At the original review, the highest-priority concerns were potential data loss or false confidence in backups and a Clear app data success message that did not verify audio-cache deletion. **Both are now resolved**, along with generated-data publication safety, modal keyboard behavior, and offline/direct-PDF documentation and links.

One operational item remains open: **shared-key MOSS deployments only have per-process rate limiting**, so they still need stronger quota/budget controls before relying on a deployment-provided key. Expand browser coverage (Firefox/WebKit) and perform manual assistive-technology testing if required.

### Findings status summary

| Finding                                                      | Original priority | Status                                                    |
| ------------------------------------------------------------ | ----------------- | --------------------------------------------------------- |
| Incomplete backup can erase selected data during Replace     | High              | ✅ Resolved                                               |
| Export can silently produce an incomplete backup             | High              | ✅ Resolved                                               |
| Clear-data success does not confirm cached audio was deleted | Medium            | ✅ Resolved                                               |
| Generated-data rebuilds are destructive and non-atomic       | Medium            | ✅ Resolved                                               |
| Shared MOSS key has only per-process rate limiting           | Medium            | ⏳ Open                                                   |
| Modal keyboard behavior is incomplete                        | Medium            | ✅ Resolved                                               |
| Offline and direct-PDF expectations need clarification       | Medium            | ✅ Resolved (clarified; offline PWA support not required) |

## Project and feature overview

| Area         | Current behavior                                                                                                                                                                                                                                                  | Review                                                                                                                                                                                                       |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Archive      | 1,510 introduction, message, prayer, and litany pages, plus 61 resources, from the 2026-12-14 snapshot. Pages are grouped by section and support previous/next navigation.                                                                                        | Clear structure and provenance. The source data is frozen; the original crawl tooling is not included.                                                                                                       |
| Resources    | Resource pages provide converted text and original PDFs; 43 Seal of the Living God entries offer direct PDF downloads alongside **Read text** links, and **Open resource page** links in Archive search.                                                          | ✅ Earlier direct-PDF link parity gap addressed without removing direct downloads.                                                                                                                           |
| Search       | Client-side archive search supports quoted phrases, exact matching, section/type/date filters, ranking, and incremental display. Separate personal-note and bookmark-note scopes do not require the archive search index.                                         | Good feature coverage and lazy loading. The generated index measured 4.53 MiB locally; measuring startup and typing responsiveness on slower devices remains an optional optimization check.                 |
| Reader data  | Bookmarks, bookmark notes, personal notes, reading position, and appearance settings live in browser storage. Backup supports category selection and merge/replace; clear-data supports selective removal.                                                        | ✅ Backup export/import/corruption safeguards and clear-data completion checks implemented (see resolved findings below). Data remains browser-local unless explicitly exported.                             |
| Read aloud   | Browser speech and optional MOSS speech support paragraph playback, highlighting, voice/rate settings, and optional continuation. MOSS synthesizes through a proxy and caches audio. Prefetch queue order no longer depends on WebCrypto digest completion order. | Browser speech support and voices vary by environment; MOSS requires network access and can incur charges. ⏳ Shared-key rate limiting remains deployment-local (below).                                     |
| Presentation | Light, dark, and system theme; responsive desktop/mobile layouts; navigation, bookmarks dialog, and data-management dialogs.                                                                                                                                      | ✅ Modal focus trapping, inert background, Escape, and focus restoration added to Backup and Clear app data dialogs and tested in Chromium. Full screen-reader and Firefox/WebKit audits were not performed. |

Feature behavior is documented in the [README](../../README.md#web-app-vite--react--typescript); direct-download and read-text links are implemented in [ResourcesPage.tsx](../../src/app/routes/ResourcesPage.tsx#L50) and [SearchPage.tsx](../../src/app/routes/SearchPage.tsx#L28).

## Architecture and maintainability

- [main.tsx](../../src/main.tsx#L20) composes the theme, bookmark, archive, and speech providers around a React Router application. Route components handle reading, search, notes, and resources.
- [build-data.mjs](../../scripts/build-data.mjs#L454) stages and verifies archive snapshots before publishing into `public/data`. [data.ts](../../src/lib/data.ts#L13) fetches these on demand, caches promises in memory, and removes failed requests so retries can work.
- Local-data logic is separated into storage helpers, stores, and UI. The versioned [backup implementation](../../src/lib/backup.ts#L147) requires version‑1 category fields, refuses unchecked export on storage-read failures, excludes the MOSS key, and reports write/read failures during import.
- Speech has a controller, browser adapter, MOSS adapter, and bounded cache. [adapter.ts](../../src/lib/tts/moss/adapter.ts#L324) enqueues prefetches in input order after resolving cache keys via `Promise.all`. The [MOSS proxy](../../api/moss/speech.ts#L16) validates input, limits text length, sets a timeout, and does not include credentials in its response.
- Archive HTML is rendered as trusted snapshot content. [localiseBodyHtml](../../src/lib/paths.ts#L20) rewrites links but is not an HTML sanitizer. If an automated refresh or third-party content ingestion is introduced, establish a sanitization and provenance boundary before rendering new content.

## Findings and detailed status

Priorities reflect expected user impact and likelihood in the original reviewed implementation, not a formal risk assessment.

### ✅ Resolved (High): An incomplete backup can erase selected data during Replace

**Status:** Resolved — fixed and covered by regression tests on 2027-01-02.

**Original finding:** `parseBackup` treated missing bookmark and personal-note fields as empty lists and missing settings/reading-position fields as defaults, so `{"format":"book-of-truth-backup","version":1,"data":{}}` was accepted without warnings. Choosing **Replace** then deleted existing data in those categories.

**Resolution:**

- [parseBackup](../../src/lib/backup.ts#L377) now rejects version‑1 files missing any field from `DATA_CATEGORIES` (`bookmarks`, `personalNotes`, `lastReading`, `speech`, `theme`) with an `incomplete (missing ...)` error before preview or import.
- Explicit empty categories (`bookmarks: []`, `personalNotes: []`, `lastReading: null`) remain valid and intentionally clear those categories only when selected in **Replace** mode.
- Merge mode reads stored bookmarks, personal notes, and reading position strictly and skips/report failures rather than treating unreadable arrays as empty.

**Tests:** `tests/backup.test.ts` covers `data: {}`, partially missing fields, one-field-at-a-time omission, explicit empty Replace clearing, and merge over corrupt local data without overwriting the original bytes.

### ✅ Resolved (High): Export can silently produce an incomplete backup

**Status:** Resolved — fixed and covered by regression tests on 2027-01-02.

**Original finding:** `createBackup` used degrading readers that returned empty/default values when storage threw or stored lists were malformed, and `BackupDialog` reported export success. Editing/merging could also overwrite unreadable stored collections with a seemingly empty list.

**Resolution:**

- [createBackup](../../src/lib/backup.ts#L147) returns a discriminated `CreateBackupResult` and fails with a descriptive error when storage is unavailable, `getItem` throws, stored bookmark/personal-note lists contain malformed JSON/non-arrays, or stored reading position JSON parses to no valid entry. No file is downloaded on failure; [BackupDialog](../../src/components/BackupDialog.tsx#L120) shows `role="alert"` feedback.
- Strict readers (`readBookmarksStorage`, `readPersonalNotesStorage`, `readLastReadingStorage`) distinguish absent storage (`null` -> empty) from corrupt/unreadable storage. [bookmarkStore.ts](../../src/lib/bookmarkStore.ts) and [personalNoteStore.ts](../../src/lib/personalNoteStore.ts) mutators read strictly before writing, so corrupt stored arrays are not silently overwritten by toggles, note edits, or removals (explicit Clear remains available for recovery).

**Tests:** `tests/backup.test.ts` and `tests/ui/BackupDialog.test.tsx` cover `null` storage, throwing `getItem`, malformed JSON, non-array JSON, corrupt last reading, blocked export download URLs, and unchanged corrupt source values after failed merge/read.

### ✅ Resolved (Medium): Clear-data success does not confirm cached audio was deleted

**Status:** Resolved — fixed and covered by regression tests on 2027-01-02.

**Original finding:** ClearDataDialog judged success only from local/session storage removal and displayed completion immediately, while `SpeechProvider` fired `clearMossCache()` without awaiting or checking its boolean result.

**Resolution:**

- Added [clearAppDataWithAudio](../../src/lib/appData.ts#L190), which runs storage deletion and, when speech is selected, awaits the provided audio-cache clearing function (returning `ok`, `storageOk`, and `audioCacheCleared`).
- [ClearDataDialog.tsx](../../src/components/ClearDataDialog.tsx) awaits the result, disables buttons while clearing, and separates failure messages into browser-storage failure, cached MOSS audio failure, or both (e.g. advising the user to close other tabs on the site that may hold IndexedDB handles and retry).
- [AppLayout.tsx](../../src/app/layout/AppLayout.tsx) passes `SpeechProvider`'s `clearMossCache` (which clears both in-memory and IndexedDB cache); `SpeechProvider`'s `APP_DATA_CLEARED_EVENT` handler now only reloads speech settings to avoid an un-awaited background double deletion.

**Tests:** `tests/app-data.test.ts` and `tests/ui/ClearData.test.tsx` cover pending promises blocking completion, rejected/resolved-false cache results, rejected promises rejecting without uncaught errors, and skipping audio clearing when speech is not selected.

### ✅ Resolved (Medium): Generated-data rebuilds are destructive and non-atomic

**Status:** Resolved — fixed and covered by regression, concurrency, and multi-process test runs on 2027-01-02.

**Original finding:** `scripts/build-data.mjs` ran `rm public/data` before sequentially writing thousands of files, causing missing/partial directories for concurrent readers and leaving an incomplete tree if interrupted.

**Resolution:**

- [build-data.mjs](../../scripts/build-data.mjs#L454) writes all outputs to a unique staging directory under `public/` first and verifies manifest, search-index, resources-index, page counts, and resource counts.
- On any failure or interruption during staging/verification, live `public/data` is completely untouched and staging is cleaned up.
- Publication ([publishStagedDirectory](../../scripts/build-data.mjs#L179)) takes an exclusive cross-process lock file (`public/.data.build.lock`, race-safe rename-before-unlink stale reclaim and timeout), compares file contents to skip unchanged files, and publishes changed files via atomic same-directory temporary-file writes and `rename()` renames. Payload files publish before `manifest.json`/`search-index.json`/`resources/index.json`, with obsolete per-slug JSON removed only afterward.
- `public/data` and its subdirectories are intentionally never renamed as directories (tested: Windows prohibits directory renames while Vite's recursive file watcher holds handles to them).

**Tests:** `tests/build-data.test.ts` covers simulated crashes in pre-publish hooks (live tree byte-identical to before), concurrent `buildData()` calls, cross-process Node workers running builds simultaneously, readers continuously parsing manifests/search indexes during publishing without JSON errors, obsolete-file cleanup, and no leftover staging/lock files.

### ⏳ Open (Medium): Shared MOSS key has only per-process rate limiting

**Status:** Open — intentionally excluded from the implementation pass and unchanged in code.

When a server key is configured, the proxy uses an in-memory token bucket ([rate limiter](../../api/moss/_shared.ts#L222), [speech handler](../../api/moss/speech.ts#L21)). In a serverless deployment, separate instances and instance restarts do not share that state; request limits also do not directly cap total billed characters or spending.

**Impact:** Useful as a best-effort per-instance control, but not a deployment-wide quota or spending guarantee.

**Recommendation:** Before enabling a shared paid key for public use, add a shared rate/quota mechanism and provider-side budget monitoring or limits. Document operational responsibility and test across instances. Also expand CI/Playwright browser coverage (currently Chromium only) where relevant compatibility is required.

### ✅ Resolved (Medium): Modal keyboard behavior is incomplete

**Status:** Resolved — fixed and covered by jsdom and real-browser Chromium tests on 2027-01-02. Manual screen-reader testing is still recommended for assistive-technology certification.

**Original finding:** Backup and Clear app data dialogs declared `aria-modal` and handled Escape, but did not contain Tab focus, make background content inert, or explicitly restore focus to the opener.

**Resolution:**

- Added [useModalDialog.ts](../../src/lib/useModalDialog.ts#L93): initial focus on close button, Tab/Shift+Tab wrap-around, focusin pull-back if focus leaves the dialog, making background siblings outside the dialog inert (`inert` attribute/property and `aria-hidden="true"`, reference-counted for nested cleanups and restored on unmount), Escape closing with `preventDefault`/`stopPropagation`, and focus restoration to the previously active element on close.

**Tests:** `tests/ui/BackupDialog.test.tsx` and `tests/ui/ClearData.test.tsx` verify focus trapping, wrap-around, focus pull-back, inert/aria-hidden application and removal, Escape closing once, and focus return to header triggers. `e2e/resources.spec.ts` verifies real Tab keys keep focus inside and Escape restores focus on the Backup trigger in Chromium.

### ✅ Resolved (Medium): Offline and direct-PDF expectations need clarification

**Status:** Resolved as clarification and access-path improvement (offline PWA behavior was explicitly not a new requirement) on 2027-01-02.

**Original finding:** Offline snapshot wording could be read as promising an offline-capable hosted app (the SPA fetches JSON on demand and has no service worker); direct-PDF links bypassed in-app reading, notes, and speech affordances.

**Resolution:**

- [README.md](../../README.md#book-of-truth--local-archive-snapshot) now explicitly explains what "offline" means (serving a built `dist/` locally without internet works once built; hosted Vercel deployments are non-PWA and fetch `public/data/*` over network, and MOSS/network-backed voices and remote downloads still need connectivity).
- Associated change log/README sections document the backup export strictness, clear-data cache behavior, publication locking, and modal keyboard behavior.
- Direct PDF links remain unchanged (`href` and `download` attributes), while [ResourcesPage.tsx](../../src/app/routes/ResourcesPage.tsx#L53) adds **Read text** links to each direct-download resource's converted page and [SearchPage.tsx](../../src/app/routes/SearchPage.tsx#L28) adds **Open resource page** links on direct-PDF Archive search results. From there readers can bookmark, write notes, and use read-aloud.

**Tests:** Added `tests/ui/ResourcesPage.test.tsx`, extended `tests/ui/SearchPage.test.tsx` to check both download and resource-page links, and extended `e2e/resources.spec.ts` to click through Read text to the converted resource page with PDF link and speech controls intact.

## Validation and coverage

| Check                                                                | Result                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run lint`                                                       | Passed (latest run after adapter prefetch-order fix: 2027-01-02 ~02:33).                                                                                                                                                                                                                                                                                                                                       |
| `npm run typecheck`                                                  | Passed.                                                                                                                                                                                                                                                                                                                                                                                                        |
| `npm run format:check`                                               | Passed.                                                                                                                                                                                                                                                                                                                                                                                                        |
| `npm test`                                                           | Latest full run passed: **30 files, 184 tests**. Note: subsequent stress runs of `tts-moss-adapter.test.ts` are all green after the `Promise.all` prefetch-order fix, including **10 consecutive adapter file runs**; a prior run once hit an out-of-order WebCrypto digest completion in `"prefetch keeps its slots while an on-demand speak request is in flight"`, now fixed at the source in `adapter.ts`. |
| Targeted Playwright (Chromium, production `npm run build` + preview) | Passed on 2027-01-02: **24 desktop-chromium tests** (`resources`, `clear-data`, `notes-and-backup`, `bookmarks`, `navigation`, `search`) and **9 mobile-chromium tests** (`resources`, `navigation`, `clear-data`).                                                                                                                                                                                            |
| `npm run build`                                                      | Passed via Playwright `webServer` build step (production build and Vite preview).                                                                                                                                                                                                                                                                                                                              |
| Browser                                                              | Home page inspected during review; targeted real-browser flows verified in Playwright. A persistent screen-reader session (NVDA/VoiceOver) and Firefox/WebKit runs were not executed.                                                                                                                                                                                                                          |

Checks ran locally with Node 26.11.1; CI specifies Node 24 and runs lint, formatting, type-checking, unit tests, and Playwright Chromium ([CI workflow](../../.github/workflows/ci.yml#L14)).

## Suggested order of work

1. ✅ **Resolved:** Harden backup validation and storage-read failures; add regression tests (done).
2. ✅ **Resolved:** Make clear-data completion reflect the actual IndexedDB cache deletion result (done).
3. ✅ **Resolved:** Make generated-data publication safe for interrupted and concurrent runs (done).
4. ✅ **Resolved:** Fix modal keyboard behavior and test with keyboard and automated browser flows (done; manual screen-reader verification optional).
5. ✅ **Resolved:** Clarify offline and direct-PDF feature expectations and provide in-app access links (done; full offline PWA support not implemented because it was not required).
6. ⏳ **Open:** Strengthen shared MOSS quotas before relying on a deployment-provided paid key steady-state in public use, and optionally expand cross-browser coverage (Firefox/WebKit) and manual assistive-technology testing.

The archive's content rights and personal-use limitations are noted in the [README](../../README.md#notes). This review did not verify permission to redistribute the snapshot or assess the theological claims of its contents. The original crawl tooling is not in this repo (`data/` and `book-of-truth/` are frozen snapshots).
