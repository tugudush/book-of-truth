// @ts-nocheck -- ported from a node:test JS suite; types are checked in app code
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createMossSpeechAdapter } from '../src/lib/tts/moss/adapter.ts';
import { MossTtsError } from '../src/lib/tts/moss/client.ts';

function createAudioFactory() {
  const audios = [];
  const factory = () => {
    const audio = {
      src: '',
      playbackRate: 1,
      preservesPitch: true,
      onended: null,
      onerror: null,
      playCalls: 0,
      pauseCalls: 0,
      play: () => {
        audio.playCalls += 1;
        return Promise.resolve();
      },
      pause: () => {
        audio.pauseCalls += 1;
      },
    };
    audios.push(audio);
    return audio;
  };
  return { factory, audios };
}

function createFakeCache() {
  const store = new Map();
  return {
    store,
    async get(key) {
      return store.get(key) ?? null;
    },
    async put(key, blob) {
      store.set(key, blob);
    },
    async clear() {
      store.clear();
    },
  };
}

function createFakeClient() {
  const calls = [];
  return {
    calls,
    apiKey: null,
    setApiKey(key) {
      this.apiKey = key;
    },
    async synthesize(request) {
      calls.push(request);
      return new Blob([`audio:${request.text}`], { type: 'audio/mpeg' });
    },
    async listVoices() {
      return { voices: [], hasMore: false, nextCursor: null };
    },
    async fetchConfig() {
      return { serverKey: false };
    },
  };
}

function createUtterance(text, overrides = {}) {
  return {
    text,
    lang: 'en-US',
    rate: 1,
    pitch: 1,
    volume: 1,
    voice: null,
    onend: null,
    onerror: null,
    onstart: null,
    ...overrides,
  };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

test('speak fetches audio then plays it with the utterance rate', async () => {
  const client = createFakeClient();
  const cache = createFakeCache();
  const { factory, audios } = createAudioFactory();
  const urls = [];
  const adapter = createMossSpeechAdapter({
    client,
    cache,
    model: 'moss-tts-2.0-pro-preview',
    defaultVoiceId: 'voice-1',
    audioFactory: factory,
    createObjectUrl: () => `blob:${urls.length}`,
    revokeObjectUrl: (url) => urls.push(url),
  });
  const starts = [];
  const ends = [];
  const utterance = createUtterance('Hello.', {
    rate: 1.5,
    voice: { voiceURI: 'voice-2', name: 'V', lang: 'en-US', localService: false, default: false },
    onstart: () => starts.push('start'),
    onend: () => ends.push('end'),
  });
  adapter.speak(utterance);
  await tick();
  assert.equal(client.calls[0].voiceId, 'voice-2');
  assert.equal(client.calls[0].text, 'Hello.');
  assert.equal(audios.length, 1);
  assert.equal(audios[0].playbackRate, 1.5);
  assert.equal(audios[0].preservesPitch, true);
  assert.equal(audios[0].playCalls, 1);
  assert.equal(starts.length, 1);
  audios[0].onended?.();
  assert.equal(ends.length, 1);
});

test('client errors are forwarded as utterance error codes', async () => {
  const client = createFakeClient();
  client.synthesize = async () => {
    throw new MossTtsError('moss-unauthorized');
  };
  const adapter = createMossSpeechAdapter({
    client,
    cache: createFakeCache(),
    model: 'moss-tts-2.0-pro-preview',
    defaultVoiceId: 'voice-1',
    audioFactory: createAudioFactory().factory,
    createObjectUrl: () => 'blob:1',
    revokeObjectUrl: () => {},
  });
  const errors = [];
  adapter.speak(createUtterance('Hi.', { onerror: (code) => errors.push(code) }));
  await tick();
  assert.equal(errors[0], 'moss-unauthorized');
});

test('cancel aborts in-flight work, stops audio and revokes the URL', async () => {
  const client = createFakeClient();
  const { factory, audios } = createAudioFactory();
  const revoked = [];
  const adapter = createMossSpeechAdapter({
    client,
    cache: createFakeCache(),
    model: 'moss-tts-2.0-pro-preview',
    defaultVoiceId: 'voice-1',
    audioFactory: factory,
    createObjectUrl: () => 'blob:1',
    revokeObjectUrl: (url) => revoked.push(url),
  });
  adapter.speak(createUtterance('Hello.'));
  await tick();
  adapter.cancel();
  assert.equal(audios[0].pauseCalls, 1);
  assert.deepEqual(revoked, ['blob:1']);
});

test('prefetch never exceeds maxConcurrent in-flight requests', async () => {
  const pending = [];
  const client = createFakeClient();
  client.synthesize = (request) =>
    new Promise((resolve) => {
      pending.push({ request, resolve });
    });
  const cache = createFakeCache();
  const { factory } = createAudioFactory();
  const adapter = createMossSpeechAdapter({
    client,
    cache,
    model: 'moss-tts-2.0-pro-preview',
    defaultVoiceId: 'voice-1',
    audioFactory: factory,
    createObjectUrl: () => 'blob:1',
    revokeObjectUrl: () => {},
    maxConcurrent: 1,
  });
  adapter.prefetch([createUtterance('One.'), createUtterance('Two.')]);
  await tick();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].request.text, 'One.');
  pending[0].resolve(new Blob(['a'], { type: 'audio/mpeg' }));
  await tick();
  await tick();
  assert.equal(pending.length, 2);
  assert.equal(pending[1].request.text, 'Two.');
  adapter.dispose();
});

test('prefetch keeps its slots while an on-demand speak request is in flight', async () => {
  const pending = [];
  const client = createFakeClient();
  client.synthesize = (request) =>
    new Promise((resolve) => {
      pending.push({ request, resolve });
    });
  const adapter = createMossSpeechAdapter({
    client,
    cache: createFakeCache(),
    model: 'moss-tts-2.0-pro-preview',
    defaultVoiceId: 'voice-1',
    audioFactory: createAudioFactory().factory,
    createObjectUrl: () => 'blob:1',
    revokeObjectUrl: () => {},
    maxConcurrent: 2,
  });
  adapter.speak(createUtterance('Current.'));
  adapter.prefetch([createUtterance('One.'), createUtterance('Two.'), createUtterance('Three.')]);
  for (let i = 0; i < 4; i += 1) await tick();
  assert.deepEqual(pending.map((entry) => entry.request.text).sort(), ['Current.', 'One.', 'Two.']);
  adapter.dispose();
});

test('prefetch synthesizes every utterance in the list', async () => {
  const client = createFakeClient();
  const adapter = createMossSpeechAdapter({
    client,
    cache: createFakeCache(),
    model: 'moss-tts-2.0-pro-preview',
    defaultVoiceId: 'voice-1',
    audioFactory: createAudioFactory().factory,
    createObjectUrl: () => 'blob:1',
    revokeObjectUrl: () => {},
  });
  adapter.prefetch([
    createUtterance('One.'),
    createUtterance('Two.'),
    createUtterance('Three.'),
    createUtterance('Four.'),
  ]);
  for (let i = 0; i < 6; i += 1) await tick();
  assert.deepEqual(client.calls.map((call) => call.text).sort(), [
    'Four.',
    'One.',
    'Three.',
    'Two.',
  ]);
  adapter.dispose();
});

test('prefetch skips text already in the cache', async () => {
  const client = createFakeClient();
  const cache = createFakeCache();
  const adapter = createMossSpeechAdapter({
    client,
    cache,
    model: 'moss-tts-2.0-pro-preview',
    defaultVoiceId: 'voice-1',
    audioFactory: createAudioFactory().factory,
    createObjectUrl: () => 'blob:1',
    revokeObjectUrl: () => {},
  });
  adapter.speak(createUtterance('Cached.'));
  await tick();
  const callsBefore = client.calls.length;
  adapter.prefetch([createUtterance('Cached.'), createUtterance('Fresh.')]);
  await tick();
  await tick();
  const fresh = client.calls.slice(callsBefore).map((call) => call.text);
  assert.deepEqual(fresh, ['Fresh.']);
  adapter.dispose();
});

test('a blocked play reports not-allowed', async () => {
  const client = createFakeClient();
  const audio = {
    src: '',
    playbackRate: 1,
    preservesPitch: true,
    onended: null,
    onerror: null,
    play: () => Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' })),
    pause: () => {},
  };
  const adapter = createMossSpeechAdapter({
    client,
    cache: createFakeCache(),
    model: 'moss-tts-2.0-pro-preview',
    defaultVoiceId: 'voice-1',
    audioFactory: () => audio,
    createObjectUrl: () => 'blob:1',
    revokeObjectUrl: () => {},
  });
  const errors = [];
  adapter.speak(createUtterance('Hi.', { onerror: (code) => errors.push(code) }));
  await tick();
  assert.deepEqual(errors, ['not-allowed']);
});
