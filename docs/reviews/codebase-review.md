# Codebase review

Reviewed 2026-12-31 against `eb1961a`. Scope: application routes, archive data loading and generation, bookmarks, search, read-aloud, MOSS proxy, and representative tests. This is a risk-focused review, not an exhaustive security audit.

## Findings

### P1 - Shared MOSS key has no deployment-wide spending limit

**Evidence:** [speech handler](../../api/moss/speech.ts#L21), [rate limiter](../../api/moss/_shared.ts#L222), [config endpoint](../../api/moss/config.ts#L9).

When `MOSS_API_KEY` is configured, anyone who can reach the proxy can request paid speech without supplying a key. The only application-level limit is an in-memory per-IP bucket. Vercel function instances do not share that map, and instance restarts reset it; different clients also receive independent allowances. Consequently, the advertised per-IP protection is not a reliable deployment-wide request or spending cap.

**Recommendation:** Apply authentication where appropriate and enforce an atomic, shared rate limit and an overall usage budget at a trusted edge or shared store. Treat the current limiter as best-effort only. This is a deployment-conditional risk; no paid requests or deployed-system tests were performed.

### P2 - A stopped or superseded MOSS play request can start later

**Status:** Resolved.

**Evidence:** [asynchronous play](../../src/lib/tts/controller.ts#L447), [stop](../../src/lib/tts/controller.ts#L515), [engine switch](../../src/lib/tts/controller.ts#L532).

`play()` awaits MOSS readiness and potentially a voice-list request, but does not check whether the request is still current afterward. `stop()`, page changes, engine changes, and disposal do not invalidate that pending continuation. A delayed response can therefore initiate playback after the user has stopped or changed context, potentially generating paid audio unexpectedly.

**Resolution:** Play attempts now carry a generation token that is invalidated by `stop()`, page changes, engine/key changes, and disposal. Every await is followed by a stale-attempt check before creating or starting an engine. Regression coverage verifies that a stopped or page-replaced pending MOSS play never starts the engine.

### P2 - Speech continues after leaving a readable page

**Status:** Resolved.

**Evidence:** [provider placement](../../src/main.tsx#L24), [message registration](../../src/app/routes/MessagePage.tsx#L59), [provider lifecycle](../../src/providers/SpeechProvider.tsx#L125), [automatic continuation](../../src/lib/tts/controller.ts#L722).

The speech provider survives route changes, but message and resource pages register a page without unregistering it when they unmount. Navigating to Contents, Search, or Bookmarks leaves the old speech running with no visible stop control. If automatic continuation is enabled, the old queue can also navigate the user away from their new route when it finishes.

**Resolution:** Message and resource pages now unregister their page on unmount, and `SpeechProvider` stops playback whenever the route is not a readable page route. `clearPage()` preserves the pending continuation only while moving to the next message, so automatic continuation still works without an extra cancel. Regression coverage verifies both continuation and manual departure to a non-reading route.

### P2 - MOSS paragraph controls skip or cannot reach packed paragraphs

**Status:** Resolved.

**Evidence:** [MOSS packing](../../src/lib/tts/controller.ts#L467), [segment packing](../../src/lib/tts/segments.ts#L251), [paragraph navigation](../../src/lib/tts/engine.ts#L385), [control labels](../../src/components/ListenBar.tsx#L131).

MOSS combines consecutive paragraphs into a single segment, but next/previous navigation only searches segment starts. For three short paragraphs packed into one segment, Next paragraph does nothing; with multiple packed segments it skips to the next segment instead of the next paragraph. The displayed paragraph number and highlight similarly describe the packed span rather than the paragraph currently being spoken.

**Resolution:** MOSS paragraph controls now rebuild playback from the target paragraph, so every packed paragraph is reachable with next/previous. The controller tracks the active block span and the listen bar reports ranges such as `Paragraphs 1–3 of N`, matching the highlighted packed span. Regression coverage exercises navigation into and out of packed paragraphs.

### P2 - Changing voice filters during a request shows stale results

**Status:** Resolved.

**Evidence:** [filter update and loading guard](../../src/lib/tts/controller.ts#L633), [voice response handling](../../src/lib/tts/controller.ts#L648), [filter controls](../../src/components/SettingsPopover.tsx#L84).

Changing a filter while a voice-list request is in flight updates the visible filter, but the loading guard drops the new request. The old response is then displayed under the new filter, and no automatic refresh follows.

**Resolution:** Voice-list requests now carry a sequence number and an `AbortController`. A filter change aborts or supersedes the previous request, stale responses and errors are ignored, and only the latest request may update the visible voice list. Key changes invalidate pending loads. Regression coverage resolves the older request after the newer filter is applied and verifies the stale response is discarded.

### P2 - Unknown resource routes show a retry error instead of not-found

**Status:** Resolved.

**Evidence:** [SPA rewrite](../../vercel.json#L2), [JSON fetch](../../src/lib/data.ts#L31), [resource error classification](../../src/app/routes/ResourcePage.tsx#L30).

The resource route identifies missing resources only from an HTTP 404. The SPA fallback can instead return `index.html` with HTTP 200 for a missing JSON payload, so JSON parsing fails and the user sees “Could not load this resource” and a retry button indefinitely. The Vercel rewrite also covers these data paths.

**Resolution:** The Vercel rewrite now excludes `/data/` paths, and the client data loader treats an HTML SPA fallback returned for a JSON path as `DataNotFoundError`. Malformed JSON still produces a normal data error rather than a false not-found. Regression coverage verifies both cases.

### P3 - Clearing the MOSS cache can falsely report success

**Status:** Resolved.

**Evidence:** [IndexedDB deletion](../../src/lib/tts/moss/cache.ts#L305), [cache wrapper](../../src/lib/tts/moss/cache.ts#L411), [success message](../../src/components/SettingsPopover.tsx#L110).

IndexedDB deletion resolves on `blocked`, `error`, timeout, or even a synchronous exception; the wrapper also suppresses clear errors. The UI then says the cache was cleared even though persistent audio can still be present, for example when another tab keeps the database open.

**Resolution:** `MossAudioCache.clear()` now returns whether persistent deletion succeeded. `blocked`, `error`, timeout, and synchronous deletion failures report `false`, which propagates through the controller and provider to the settings UI. The UI shows a failure message instead of claiming the cache was cleared. Regression coverage includes blocked and throwing IndexedDB implementations.

## Validation and limitations

- `npm run lint`, `npm run typecheck`, `npm run format:check`, and `npm run build` passed.
- Vitest: **19 files, 128 tests passed**, including new regression coverage for the resolved findings.
- The full Playwright suite and a production deployment were not exercised. No real MOSS requests were made.
