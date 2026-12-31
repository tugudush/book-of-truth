import type { Page } from '@playwright/test';

export interface SpeechStubOptions {
  /** Pre-seed "Continue to the next message" in localStorage. */
  autoNext?: boolean;
  /** Milliseconds between `onstart` and `onend`. */
  utterMs?: number;
  /** Fail every utterance with this error code (e.g. `not-allowed`). */
  failCode?: string | null;
  /** Fail every utterance spoken on a different path than the initial page. */
  failOnOtherPage?: boolean;
  /** Never fire `onstart` (simulates a blocked/stalled engine). */
  hold?: boolean;
  /** Never fire `onstart` once the page has changed (keeps the next page playing). */
  holdOnOtherPage?: boolean;
}

export interface SpeechLogEntry {
  type: 'speak' | 'cancel' | 'resume';
  text?: string;
}

export interface SpeechControl {
  failCode: string | null;
  failOnOtherPage: boolean;
  hold: boolean;
  holdOnOtherPage: boolean;
  utterMs: number;
  startPath: string;
  log: SpeechLogEntry[];
}

/**
 * Replaces `window.speechSynthesis` with a deterministic in-page stub that
 * records every call in `window.__speechLog`. Playback runs on short timers so
 * the read-aloud flow (including auto-continue) can be asserted end to end.
 */
export async function installSpeechStub(
  page: Page,
  options: SpeechStubOptions = {}
): Promise<void> {
  await page.addInitScript((opts: SpeechStubOptions) => {
    try {
      if (opts.autoNext) window.localStorage.setItem('bot-tts-auto-next', 'on');
    } catch {
      // Ignore storage errors.
    }

    const log: SpeechLogEntry[] = [];
    const control: SpeechControl = {
      failCode: opts.failCode ?? null,
      failOnOtherPage: opts.failOnOtherPage ?? false,
      hold: opts.hold ?? false,
      holdOnOtherPage: opts.holdOnOtherPage ?? false,
      utterMs: opts.utterMs ?? 10,
      startPath: window.location.pathname,
      log,
    };
    (window as unknown as { __speechLog: SpeechLogEntry[] }).__speechLog = log;
    (window as unknown as { __speechControl: SpeechControl }).__speechControl = control;

    class FakeUtterance {
      text: string;
      lang = '';
      rate = 1;
      pitch = 1;
      volume = 1;
      voice: unknown = null;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: ((event: { error: string }) => void) | null = null;

      constructor(text: string) {
        this.text = text;
      }
    }

    const synth = {
      speak(utterance: FakeUtterance) {
        log.push({ type: 'speak', text: utterance.text });
        if (control.hold) return;
        const onOtherPage = window.location.pathname !== control.startPath;
        if (control.holdOnOtherPage && onOtherPage) return;
        if (control.failOnOtherPage && onOtherPage) {
          setTimeout(() => utterance.onerror?.({ error: 'not-allowed' }), 5);
          return;
        }
        if (control.failCode) {
          const code = control.failCode;
          setTimeout(() => utterance.onerror?.({ error: code }), 5);
          return;
        }
        setTimeout(() => {
          utterance.onstart?.();
          setTimeout(() => utterance.onend?.(), control.utterMs);
        }, 5);
      },
      cancel() {
        log.push({ type: 'cancel' });
      },
      resume() {
        log.push({ type: 'resume' });
      },
      getVoices() {
        return [];
      },
      addEventListener() {},
      removeEventListener() {},
    };

    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
    (window as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance =
      FakeUtterance;
  }, options);
}

/** Removes speech support entirely (both browser and MOSS engines unavailable). */
export async function removeSpeechSupport(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'speechSynthesis', { value: undefined, configurable: true });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: undefined,
      configurable: true,
    });
    Object.defineProperty(window, 'Audio', { value: undefined, configurable: true });
  });
}

export async function readSpeechLog(page: Page): Promise<SpeechLogEntry[]> {
  return page.evaluate(
    () => (window as unknown as { __speechLog?: SpeechLogEntry[] }).__speechLog ?? []
  );
}

export async function setSpeechControl(page: Page, patch: Partial<SpeechControl>): Promise<void> {
  await page.evaluate((values: Partial<SpeechControl>) => {
    const control = (window as unknown as { __speechControl?: SpeechControl }).__speechControl;
    if (control) Object.assign(control, values);
  }, patch);
}

/** Collects console errors and uncaught page errors for the lifetime of the page. */
export function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => {
    errors.push(`pageerror: ${error.message}`);
  });
  return errors;
}
