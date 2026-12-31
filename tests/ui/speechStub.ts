export interface FakeSpeechOptions {
  failCode?: string | null;
  /** Start failing once more than this many utterances have been spoken. */
  failAfterSpeaks?: number;
  utterMs?: number;
  hold?: boolean;
}

export interface FakeSpeech {
  log: Array<{ type: 'speak' | 'cancel' | 'resume'; text?: string }>;
  state: {
    failCode: string | null;
    failAfterSpeaks: number;
    hold: boolean;
    utterMs: number;
  };
}

/** Installs a deterministic `speechSynthesis` on jsdom's window. */
export function installFakeSpeech(options: FakeSpeechOptions = {}): FakeSpeech {
  const log: FakeSpeech['log'] = [];
  const state = {
    failCode: options.failCode ?? null,
    failAfterSpeaks: options.failAfterSpeaks ?? Number.POSITIVE_INFINITY,
    hold: options.hold ?? false,
    utterMs: options.utterMs ?? 5,
  };
  let speakCount = 0;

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
      speakCount += 1;
      if (state.hold) return;
      const failCode =
        state.failCode ?? (speakCount > state.failAfterSpeaks ? 'not-allowed' : null);
      if (failCode) {
        setTimeout(() => utterance.onerror?.({ error: failCode }), 2);
        return;
      }
      setTimeout(() => {
        utterance.onstart?.();
        setTimeout(() => utterance.onend?.(), state.utterMs);
      }, 2);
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
  Object.defineProperty(window, 'SpeechSynthesisUtterance', {
    value: FakeUtterance,
    configurable: true,
  });

  return { log, state };
}

export function removeFakeSpeech(): void {
  Reflect.deleteProperty(window, 'speechSynthesis');
  Reflect.deleteProperty(window, 'SpeechSynthesisUtterance');
}
