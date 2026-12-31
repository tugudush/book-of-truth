import { expect, test } from '@playwright/test';

test('GET /api/moss/config reports whether a server key is set', async ({ request }) => {
  const response = await request.get('/api/moss/config');
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ serverKey: false });
});

test('POST /api/moss/speech validates method, key, and body', async ({ request }) => {
  const withoutKey = await request.post('/api/moss/speech', {
    data: { model: 'moss-tts-2.0-pro-preview', input: 'hello', voice_id: 'voice-1' },
  });
  expect(withoutKey.status()).toBe(401);
  expect((await withoutKey.json()).error.code).toBe('moss_key_missing');

  const invalidBody = await request.post('/api/moss/speech', {
    headers: { Authorization: 'Bearer test-key' },
    data: { model: 'not-a-model' },
  });
  expect(invalidBody.status()).toBe(400);
  expect((await invalidBody.json()).error.code).toBe('invalid_request');

  const wrongMethod = await request.get('/api/moss/speech');
  expect(wrongMethod.status()).toBe(405);
});

test('GET /api/moss/voices requires a key', async ({ request }) => {
  const response = await request.get('/api/moss/voices');
  expect(response.status()).toBe(401);
  expect((await response.json()).error.code).toBe('moss_key_missing');
});
