// @ts-nocheck -- ported from a node:test JS suite; types are checked in app code
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { audioCacheKey, createMossAudioCache } from '../src/lib/tts/moss/cache.ts';

function createFakeIndexedDb() {
  const databases = new Map();

  function makeStore() {
    return { records: new Map() };
  }

  function createRequest() {
    return {
      result: undefined,
      error: null,
      onsuccess: null,
      onerror: null,
      onupgradeneeded: null,
      onblocked: null,
    };
  }

  function schedule(fn) {
    setTimeout(fn, 0);
  }

  function makeDatabase(name) {
    const stores = databases.get(name);
    return {
      objectStoreNames: { contains: (storeName) => stores.has(storeName) },
      createObjectStore: (storeName) => {
        const store = makeStore();
        stores.set(storeName, store);
        return {
          createIndex: () => {},
        };
      },
      close: () => {},
      transaction: (storeName) => {
        const store = stores.get(storeName);
        const tx = {
          oncomplete: null,
          onerror: null,
          onabort: null,
          objectStore: () => ({
            get: (key) => {
              const req = createRequest();
              schedule(() => {
                req.result = store.records.get(key);
                req.onsuccess?.();
              });
              return req;
            },
            put: (record) => {
              const req = createRequest();
              schedule(() => {
                store.records.set(record.key, record);
                req.onsuccess?.();
                tx.oncomplete?.();
              });
              return req;
            },
            delete: (key) => {
              const req = createRequest();
              schedule(() => {
                store.records.delete(key);
                req.onsuccess?.();
                tx.oncomplete?.();
              });
              return req;
            },
            index: () => ({
              openCursor: () => {
                const req = createRequest();
                const entries = [...store.records.values()].sort((a, b) => a.lastUsed - b.lastUsed);
                let position = 0;
                const step = () => {
                  const record = entries[position++];
                  if (!record) {
                    req.result = null;
                    req.onsuccess?.();
                    schedule(() => tx.oncomplete?.());
                    return;
                  }
                  req.result = {
                    value: record,
                    continue: () => schedule(step),
                  };
                  req.onsuccess?.();
                };
                schedule(step);
                return req;
              },
            }),
          }),
        };
        return tx;
      },
    };
  }

  return {
    open(name) {
      const req = createRequest();
      schedule(() => {
        if (!databases.has(name)) {
          databases.set(name, new Map());
          req.result = makeDatabase(name);
          req.onupgradeneeded?.();
        } else {
          req.result = makeDatabase(name);
        }
        req.onsuccess?.();
      });
      return req;
    },
    deleteDatabase(name) {
      const req = createRequest();
      schedule(() => {
        databases.delete(name);
        req.onsuccess?.();
      });
      return req;
    },
  };
}

test('audioCacheKey is stable and sensitive to model, voice, language and text', async () => {
  const base = { model: 'm', voiceId: 'v', language: 'English', text: 'Hello.' };
  const key = await audioCacheKey(base);
  assert.equal(key, await audioCacheKey({ ...base }));
  assert.notEqual(key, await audioCacheKey({ ...base, text: 'Hello!' }));
  assert.notEqual(key, await audioCacheKey({ ...base, voiceId: 'v2' }));
  assert.notEqual(key, await audioCacheKey({ ...base, model: 'm2' }));
  assert.notEqual(key, await audioCacheKey({ ...base, language: 'French' }));
});

test('memory cache stores, retrieves, evicts by LRU and clears', async () => {
  const cache = createMossAudioCache({ indexedDB: null, memoryEntries: 2, maxEntries: 2 });
  const a = new Blob(['a'], { type: 'audio/mpeg' });
  const b = new Blob(['b'], { type: 'audio/mpeg' });
  const c = new Blob(['c'], { type: 'audio/mpeg' });
  await cache.put('a', a);
  await cache.put('b', b);
  await cache.put('c', c);
  assert.equal(await cache.get('a'), null);
  assert.equal(await cache.get('b'), b);
  assert.equal(await cache.get('c'), c);
  assert.equal(await cache.clear(), true);
  assert.equal(await cache.get('b'), null);
});

test('indexedDB cache persists across instances and clears', async () => {
  const indexedDB = createFakeIndexedDb();
  const first = createMossAudioCache({ indexedDB, dbName: 'test-tts', storeName: 'audio' });
  const blob = new Blob(['audio'], { type: 'audio/mpeg' });
  await first.put('key-1', blob);
  assert.equal(await first.get('key-1'), blob);

  const second = createMossAudioCache({ indexedDB, dbName: 'test-tts', storeName: 'audio' });
  const loaded = await second.get('key-1');
  assert.ok(loaded);
  assert.equal(loaded.size, blob.size);

  assert.equal(await second.clear(), true);
  const third = createMossAudioCache({ indexedDB, dbName: 'test-tts', storeName: 'audio' });
  assert.equal(await third.get('key-1'), null);
});

test('a broken IndexedDB degrades to memory-only caching', async () => {
  const broken = {
    open() {
      throw new Error('blocked');
    },
    deleteDatabase() {
      throw new Error('blocked');
    },
  };
  const cache = createMossAudioCache({ indexedDB: broken });
  const blob = new Blob(['audio'], { type: 'audio/mpeg' });
  await cache.put('k', blob);
  assert.equal(await cache.get('k'), blob);
  assert.equal(await cache.clear(), false);
  assert.equal(await cache.get('k'), null);
});

test('clear reports a blocked IndexedDB deletion as failure', async () => {
  const blocked = {
    open() {
      throw new Error('unused');
    },
    deleteDatabase() {
      const request = {};
      setTimeout(() => request.onblocked?.(), 0);
      return request;
    },
  };
  const cache = createMossAudioCache({ indexedDB: blocked });
  assert.equal(await cache.clear(), false);
});
