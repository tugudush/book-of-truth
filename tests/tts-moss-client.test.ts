// @ts-nocheck -- ported from a node:test JS suite; types are checked in app code
import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  MossAbortError,
  MossTtsClient,
  MossTtsError,
  parseVoiceList,
} from '../src/lib/tts/moss/client.ts';

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function audioResponse() {
  return new Response(new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mpeg' }), {
    status: 200,
    headers: { 'content-type': 'audio/mpeg' },
  });
}

function makeClient(handler, options = {}) {
  const calls = [];
  const client = new MossTtsClient({
    baseUrl: '/api/moss',
    timeoutMs: 200,
    retryDelayMs: 1,
    sleep: async () => {},
    fetch: async (url, init) => {
      calls.push({ url, init });
      return handler(url, init);
    },
    ...options,
  });
  return { client, calls };
}

const request = {
  text: 'Hello world.',
  voiceId: 'voice-1',
  model: 'moss-tts-2.0-pro-preview',
};

test('synthesize posts the expected body and returns the audio blob', async () => {
  const { client, calls } = makeClient(() => audioResponse());
  client.setApiKey('sk-test');
  const blob = await client.synthesize(request);
  assert.equal(blob.size, 3);
  assert.equal(calls[0].url, '/api/moss/speech');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.get('Authorization'), 'Bearer sk-test');
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    model: 'moss-tts-2.0-pro-preview',
    input: 'Hello world.',
    voice_id: 'voice-1',
    language: 'English',
    response_format: 'mp3',
    delivery_method: 'audio',
  });
});

test('synthesize omits the Authorization header in shared-key mode', async () => {
  const { client, calls } = makeClient(() => audioResponse());
  await client.synthesize(request);
  assert.equal(calls[0].init.headers.get('Authorization'), null);
});

test('synthesize maps HTTP errors to speech error codes', async () => {
  const cases = [
    [() => jsonResponse({ error: { type: 'authentication_error' } }, 401), 'moss-unauthorized'],
    [() => jsonResponse({ error: { type: 'permission_error' } }, 403), 'moss-unauthorized'],
    [() => jsonResponse({ error: { type: 'billing_error' } }, 402), 'moss-credits'],
    [() => jsonResponse({ error: { code: 'insufficient_credits' } }, 400), 'moss-credits'],
    [() => jsonResponse({ error: { code: 'voice_not_found' } }, 404), 'moss-voice-not-found'],
    [() => jsonResponse({ error: { code: 'not_found_error' } }, 404), 'moss-unavailable'],
    [() => jsonResponse({ error: { type: 'rate_limit_error' } }, 429), 'moss-rate-limited'],
    [
      () => jsonResponse({ error: { code: 'concurrency_limit_exceeded' } }, 400),
      'moss-rate-limited',
    ],
    [() => jsonResponse({ error: {} }, 400), 'moss-invalid-response'],
    [
      () =>
        new Response('<html>SPA</html>', { status: 200, headers: { 'content-type': 'text/html' } }),
      'moss-unavailable',
    ],
    [
      () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }),
      'moss-invalid-response',
    ],
    [
      () => new Response(new Blob([], { type: 'audio/mpeg' }), { status: 200 }),
      'moss-invalid-response',
    ],
  ];
  for (const [makeResponse, code] of cases) {
    const { client } = makeClient(makeResponse);
    await assert.rejects(
      () => client.synthesize(request),
      (error) => error instanceof MossTtsError && error.code === code,
      code
    );
  }
});

test('synthesize retries once for 5xx and network failures, not for 4xx', async () => {
  let attempts = 0;
  const { client } = makeClient(() => {
    attempts += 1;
    return attempts === 1 ? jsonResponse({}, 500) : audioResponse();
  });
  await client.synthesize(request);
  assert.equal(attempts, 2);

  let fourAttempts = 0;
  const four = makeClient(() => {
    fourAttempts += 1;
    return jsonResponse({}, 400);
  }).client;
  await assert.rejects(() => four.synthesize(request));
  assert.equal(fourAttempts, 1);
});

test('synthesize aborts cleanly when the signal is aborted', async () => {
  const controller = new AbortController();
  const { client } = makeClient(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError'))
        );
      })
  );
  const promise = client.synthesize({ ...request, signal: controller.signal });
  controller.abort();
  await assert.rejects(
    () => promise,
    (error) => error instanceof MossAbortError
  );
});

test('listVoices forwards filters and parses the list', async () => {
  const { client, calls } = makeClient(() =>
    jsonResponse({
      data: [
        {
          id: 'v1',
          name: 'Voice One',
          language: 'English',
          accent: 'American',
          tags: ['calm'],
          voice_tags: [{ taxonomy_key: 'scene', tag_key: 'narration', label_en: 'Narration' }],
        },
        { voice_id: 'v1', name: 'Duplicate' },
        { voice_id: 'v2', name: 'Voice Two', language: 'English' },
      ],
      has_more: true,
      next_cursor: 'cursor-2',
    })
  );
  client.setApiKey('sk-test');
  const list = await client.listVoices({
    language: 'en-US',
    sceneTags: ['narration_knowledge'],
    limit: 150,
    after: 'cursor-1',
    keyword: 'warm',
  });
  const url = calls[0].url;
  assert.match(url, /^\/api\/moss\/voices\?/);
  assert.match(url, /language=en-US/);
  assert.match(url, /scene_tags=narration_knowledge/);
  assert.match(url, /limit=100/);
  assert.match(url, /after=cursor-1/);
  assert.match(url, /keyword=warm/);
  assert.equal(list.voices.length, 2);
  assert.equal(list.voices[0].voiceTags[0].label, 'Narration');
  assert.equal(list.hasMore, true);
  assert.equal(list.nextCursor, 'cursor-2');
});

test('parseVoiceList rejects malformed payloads', () => {
  assert.throws(
    () => parseVoiceList({}),
    (error) => error.code === 'moss-invalid-response'
  );
});

test('fetchConfig reports whether the deployment provides a shared key', async () => {
  const { client, calls } = makeClient(() => jsonResponse({ serverKey: true }));
  assert.deepEqual(await client.fetchConfig(), { serverKey: true });
  assert.equal(calls[0].url, '/api/moss/config');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.headers.get('Authorization'), null);
});
