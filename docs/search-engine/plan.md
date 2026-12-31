# Search engine improvement plan

Status: implemented and validated. **Note:** the Astro pieces referenced below (`search.astro`, `search-index.json.ts`,
`src/lib/archive.ts`) were replaced by the Vite + React SPA migration ([`docs/react-spa/plan.md`](../react-spa/plan.md));
the index is now built to `public/data/search-index.json` by `scripts/build-data.mjs` and rendered by
`src/app/routes/SearchPage.tsx`. The search algorithm and URL parameters are unchanged.

## Goals and constraints

- Make relevant pages and resources easier to find and let readers reach every match.
- Keep search local, compatible with the static Astro build and usable without an external search service. Do not send queries to a third party.
- Preserve existing links, direct PDF downloads, base-path support, and shared `q` and `exact` URLs.
- Preserve the current set of matches for existing queries unless a change is explicitly approved. Improve ordering and presentation first.

## Current behavior and evidence

- [`getSearchEntries`](../../src/lib/archive.ts) builds one entry per page or resource; [`search-index.json.ts`](../../src/pages/search-index.json.ts) exposes the full text as JSON. The running local site served 1,571 entries: 1,510 pages and 61 resources, including 43 direct-download links. The response was about 4.7 MB uncompressed; transfer size and loading time depend on the server and device.
- [`searchEntries`](../../src/lib/search.ts) lowercases and scans title, date, section, and body on each input change. Every unquoted term must occur somewhere in those fields; quoted phrases and the exact-phrase toggle require a contiguous substring within one field. Matching is substring-based, including inside words.
- Ranking adds 10 points per term found in the title; other matches tie in archive order. It does not distinguish an exact title or a complete phrase from scattered title words. Different entries can legitimately have the same title, such as a message and a prayer, so title alone is not a safe deduplication key.
- [`search.astro`](../../src/pages/search.astro) reports the total but renders only the first 100 hits with no way to reach the remainder. For example, `mercy` currently finds 725 entries. Snippets use the earliest body match, which may not show the most useful context; a title-only match displays the beginning of the body.
- The search index contains human-readable dates in more than one format, such as `Monday, February 20th, 2012 @ 00:20` and `Jul 7, 2017 at 4:02 PM`, not consistently ISO dates. Some entries are undated. Existing dates are also searchable as text.
- [`search.test.mjs`](../../tests/search.test.mjs) covers core parsing, phrase matching, snippets, and HTML escaping; [`archive.test.mjs`](../../tests/archive.test.mjs) checks index coverage and direct-download links.

## Proposed work

### 1. Establish a relevance and performance baseline

- Create a small, reviewed query set using real archive entries and synthetic edge cases: title, body-only, cross-field, quoted phrase, exact phrase, partial word, date, resource, and no-result queries. Record expected matches and a few expected top results; include common queries with more than 100 matches.
- Measure index transfer and parse time, and search-to-render latency for short, common, and multiword queries on a documented browser/device and throttling profile. Record median and p95 over repeated runs, excluding initial load from warm-query timings. Measure the production build as well as local development.
- Treat the current match set and order as a comparison baseline, not as evidence that the order is ideal. Review intended ranking changes against the query set.

### 2. Improve ranking and snippets without losing matches

- Retain the existing parser and AND/substring eligibility rules, including quoted phrases, exact mode, case-insensitivity, and matches across fields. Keep existing handling of whitespace and malformed quotes unless a separate behavior change is agreed.
- Rank eligible matches deterministically: favor an entire query or phrase in the title, then stronger title-term coverage, followed by body or metadata matches. Use original archive order as the final tie-breaker. Choose and document the precise scoring rules using the baseline queries, rather than tuning to one example.
- Carry enough match information to choose a useful body passage containing the strongest available match. Clearly handle title- or metadata-only hits with a body preview; highlight only actual matches and continue escaping all rendered content.
- Preserve each entry independently, even when titles or body text repeat, and retain its original destination and download behavior.

### 3. Make all results usable

- Replace the silent 100-result cutoff with accessible pagination or a **Show more** control; initially show a bounded batch, indicate how many of the total are shown, and make every hit reachable without changing the order.
- Add clearly labeled filters for content type (all, pages, resources) and section/category. Apply them after matching, show the filtered total, and provide a clear way to reset them. With no query, retain the current indexed-count state rather than implicitly listing the archive.
- Preserve `q` and `exact` links. If filters are made shareable, add optional URL parameters without changing the meaning of existing links; define defaults and handle invalid values explicitly. Verify reload and browser navigation behavior.
- Add a persistent accessible label for the search input, keyboard-operable controls, visible focus, and concise live announcements for loading, result count, no results, and errors. Avoid announcing every intermediate keystroke. Keep results legible on mobile and in both color modes.

### 4. Reduce perceived and actual cost

- Debounce input and avoid rendering hidden results. Measure before and after against the same baseline; do not introduce a dependency or a separate search service merely on the assumption that one is needed.
- If warm-query latency remains noticeable, evaluate pre-normalizing searchable fields or a build-time client-side index. Measure index size, startup cost, memory, and match parity before choosing an approach. Consider a worker only if main-thread responsiveness remains a problem; avoid stale results when queries change rapidly.
- Keep index loading and failures explicit, including a retry path; never report an empty result set as success when the index fails to load. Ensure generated assets and links work at both `/` and a configured base path.

### 5. Optional date filtering, after a date audit

- Inventory all source date formats and malformed or missing values. If dates can be parsed reliably, generate a separate normalized calendar date at build time while keeping the original date for display and text search. Do not use timezone conversion that changes the source calendar day.
- Provide inclusive from/to filters only after coverage is verified. Include undated or unparseable entries when no date bound is set; exclude them when a bound is active and explain that behavior. Validate invalid and reversed ranges visibly. Do not silently guess ambiguous dates.

## Validation and acceptance

- Existing search and archive tests continue to pass. Add focused tests for ranking and stable ties, match-set parity, quoted and exact searches, case and partial-word behavior, cross-field matches, overlapping highlights, escaped markup, empty/malformed input, and metadata-only snippets.
- Test result counts and access past the first 100, filters and reset, URL restoration, loading failure/retry, keyboard and screen-reader status behavior, mobile layout, and both color modes. Verify direct PDF downloads and ordinary page/resource links, including a non-root base path.
- If date filters are implemented, test each observed format, inclusive boundaries, invalid ranges, missing dates, and preservation of original date text.
- Compare the reviewed relevance set before and after: all required matches remain present, and the agreed top results improve without unexplained regressions. Record timings and index size alongside the baseline; investigate any material regression. Set device-specific latency or payload budgets from the measured baseline before selecting an index or worker architecture.
- Run the relevant search/archive tests, type-check, lint, and a production build; update the README if user-facing search behavior changes.

## Progress

- Baseline captured before changes: 1,571 entries (1,510 pages, 61 resources); served index was 4,702,395 bytes uncompressed. Query match sets: `mercy` 725, `seal of the living god` 97, `"seal of the living god"` 89, `warning` 393, `rosary` 96, `crusade prayer 33` 32, `latin seal of the living god` 2, `2012` 493, `merc` 746, and `no-such-term-xyz` 0. Node 26.11.1 warm search timing was median 9.5–14.6 ms and p95 11.1–18.0 ms across the query set.
- Implemented deterministic ranking in [`search.ts`](../../src/lib/search.ts): title phrase bonus (+50), title term coverage (+10 per term), metadata term match (+2), and body match (+1), with original archive order as the tie-breaker. Match eligibility and parser behavior are unchanged.
- Improved snippet selection to center on the strongest (longest) matching term, while retaining safe previews for title/metadata-only hits and HTML escaping.
- Added build-time date normalization in [`dates.ts`](../../src/lib/dates.ts) and `dateIso` on search entries while keeping original date text searchable. All 1,569 parseable dates are normalized; the introduction and one malformed date remain undated and are excluded only when a date bound is active.
- Updated [`search.astro`](../../src/pages/search.astro) with a persistent accessible label, 150 ms debounced input, bounded batches of 50 with a Show more control, content-type and section/category filters, inclusive from/to date filters, clear-filters action, shareable `q`/`exact`/`type`/`section`/`from`/`to` URL parameters, validation messages, and explicit loading-error/retry handling. Styles were added in [`global.css`](../../src/styles/global.css) for responsive filters, focus states, and error messages.
- Added focused tests in [`search.test.mjs`](../../tests/search.test.mjs) for ranking stability, duplicate preservation, filters, date parsing, invalid ranges, archive date coverage, and match-set parity.
- Post-change measurements: index is 4,738,482 bytes uncompressed (+36,087 bytes, about 0.8%, for `dateIso`); Node warm search median is 8.1–12.2 ms and p95 8.9–13.8 ms. In the local browser (Playwright, local dev server), index fetch + text + parse measured about 61–73 ms fetch/text and 4.6–7.9 ms parse per run. No worker or separate index format was needed.
- Browser verification covered results beyond 100 via Show more, content-type filtering (47 resource results for the seal query), section option updates, inclusive date filtering (2 results for 2012-02-20), reversed-range validation, invalid URL parameter handling and cleanup, reload restoration of date parameters, loading-failure error state and successful retry, and the accessible snapshot. Mobile viewport verification at 390 px showed no horizontal overflow, both colour modes rendered, and a production build under `/bot/` emitted `/bot/search-index.json` and `/bot/...` result links. Existing direct-download links and archive tests remain passing.
- Validation run: `npm test` (17 passing), `npm run typecheck` (0 errors), `npm run lint`, `npm run format:check`, `npm run build`, and a non-root `astro build --base /bot/` verification.

## Out of scope for the initial improvement

Typo tolerance, stemming, semantic/AI search, synonyms, analytics, and a hosted search backend. These change matching semantics, privacy, complexity, or operating costs and should be considered separately after the baseline and core improvements.
