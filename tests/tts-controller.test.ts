// @ts-nocheck -- ported from a node:test JS suite; types are checked in app code
import { afterEach, test } from 'vitest';
import assert from 'node:assert/strict';
import { SpeechController } from '../src/lib/tts/controller.ts';
import {
  TTS_ENGINE_KEY,
  TTS_MOSS_KEY,
  TTS_MOSS_VOICE_KEY,
  TTS_RATE_KEY,
} from '../src/lib/tts/settings.ts';

const TTS_CONTINUE_KEY = 'bot-tts-continue';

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

class FakeEngine {
  static instances = [];

  constructor(options) {
    this.options = options;
    this.loaded = null;
    this.played = [];
    this.disposed = false;
    this.rate = options.rate;
    this.voice = options.voice ?? null;
    this.voiceChanges = [];
    FakeEngine.instances.push(this);
  }
  load(segments) {
    this.loaded = segments;
  }
  play(index) {
    this.played.push(index);
    this.options.onStatusChange?.('playing');
    this.options.onSegmentChange?.(this.loaded[index]);
  }
  pause() {
    this.options.onStatusChange?.('paused');
  }
  resume() {
    this.options.onStatusChange?.('playing');
  }
  stop() {
    this.options.onStatusChange?.('idle');
    this.options.onSegmentChange?.(null);
  }
  nextBlock() {
    this.nextCalls = (this.nextCalls ?? 0) + 1;
  }
  previousBlock() {
    this.prevCalls = (this.prevCalls ?? 0) + 1;
  }
  setRate(rate) {
    this.rate = rate;
  }
  setVoice(voice) {
    this.voice = voice;
    this.voiceChanges.push(voice);
  }
  dispose() {
    this.disposed = true;
  }
  end() {
    this.options.onSegmentChange?.(null);
    this.options.onStatusChange?.('idle');
    this.options.onQueueEnd?.();
  }
  error(code) {
    this.options.onError?.({ code, message: code });
  }
  start() {
    this.options.onStarted?.();
  }
}

afterEach(() => {
  FakeEngine.instances = [];
});

const blocks = [
  { index: 0, text: 'First block.', ranges: [] },
  { index: 1, text: 'Second block.', ranges: [] },
];

function makeController(overrides = {}) {
  const local = overrides.local ?? createMemoryStorage();
  const session = overrides.session ?? createMemoryStorage();
  const states = [];
  const navigations = [];
  const blockChanges = [];
  const controller = new SpeechController({
    slug: 'page-a',
    next: { href: '/pages/page-b', slug: 'page-b' },
    extract: () => blocks,
    storage: { local, session },
    browserSupported: () => true,
    createBrowserEngine: (options) => new FakeEngine(options),
    createMossEngine: (options) => new FakeEngine(options),
    readBrowserVoices: () => [],
    subscribeVoicesChanged: () => () => {},
    onState: (state) => states.push({ ...state }),
    onBlockChange: (block) => blockChanges.push(block),
    onNavigate: (href) => navigations.push(href),
    autoStartTimeoutMs: 20,
    ...overrides.options,
  });
  return { controller, local, session, states, navigations, blockChanges };
}

test('play builds segments and starts the first block', async () => {
  const { controller, states } = makeController();
  await controller.play();
  const engine = FakeEngine.instances.at(-1);
  assert.equal(engine.loaded.length, 2);
  assert.equal(engine.played[0], 0);
  assert.equal(controller.getState().status, 'playing');
  assert.equal(controller.getState().activeBlockIndex, 0);
  assert.equal(states.at(-1).blockCount, 2);
  controller.dispose();
});

test('pause, resume, stop and block navigation delegate to the engine', async () => {
  const { controller } = makeController();
  await controller.play();
  const engine = FakeEngine.instances.at(-1);
  controller.toggle();
  assert.equal(controller.getState().status, 'paused');
  controller.toggle();
  assert.equal(controller.getState().status, 'playing');
  controller.nextBlock();
  controller.previousBlock();
  assert.equal(engine.nextCalls, 1);
  assert.equal(engine.prevCalls, 1);
  controller.stop();
  assert.equal(controller.getState().status, 'idle');
  assert.equal(controller.getState().activeBlockIndex, null);
  controller.dispose();
});

function pageFor(slug, next = null, extract = () => blocks) {
  return { slug, next, extract };
}

test('queue end with auto-next navigates and continues on the same engine via setPage', async () => {
  const { controller, session, navigations } = makeController();
  controller.setAutoNext(true);
  await controller.play();
  const engine = FakeEngine.instances.at(-1);
  engine.end();
  assert.deepEqual(navigations, ['/pages/page-b']);
  // No sessionStorage marker is written on the in-document path.
  assert.equal(session.getItem(TTS_CONTINUE_KEY), null);
  assert.equal(engine.disposed, false);

  controller.setPage(pageFor('page-b', { href: '/pages/page-c', slug: 'page-c' }));
  assert.equal(FakeEngine.instances.length, 1, 'the engine instance is reused');
  assert.equal(engine.disposed, false);
  assert.equal(engine.played.length, 2);
  assert.equal(engine.played[1], 0);
  assert.equal(controller.getState().status, 'playing');
  controller.dispose();
});

test('queue end without auto-next does not navigate', async () => {
  const { controller, navigations } = makeController();
  await controller.play();
  FakeEngine.instances.at(-1).end();
  assert.deepEqual(navigations, []);
  controller.dispose();
});

test('continuation autoplay falls back to Continue reading when speech is blocked', async () => {
  const { controller } = makeController();
  controller.setAutoNext(true);
  await controller.play();
  const engine = FakeEngine.instances.at(-1);
  engine.end();
  controller.setPage(pageFor('page-b'));
  assert.equal(controller.getState().status, 'playing');
  assert.equal(engine.played.length, 2);
  engine.error('not-allowed');
  assert.equal(controller.getState().continueBlocked, true);
  assert.equal(controller.getState().error, null);
  controller.continueReading();
  assert.equal(controller.getState().continueBlocked, false);
  assert.equal(engine.played.length, 3);
  controller.dispose();
});

test('MOSS play packs consecutive blocks and a paragraph start begins its own segment', async () => {
  const local = createMemoryStorage({
    [TTS_ENGINE_KEY]: 'moss',
    [TTS_MOSS_KEY]: 'test-key',
    [TTS_MOSS_VOICE_KEY]: 'voice-1',
  });
  const { controller } = makeController({
    local,
    options: {
      autoStartTimeoutMs: undefined,
      client: {
        setApiKey() {},
        async fetchConfig() {
          return { serverKey: false };
        },
        async listVoices() {
          return { voices: [], hasMore: false, nextCursor: null };
        },
        async synthesize() {
          throw new Error('unused');
        },
      },
    },
  });
  await controller.play();
  const engine = FakeEngine.instances.at(-1);
  assert.equal(engine.loaded.length, 1);
  assert.equal(engine.loaded[0].blockIndex, 0);
  assert.equal(engine.loaded[0].blockEndIndex, 1);
  assert.equal(engine.loaded[0].text, 'First block. Second block.');
  assert.equal(controller.getState().activeBlockIndex, 0);

  await controller.play(1);
  assert.deepEqual(
    engine.loaded.map((segment) => [segment.blockIndex, segment.blockEndIndex]),
    [
      [0, 0],
      [1, 1],
    ]
  );
  assert.equal(engine.played.at(-1), 1);
  assert.equal(controller.getState().activeBlockIndex, 1);
  controller.dispose();
});

test('MOSS continuation waits for network synthesis before flagging a blocked autoplay', async () => {
  const local = createMemoryStorage({
    [TTS_ENGINE_KEY]: 'moss',
    [TTS_MOSS_KEY]: 'test-key',
    [TTS_MOSS_VOICE_KEY]: 'voice-1',
  });
  const { controller } = makeController({
    local,
    options: {
      autoStartTimeoutMs: undefined,
      client: {
        setApiKey() {},
        async fetchConfig() {
          return { serverKey: false };
        },
        async listVoices() {
          return { voices: [], hasMore: false, nextCursor: null };
        },
        async synthesize() {
          throw new Error('unused');
        },
      },
    },
  });
  controller.setAutoNext(true);
  await controller.play();
  const engine = FakeEngine.instances.at(-1);
  engine.end();
  controller.setPage(pageFor('page-b'));
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(controller.getState().continueBlocked, false);
  assert.equal(controller.getState().status, 'playing');
  engine.error('not-allowed');
  assert.equal(controller.getState().continueBlocked, true);
  controller.dispose();
});

test('continuation watchdog stops playback when audio never starts', async () => {
  const { controller } = makeController();
  controller.setAutoNext(true);
  await controller.play();
  FakeEngine.instances.at(-1).end();
  controller.setPage(pageFor('page-b'));
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(controller.getState().continueBlocked, true);
  assert.equal(controller.getState().status, 'idle');
  controller.dispose();
});

test('a continuation that starts is not flagged as blocked', async () => {
  const { controller } = makeController();
  controller.setAutoNext(true);
  await controller.play();
  FakeEngine.instances.at(-1).end();
  controller.setPage(pageFor('page-b'));
  FakeEngine.instances.at(-1).start();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(controller.getState().continueBlocked, false);
  assert.equal(controller.getState().status, 'playing');
  controller.dispose();
});

test('setPage without a pending continuation stops the previous page and extracts the new blocks', async () => {
  const { controller } = makeController();
  await controller.play();
  const engine = FakeEngine.instances.at(-1);
  assert.equal(controller.getState().status, 'playing');

  const nextBlocks = [{ index: 0, text: 'Next page block.', ranges: [] }];
  controller.setPage(pageFor('page-b', null, () => nextBlocks));
  assert.equal(engine.disposed, false);
  assert.equal(controller.getState().status, 'idle');
  assert.equal(controller.getState().blockCount, 1);
  assert.equal(controller.getState().activeBlockIndex, null);
  assert.equal(controller.getState().nextHref, null);
  controller.dispose();
});

test('stop, manual play, and engine switch clear a pending continuation', async () => {
  const { controller } = makeController();
  controller.setAutoNext(true);
  await controller.play();
  const engine = FakeEngine.instances.at(-1);

  // stop() clears the pending continuation armed by the queue end
  engine.end();
  controller.stop();
  controller.setPage(pageFor('page-b'));
  assert.equal(controller.getState().status, 'idle');
  assert.equal(engine.played.length, 1);

  // a manual play() clears the pending continuation armed by the queue end
  controller.setPage(pageFor('page-a', { href: '/pages/page-b', slug: 'page-b' }));
  await controller.play();
  engine.end();
  await controller.play(0);
  controller.setPage(pageFor('page-b'));
  assert.equal(controller.getState().status, 'idle');

  // switching engine clears the pending continuation and disposes the engine
  controller.setPage(pageFor('page-a', { href: '/pages/page-b', slug: 'page-b' }));
  await controller.play();
  engine.end();
  controller.setEngine('moss');
  controller.setPage(pageFor('page-b'));
  assert.equal(controller.getState().status, 'idle');
  assert.equal(engine.disposed, true);
  controller.dispose();
});

test('setRate persists and updates the active engine', async () => {
  const { controller, local } = makeController();
  await controller.play();
  const engine = FakeEngine.instances.at(-1);
  controller.setRate(1.5);
  assert.equal(local.getItem(TTS_RATE_KEY), '1.5');
  assert.equal(engine.rate, 1.5);
  assert.equal(controller.getState().rate, 1.5);
  controller.dispose();
});

test('switching engine while playing stops the old engine and restarts on the new one', async () => {
  const { controller } = makeController();
  await controller.play();
  const browserEngine = FakeEngine.instances.at(-1);
  controller.setEngine('moss');
  // MOSS needs a key; without one the error surfaces instead of playing.
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(browserEngine.disposed, true);
  assert.equal(controller.getState().error?.code, 'moss-key-missing');
  controller.dispose();
});

test('MOSS key is stored in session by default, remembered on request, and forgotten', () => {
  const { controller, local, session } = makeController();
  controller.setMossKey('sk-test', false);
  assert.equal(session.getItem(TTS_MOSS_KEY), 'sk-test');
  assert.equal(local.getItem(TTS_MOSS_KEY), null);
  assert.equal(controller.getState().mossKeyPresent, true);

  controller.setMossKey('sk-test', true);
  assert.equal(local.getItem(TTS_MOSS_KEY), 'sk-test');
  assert.equal(session.getItem(TTS_MOSS_KEY), null);
  assert.equal(controller.getState().mossRemember, true);

  controller.forgetMossKey();
  assert.equal(local.getItem(TTS_MOSS_KEY), null);
  assert.equal(session.getItem(TTS_MOSS_KEY), null);
  assert.equal(controller.getState().mossKeyPresent, false);
  controller.dispose();
});

test('dispose stops the engine and ignores later play calls', async () => {
  const { controller } = makeController();
  await controller.play();
  const engine = FakeEngine.instances.at(-1);
  controller.dispose();
  assert.equal(engine.disposed, true);
  const count = FakeEngine.instances.length;
  await controller.play();
  assert.equal(FakeEngine.instances.length, count);
});

test('stopping or replacing a pending MOSS play prevents the engine from starting', async () => {
  const local = createMemoryStorage({
    [TTS_ENGINE_KEY]: 'moss',
    [TTS_MOSS_KEY]: 'test-key',
    [TTS_MOSS_VOICE_KEY]: 'voice-1',
  });
  const client = {
    setApiKey() {},
    async fetchConfig() {
      return { serverKey: false };
    },
    async listVoices() {
      return { voices: [], hasMore: false, nextCursor: null };
    },
    async synthesize() {
      throw new Error('unused');
    },
  };
  const { controller } = makeController({ local, options: { client } });

  const stopped = controller.play();
  controller.stop();
  await stopped;
  assert.equal(FakeEngine.instances.length, 0);

  const replaced = controller.play();
  controller.setPage(pageFor('page-b'));
  await replaced;
  assert.equal(FakeEngine.instances.length, 0);
  controller.dispose();
});

test('clearPage stops manual navigation but keeps auto-next continuation', async () => {
  const manual = makeController();
  await manual.controller.play();
  manual.controller.clearPage('page-a');
  assert.equal(manual.controller.getState().status, 'idle');
  manual.controller.dispose();

  FakeEngine.instances = [];
  const auto = makeController();
  auto.controller.setAutoNext(true);
  await auto.controller.play();
  const engine = FakeEngine.instances.at(-1);
  engine.end();
  assert.deepEqual(auto.navigations, ['/pages/page-b']);

  auto.controller.clearPage('page-a');
  assert.equal(engine.disposed, false);
  auto.controller.setPage(pageFor('page-b'));
  assert.equal(engine.played.length, 2);
  assert.equal(auto.controller.getState().status, 'playing');
  auto.controller.dispose();
});

test('MOSS paragraph navigation rebuilds playback from the chosen paragraph', async () => {
  const local = createMemoryStorage({
    [TTS_ENGINE_KEY]: 'moss',
    [TTS_MOSS_KEY]: 'test-key',
    [TTS_MOSS_VOICE_KEY]: 'voice-1',
  });
  const threeBlocks = [
    { index: 0, text: 'First block.', ranges: [] },
    { index: 1, text: 'Second block.', ranges: [] },
    { index: 2, text: 'Third block.', ranges: [] },
  ];
  const { controller } = makeController({
    local,
    options: {
      extract: () => threeBlocks,
      client: {
        setApiKey() {},
        async fetchConfig() {
          return { serverKey: false };
        },
        async listVoices() {
          return { voices: [], hasMore: false, nextCursor: null };
        },
        async synthesize() {
          throw new Error('unused');
        },
      },
    },
  });

  await controller.play();
  const engine = FakeEngine.instances.at(-1);
  assert.deepEqual(
    engine.loaded.map((segment) => [segment.blockIndex, segment.blockEndIndex]),
    [[0, 2]]
  );
  assert.equal(controller.getState().activeBlockIndex, 0);
  assert.equal(controller.getState().activeBlockEndIndex, 2);

  controller.nextBlock();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(engine.played.at(-1), 1);
  assert.equal(controller.getState().activeBlockIndex, 1);
  assert.equal(controller.getState().activeBlockEndIndex, 2);

  controller.nextBlock();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(engine.played.at(-1), 1);
  assert.equal(controller.getState().activeBlockIndex, 2);
  assert.equal(controller.getState().activeBlockEndIndex, 2);

  controller.previousBlock();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(engine.played.at(-1), 1);
  assert.equal(controller.getState().activeBlockIndex, 1);
  assert.equal(controller.getState().activeBlockEndIndex, 2);
  controller.dispose();
});

test('MOSS voice filter changes supersede in-flight requests and discard stale responses', async () => {
  const local = createMemoryStorage({
    [TTS_ENGINE_KEY]: 'moss',
    [TTS_MOSS_KEY]: 'test-key',
  });
  const requests = [];
  const client = {
    setApiKey() {},
    async fetchConfig() {
      return { serverKey: false };
    },
    async synthesize() {
      throw new Error('unused');
    },
    listVoices(query, signal) {
      return new Promise((resolve) => {
        requests.push({ query, signal, resolve });
      });
    },
  };
  const { controller } = makeController({ local, options: { client } });

  controller.setMossVoiceFilter({ ...controller.getState().mossFilter, keyword: 'first' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(requests.length, 1);

  controller.setMossVoiceFilter({ ...controller.getState().mossFilter, keyword: 'second' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(requests.length, 2);
  assert.equal(requests[0].signal.aborted, true);
  assert.equal(requests[1].query.keyword, 'second');

  requests[0].resolve({
    voices: [
      { id: 'first-voice', name: 'first-voice', language: 'English', tags: [], voiceTags: [] },
    ],
    hasMore: false,
    nextCursor: null,
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(controller.getState().mossVoices.length, 0);
  assert.equal(controller.getState().mossVoicesLoading, true);

  requests[1].resolve({
    voices: [
      { id: 'second-voice', name: 'second-voice', language: 'English', tags: [], voiceTags: [] },
    ],
    hasMore: false,
    nextCursor: null,
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(
    controller.getState().mossVoices.map((voice) => voice.id),
    ['second-voice']
  );
  assert.equal(controller.getState().mossVoicesLoading, false);
  controller.dispose();
});

test('reloadSettings applies stored preferences and cleared defaults without writing back to storage', () => {
  const local = createMemoryStorage({
    [TTS_ENGINE_KEY]: 'browser',
    [TTS_RATE_KEY]: '1.8',
    [TTS_MOSS_VOICE_KEY]: 'voice-1',
  });
  const session = createMemoryStorage({ [TTS_MOSS_KEY]: 'sk-session' });
  const { controller } = makeController({ local, session });

  assert.equal(controller.getState().rate, 1.8);
  assert.equal(controller.getState().mossKeyPresent, true);
  assert.equal(controller.getState().mossVoiceId, 'voice-1');

  // Simulate Clear app data removing speech settings.
  for (const key of [TTS_RATE_KEY, TTS_MOSS_VOICE_KEY]) local.removeItem(key);
  session.removeItem(TTS_MOSS_KEY);
  local.setItem(TTS_ENGINE_KEY, 'moss');

  controller.reloadSettings();
  const state = controller.getState();
  assert.equal(state.engine, 'moss');
  assert.equal(state.rate, 1);
  assert.equal(state.mossKeyPresent, false);
  assert.equal(state.mossVoiceId, null);
  // Defaults were not written back into localStorage.
  assert.equal(local.getItem(TTS_RATE_KEY), null);
  assert.equal(local.getItem('bot-tts-auto-next'), null);
  assert.equal(local.getItem(TTS_MOSS_VOICE_KEY), null);
  controller.dispose();
});
