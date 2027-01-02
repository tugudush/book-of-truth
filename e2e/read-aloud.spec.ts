import { expect, test } from '@playwright/test';
import { installSpeechStub, readSpeechLog, removeSpeechSupport } from './fixtures.ts';

const MESSAGE = '/pages/first-message-from-our-saviour-jesus-christ';
const MESSAGE_TITLE = 'First Message Received From Our Saviour Jesus Christ';

test('reads the page title together with the first paragraph as one utterance', async ({
  page,
}) => {
  await installSpeechStub(page, { hold: true });
  await page.goto(MESSAGE);
  await page.locator('.listen-main').click();

  await expect
    .poll(async () => (await readSpeechLog(page)).filter((entry) => entry.type === 'speak').length)
    .toBe(1);
  const speaks = (await readSpeechLog(page)).filter((entry) => entry.type === 'speak');
  expect(speaks[0]?.text?.startsWith(`${MESSAGE_TITLE}. `)).toBe(true);
  expect(speaks[0]?.text?.length).toBeGreaterThan(MESSAGE_TITLE.length + 2);
});

test('play, pause, resume, stop and per-block start update the bar', async ({ page }) => {
  await installSpeechStub(page, { hold: true });
  await page.goto(MESSAGE);

  await expect(page.locator('.listen-bar')).toBeVisible();
  await expect(page.locator('.listen-meta')).toHaveText('14 paragraphs');

  await page.locator('.listen-main').click();
  await expect(page.locator('.listen-main')).toHaveAttribute('data-state', 'playing');
  await expect(page.locator('[data-listen-label]')).toHaveText('Pause');
  await expect(page.locator('.listen-status')).toHaveText('Paragraph 1 of 14');

  await page.locator('.listen-main').click();
  await expect(page.locator('.listen-main')).toHaveAttribute('data-state', 'paused');
  await expect(page.locator('[data-listen-label]')).toHaveText('Resume');

  await page.locator('.listen-main').click();
  await expect(page.locator('.listen-main')).toHaveAttribute('data-state', 'playing');

  await page.locator('.listen-icon-btn[aria-label="Stop reading"]').click();
  await expect(page.locator('.listen-main')).toHaveAttribute('data-state', 'idle');
  await expect(page.locator('.listen-meta')).toHaveText('14 paragraphs');

  await page.locator('.speech-block-btn[data-block-index="2"]').click();
  await expect(page.locator('.listen-main')).toHaveAttribute('data-state', 'playing');
  await expect(page.locator('.listen-status')).toHaveText('Paragraph 3 of 14');
});

test('highlight uses the CSS Custom Highlight API while playing and clears on stop', async ({
  page,
}) => {
  await installSpeechStub(page, { hold: true });
  await page.goto(MESSAGE);
  await page.locator('.listen-main').click();

  await expect
    .poll(() =>
      page.evaluate(() =>
        Boolean(
          (CSS as unknown as { highlights?: { has(n: string): boolean } }).highlights?.has(
            'read-aloud'
          )
        )
      )
    )
    .toBe(true);

  await page.locator('.listen-icon-btn[aria-label="Stop reading"]').click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        Boolean(
          (CSS as unknown as { highlights?: { has(n: string): boolean } }).highlights?.has(
            'read-aloud'
          )
        )
      )
    )
    .toBe(false);
});

test('settings popover opens, focuses the engine, closes on Escape, and persists settings', async ({
  page,
}) => {
  await installSpeechStub(page);
  await page.goto(MESSAGE);

  const settingsButton = page.locator('.listen-settings-btn');
  await settingsButton.click();
  await expect(page.locator('#listen-popover')).toBeVisible();
  await expect(page.locator('#listen-engine')).toBeFocused();
  await expect(settingsButton).toHaveAttribute('aria-expanded', 'true');

  await page.keyboard.press('Escape');
  await expect(page.locator('#listen-popover')).toBeHidden();
  await expect(settingsButton).toBeFocused();

  await settingsButton.click();
  await page.locator('#listen-rate').evaluate((element) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(element, '1.5');
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(page.locator('.listen-rate-value')).toHaveText('1.5×');
  expect(await page.evaluate(() => localStorage.getItem('bot-tts-rate'))).toBe('1.5');

  await page.getByLabel('Continue to the next message').check();
  expect(await page.evaluate(() => localStorage.getItem('bot-tts-auto-next'))).toBe('on');

  await page.reload();
  await page.locator('.listen-settings-btn').click();
  await expect(page.getByLabel('Continue to the next message')).toBeChecked();
  await expect(page.locator('.listen-rate-value')).toHaveText('1.5×');
});

test('voice settings remain visible when opened near the bottom of a mobile viewport', async ({
  page,
}) => {
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 375, height: 812 },
    { width: 640, height: 320 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto(MESSAGE);
    const settings = page.locator('.listen-settings-btn');
    await settings.scrollIntoViewIfNeeded();
    await settings.click();
    await page.locator('#listen-engine').selectOption('moss');
    const bounds = await page.locator('#listen-popover').evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, height: window.innerHeight };
    });
    expect(bounds.top).toBeGreaterThanOrEqual(0);
    expect(bounds.bottom).toBeLessThanOrEqual(bounds.height);
    await expect(page.locator('#listen-popover')).toHaveCSS('overflow-y', 'auto');
  }
});

test('blocked speech shows the alert and Dismiss clears it', async ({ page }) => {
  await installSpeechStub(page, { failCode: 'not-allowed' });
  await page.goto(MESSAGE);

  await page.locator('.listen-main').click();
  const alert = page.locator('.listen-alert');
  await expect(alert).toBeVisible();
  await expect(alert).toContainText('Your browser blocked speech. Press play again.');

  await page.getByRole('button', { name: 'Dismiss' }).click();
  await expect(alert).toBeHidden();
});

test('the listen bar stays hidden when no speech engine is supported', async ({ page }) => {
  await removeSpeechSupport(page);
  await page.goto(MESSAGE);
  await expect(page.locator('.listen-bar')).toBeHidden();
});

test('MOSS Automatic voices read Mary with Iona and default to Osric until a voice is chosen', async ({
  page,
}) => {
  const OSRIC_ID = '8145ed9d-8938-4eaf-9a33-8a0973585334';
  const IONA_ID = 'ac3d9ccb-469d-4c90-9c70-6375e803955f';

  const voiceIds: string[] = [];
  let collecting = true;
  let voiceListRequests = 0;
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x00], 0);
  const silentMp3 = Buffer.concat([frame, frame, frame, frame]);

  await page.route('**/api/moss/config', (route) => route.fulfill({ json: { serverKey: true } }));
  await page.route(/\/api\/moss\/voices(?:\?|$)/, (route) => {
    voiceListRequests += 1;
    return route.fulfill({
      json: {
        data: [
          {
            id: OSRIC_ID,
            name: 'Osric - Calm, Soothing and Meditative',
            language: 'en-US',
            accent: 'american',
            gender: 'male',
          },
          {
            id: IONA_ID,
            name: 'Iona - Warm, Gentle and Reassuring',
            language: 'en-US',
            accent: 'american',
            gender: 'female',
          },
        ],
        has_more: false,
        next_cursor: null,
      },
    });
  });
  await page.route(/\/api\/moss\/speech/, (route) => {
    const body = route.request().postDataJSON() as { voice_id?: string };
    if (collecting) voiceIds.push(body.voice_id ?? '');
    return route.fulfill({ status: 200, contentType: 'audio/mpeg', body: silentMp3 });
  });

  await page.addInitScript(() => {
    localStorage.setItem('bot-tts-engine', 'moss');
  });

  await page.goto('/pages/satans-strategy-is-to-fool-and-deceive-believers-');
  await page.locator('.listen-settings-btn').click();
  await expect(page.locator('#listen-moss-voice')).toHaveValue('');
  await expect(page.getByText(/Automatic uses Iona for messages from Mary/)).toBeVisible();
  await page.keyboard.press('Escape');

  await page.locator('.listen-main').click();
  await expect.poll(() => voiceIds.length).toBeGreaterThan(0);
  expect([...new Set(voiceIds)]).toEqual([OSRIC_ID]);
  expect(voiceListRequests).toBe(0);

  collecting = false;
  await page.goto('/pages/mother-of-salvation-the-enemies-of-god-will-commi');
  voiceIds.length = 0;
  collecting = true;
  await page.locator('.listen-main').click();
  await expect.poll(() => voiceIds.length).toBeGreaterThan(0);
  expect([...new Set(voiceIds)]).toEqual([IONA_ID]);
  expect(voiceListRequests).toBe(0);

  // Explicitly choosing a voice switches away from Automatic for every message.
  collecting = false;
  await page.locator('.listen-settings-btn').click();
  await page.getByRole('button', { name: 'Load voices', exact: true }).click();
  await page.locator('#listen-moss-voice').selectOption(IONA_ID);
  await expect(page.evaluate(() => localStorage.getItem('bot-tts-moss-voice'))).resolves.toBe(
    IONA_ID
  );
  await page.keyboard.press('Escape');

  await page.goto('/pages/satans-strategy-is-to-fool-and-deceive-believers-');
  voiceIds.length = 0;
  collecting = true;
  await page.locator('.listen-main').click();
  await expect.poll(() => voiceIds.length).toBeGreaterThan(0);
  expect([...new Set(voiceIds)]).toEqual([IONA_ID]);
});
