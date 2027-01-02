# MOSS Automatic Voice by Message Sender — Implementation Report

**Branch:** `feature/auto-voice`  
**Commit:** `28fef6c` (`Add MOSS automatic voice selection by message sender`, pushed to `origin`)  
**Scope:** MOSS AI read-aloud engine only (the built-in Browser voice engine is unaffected)

## 1. Requirement

From [auto-voice.mp4](./auto-voice.mp4) (narrated walkthrough with spoken audio analyzed via Gemini) and follow-up confirmation:

1. When the **MOSS voice** setting is **Automatic (recommended)** and the **MOSS AI (natural)** voice engine is active, the player should choose a voice appropriate to who the message is from rather than picking one arbitrary default voice.
2. Messages from **Mary** use **Iona**.
3. Messages from **Jesus** use **Osric**.
4. If the sender of a message **cannot be determined or mapped**, use **Osric**.
5. Explicit behaviours demonstrated in the recording:
   - The user should not have to choose a specific voice in the dropdown for sender mapping to apply.
   - Picking an explicit voice overrides this behavior for every message.

The fixed voice IDs provided were:

| Key     | Name  | MOSS Voice ID                          | Used for                           |
| ------- | ----- | -------------------------------------- | ---------------------------------- |
| `jesus` | Osric | `8145ed9d-8938-4eaf-9a33-8a0973585334` | Jesus messages + unmapped fallback |
| `mary`  | Iona  | `ac3d9ccb-469d-4c90-9c70-6375e803955f` | Mary messages                      |

## 2. Behavior Summary

For `engine === 'moss'` with `mossVoiceId === null` (**Automatic**):

- **Mary messages** play with **Iona** (`ac3d9ccb-469d-4c90-9c70-6375e803955f`).
- **Everything else** (Jesus sign-offs plus unmapped messages such as God the Father, Holy Spirit, Crusade prayers, Seal texts, footnotes, and Introduction) plays with **Osric** (`8145ed9d-8938-4eaf-9a33-8a0973585334`).
- Works immediately on the very first playback — the dropdown's voice list does **not** need to be loaded first, and reading for `Osric`/`Iona` uses the fixed IDs (no extra `/api/moss/voices` request required).
- **Continue to the next message** updates the voice on the same reused speech engine when crossing between speakers, so consecutive auto-advanced pages switch between `Iona` and `Osric` seamlessly without replaying or tearing down the previous page's audio.
- If the voice list _has_ been loaded via **Load voices**, the matching full `MossVoice` object Metadata is used when available.
- Selecting a specific **MOSS voice** (`mossVoiceId` non-null) forces that specific voice for **all** messages.
- Switching back to **Automatic (recommended)** immediately restores sender-based voice resolution.

## 3. Sender Detection (`src/lib/tts/speaker.ts`)

`detectMessageSender(blocks)` inspects the message's speakable blocks (from the existing `extractBlocks` pipeline) and returns `'jesus'`, `'mary'`, or `null`.

### 3.1 Mary rules (`'mary'`)

- **Mary prefixes in the page title** (the leading title read together with the first paragraph):
  - `Mother of Salvation`, `Mother of God`, `Virgin Mary` (case-insensitive).
- **Closing signature candidate lines** (up to the last 8 short lines/sentences near the end of the body):
  - `Your Mother`, `Your beloved Mother`, `Your loving/heavenly/blessed/dear/precious Mother` (up to 90 chars), including `Your beloved Mother Mother of Salvation`.
  - `Mother of Salvation`, `Mother of God`, `Mother of Peace…`, `Mother of Mercy…`.
  - Marian titles containing `Our Lady of the Roses`, `Our Lady of Mount Carmel`, `Our Lady of Fatima`, `Our Lady of Guadalupe`, `Our Lady of Lourdes`, `Our Lady of Mercy`, or `Our Lady of Peace`.

### 3.2 Jesus rules (`'jesus'`)

- **Standalone line `Jesus`**, or short lines (≤ 100 chars) starting with:
  - `Your` / `Yours` / `My` + a role phrase containing `Jesus`, `Saviour`, `Savior`, or `Christ Jesus` (catches `Your Jesus`, `Your beloved Jesus Christ`, `Your loving Saviour`, etc., once trailing punctuation/EOL is stripped).
  - `Jesus Christ`, `Saviour of (all) Mankind`, `Redeemer of Mankind`, `I Am Jesus`.

### 3.3 Handling inline sign-offs

Source HTML separates paragraphs with double `<br><br>` breaks, but some pages leave a trailing single `<br>` before the signature so `extractBlocks` merges it into the last paragraph. The detector therefore also checks the **trailing sentence fragment (up to 120 chars)** of the last block when that block exceeds 120 characters.

### 3.4 Text normalization and false-positive guards

- Uses `normalizeSpeechText` (preserves words, normalizes quotes/whitespace) with additional leading quote/bullet/asterisk stripping and trailing punctuation removal.
- Exact character caps (90–120 chars) and start-of-line anchoring prevent body sentences that merely mention `"Mother"` or `"Saviour"` (e.g. `"Compare Me to a Mother who has to..."` or `"the Hand of My Father will fall"`) from being misclassified as sign-offs.

### 3.5 Archive coverage audit

Audited against every page JSON in `public/data/pages` via `extractBlocks` on real DOM nodes:

| Category                              | Pages                   | Automatic MOSS voice |
| ------------------------------------- | ----------------------- | -------------------- |
| Detected Mary sign-off / title        | 273                     | Iona (`mary`)        |
| Detected Jesus sign-off               | 1,116                   | Osric (`jesus`)      |
| God the Father / `God the Most High`  | 99 (fallback, unmapped) | Osric (fallback)     |
| Crusade prayers / Holy Spirit / other | 22 (fallback, unmapped) | Osric (fallback)     |
| **Total page slugs audited**          | **1,510**               |                      |

Within the explicitly matched Jesus vs. Mary sign-offs, **0** conflicting classifications were found.

## 4. Code Changes

| File                                 | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/tts/speaker.ts` _(new)_     | `MessageSender` type and `detectMessageSender` pure function.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `src/lib/tts/moss/settings.ts`       | Added `MOSS_AUTO_VOICE_IDS` (`jesus` = Osric, `mary` = Iona) and `MOSS_AUTO_VOICE_NAMES` labels.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `src/lib/tts/controller.ts`          | Added private `pageAutoVoice` field and `resolveAutoVoiceForPage()`. `resolveMossVoice()` prioritizes `pageAutoVoice` when no explicit `mossVoiceId` is saved. `play()` resets and computes per-page auto voice after `ensureMossReady()`. After `engine.load(segments)` it calls `engine.setVoice(...)` while the engine is idle so reused engines (auto-next continuation) swap voices cleanly with order `load -> setVoice -> play`. `setPage` resets `pageAutoVoice`; `setMossVoice` recomputes it when returning to `null` (Automatic); `reloadSettings` and `applyMossKey` clear/refresh it consistently. |
| `src/components/SettingsPopover.tsx` | Added a note under **MOSS voice** (shown only in Automatic mode): _"Automatic uses Iona for messages from Mary and Osric for everything else. Pick a specific voice above to use it for every message."_                                                                                                                                                                                                                                                                                                                                                                                                        |
| `README.md`                          | Documented the MOSS sender-voice Automatic mapping and override behavior.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `tests/tts-speaker.test.ts`          | _(new)_ Unit tests for Jesus/Mary sign-offs, title prefix mapping, inline signatures, and `null` for unrecognized/other sign-offs.                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `tests/tts-controller.test.ts`       | Added a `setVoice` event log with `FakeEngine` and tested Osric for Jesus without loading the dropdown list, Iona for Mary, auto-next switching Mary (Iona) → Jesus (Osric) on the same engine without disposing it, manual voice override and restoration to Automatic, unmapped defaulting to Osric with zero `/voices` calls, and browser engine non-interference.                                                                                                                                                                                                                                           |
| `e2e/read-aloud.spec.ts`             | Added end-to-end test routing `/api/moss/config`, `/api/moss/voices`, and `/api/moss/speech` and asserting the actual `voice_id` values sent to synthesis match `Osric` and `Iona` per page, send no extra `/voices` lookup calls, and respect an explicit user-selected voice on subsequent messages.                                                                                                                                                                                                                                                                                                          |

## 5. Important Implementation Details & Edge Cases

- **No engine rebuild on normal auto-next continuation:** Because continuation intentionally reuses `SpeechEngine` so playback flows from message to message, simply fetching `autoVoice` wasn't sufficient — we call `engine.setVoice` _after_ `engine.load` (which resets the engine to `idle` without invoking the playing-state restart logic). That avoids cancelling an in-progress utterance on the same page and guarantees the upcoming segment speaks with the new voice.
- **`mossVoices` list metadata:** Alongside `id` and name, `MossVoice` objects returned by loaded lists are reused when their `id` matches the curated IDs, preserving label details for UI consistency; otherwise a minimal fallback `MossVoice` shape supplies `id`, `name`, and `language: 'en-US'` which the adapter only needs via `voiceURI` (`utterance.voice?.voiceURI`).
- **Browser engine untouched:** `resolveMossVoice` and sender detection only apply when `state.engine === 'moss'`.
- **Persistence unchanged:** Automatic mode remains stored as the absence of `bot-tts-moss-voice` in `localStorage` (`null`), so existing backups, settings imports, and Clear app data flows work without schema migration or changes.

## 6. Verification

All targeted and full suites passed:

- **Full unit test suite:** `npm test` (Vitest) — **31 files, 197 tests passed**.
- **Type check:** `npm run typecheck` (`tsc --noEmit`) — clean.
- **Lint & formatting:** `npm run lint` (`oxlint`) and `npm run format:check` (`oxfmt --check`) — clean.
- **End-to-end:** `npx playwright test e2e/read-aloud.spec.ts --project=chromium` and `-g "MOSS Automatic"` — auto-voice e2e spec (plus the rest of `read-aloud.spec.ts` in its prior full pass) ran green on Chromium with mocked MOSS API routes.

## 7. Repository Notes

- Committed and pushed as `28fef6c` on `feature/auto-voice` (`https://github.com/tugudush/book-of-truth/tree/feature/auto-voice`).
- `docs/auto-voice/auto-voice.mp4` (the 15.5 MB source walkthrough recording) was intentionally left untracked in git so the repository does not bloat with a large screen recording; this report and the automated tests capture the verified behavior.
