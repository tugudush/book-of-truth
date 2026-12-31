import { SpeechEngine, type SpeechEngineOptions } from './engine.ts';

export function isSpeechSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function'
  );
}

/**
 * Builds the engine against the browser's speech synthesis. The engine hands
 * the adapter a plain utterance description; the adapter creates the real
 * `SpeechSynthesisUtterance`, forwards its events by code, and lets the
 * engine stay free of DOM speech types.
 */
export function createBrowserSpeechEngine(
  options: Omit<SpeechEngineOptions, 'synth'>
): SpeechEngine {
  return new SpeechEngine({
    ...options,
    synth: {
      speak(utterance) {
        const real = new window.SpeechSynthesisUtterance(utterance.text);
        real.lang = utterance.lang;
        real.rate = utterance.rate;
        real.pitch = utterance.pitch;
        real.volume = utterance.volume;
        // `utterance.voice` is a plain descriptor; the DOM property only accepts
        // the browser's own SpeechSynthesisVoice objects.
        real.voice = utterance.voice
          ? (window.speechSynthesis
              .getVoices()
              .find((voice) => voice.voiceURI === utterance.voice?.voiceURI) ?? null)
          : null;
        real.onstart = () => utterance.onstart?.();
        real.onend = () => utterance.onend?.();
        real.onerror = (event) => utterance.onerror?.(event.error);
        window.speechSynthesis.speak(real);
      },
      cancel() {
        window.speechSynthesis.cancel();
      },
      resume() {
        window.speechSynthesis.resume();
      },
      getVoices() {
        return window.speechSynthesis.getVoices();
      },
    },
  });
}
