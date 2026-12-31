// @ts-nocheck -- ported from a node:test JS suite; types are checked in app code
import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  TTS_CONTINUE_KEY,
  TTS_ENGINE_KEY,
  TTS_MOSS_KEY,
  TTS_RATE_KEY,
  TTS_VOICE_KEY,
  armContinuation,
  clampRate,
  consumeContinuation,
  forgetMossKey,
  hasRememberedMossKey,
  loadMossKey,
  loadMossModel,
  loadMossVoice,
  loadSpeechSettings,
  saveAutoNext,
  saveEngine,
  saveMossKey,
  saveMossModel,
  saveMossVoice,
  saveRate,
  saveVoice,
} from '../src/lib/tts/settings.ts';

function createMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => {
      store.set(key, String(value));
    },
    removeItem: (key) => {
      store.delete(key);
    },
    snapshot: () => Object.fromEntries(store.entries()),
  };
}

test('loadSpeechSettings returns defaults for empty or invalid storage', () => {
  assert.deepEqual(loadSpeechSettings(null), {
    engine: 'browser',
    voiceUri: null,
    rate: 1,
    autoNext: false,
  });
  const local = createMemoryStorage({
    [TTS_ENGINE_KEY]: 'bogus',
    [TTS_VOICE_KEY]: '  ',
    [TTS_RATE_KEY]: '9',
  });
  const settings = loadSpeechSettings(local);
  assert.equal(settings.engine, 'browser');
  assert.equal(settings.voiceUri, null);
  assert.equal(settings.rate, 2);
});

test('save helpers round-trip and clamp', () => {
  const local = createMemoryStorage();
  saveEngine(local, 'moss');
  saveVoice(local, 'voice-1');
  saveRate(local, 1.24);
  saveAutoNext(local, true);
  saveMossModel(local, 'flash');
  saveMossVoice(local, 'moss-voice-1');
  const settings = loadSpeechSettings(local);
  assert.equal(settings.engine, 'moss');
  assert.equal(settings.voiceUri, 'voice-1');
  assert.equal(settings.rate, 1.2);
  assert.equal(settings.autoNext, true);
  assert.equal(loadMossModel(local), 'flash');
  assert.equal(loadMossVoice(local), 'moss-voice-1');
  assert.equal(clampRate(0.1), 0.5);
  assert.equal(clampRate('nope'), 1);
});

test('MOSS key defaults to sessionStorage and is remembered only when asked', () => {
  const local = createMemoryStorage();
  const session = createMemoryStorage();

  saveMossKey(local, session, 'sk-temp', false);
  assert.equal(loadMossKey(local, session), 'sk-temp');
  assert.equal(hasRememberedMossKey(local), false);
  assert.equal(local.getItem(TTS_MOSS_KEY), null);

  saveMossKey(local, session, 'sk-remembered', true);
  assert.equal(loadMossKey(local, session), 'sk-remembered');
  assert.equal(hasRememberedMossKey(local), true);
  assert.equal(session.getItem(TTS_MOSS_KEY), null);

  forgetMossKey(local, session);
  assert.equal(loadMossKey(local, session), null);
  assert.equal(hasRememberedMossKey(local), false);
});

test('continuation marker is one-shot, slug-scoped, and time-boxed', () => {
  const session = createMemoryStorage();
  armContinuation(session, 'next-page', 1000);
  assert.equal(consumeContinuation(session, 'other-page', 1000), false);
  assert.equal(session.getItem(TTS_CONTINUE_KEY), null);

  armContinuation(session, 'next-page', 1000);
  assert.equal(consumeContinuation(session, 'next-page', 2000), true);
  assert.equal(consumeContinuation(session, 'next-page', 2000), false);

  armContinuation(session, 'next-page', 1000);
  assert.equal(consumeContinuation(session, 'next-page', 1000 + 60_001), false);
});
