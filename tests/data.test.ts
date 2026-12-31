import { afterEach, test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { clearDataCache, DataNotFoundError, loadResource } from '../src/lib/data.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  clearDataCache();
});

test('an HTML SPA fallback for a missing data file is treated as not found', async () => {
  clearDataCache();
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response('<!doctype html><html><body>SPA</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        })
    )
  );
  await assert.rejects(loadResource('missing'), (error) => error instanceof DataNotFoundError);
});

test('malformed JSON remains a data error rather than not found', async () => {
  clearDataCache();
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response('{not valid json', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
    )
  );
  const error = await loadResource('broken').catch((caught: unknown) => caught);
  assert.ok(error instanceof Error);
  assert.equal(error instanceof DataNotFoundError, false);
});
