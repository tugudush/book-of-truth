import { expect, test } from '@playwright/test';
import { installSpeechStub, readSpeechLog, setSpeechControl, trackErrors } from './fixtures.ts';

const PAGE_A = '/pages/first-message-from-our-saviour-jesus-christ';
const PAGE_B = '/pages/mankind-faces-final-cleansing';

test('finishing a message with auto-next continues on the next page without an error', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await installSpeechStub(page, { autoNext: true, utterMs: 5, holdOnOtherPage: true });
  await page.goto(PAGE_A);
  await expect(page.locator('.listen-meta')).toHaveText('14 paragraphs');

  await page.locator('.listen-main').click();

  await expect(page).toHaveURL(new RegExp(`${PAGE_B}$`), { timeout: 15_000 });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    '3 Mankind Faces Final Cleansing'
  );
  await expect(page.locator('.listen-main')).toHaveAttribute('data-state', 'playing');
  await expect(page.locator('.listen-alert')).toBeHidden();
  await expect(page.locator('.listen-continue')).toBeHidden();

  const log = await readSpeechLog(page);
  const speaks = log.filter((entry) => entry.type === 'speak');
  expect(speaks.length).toBeGreaterThan(14);
  expect(
    speaks.some((entry) => (entry.text ?? '').includes('Yes my beloved daughter it is I.'))
  ).toBe(true);
  expect(speaks.some((entry) => (entry.text ?? '').includes('Mankind Faces Final Cleansing'))).toBe(
    false
  );
  expect(log.filter((entry) => entry.type === 'cancel')).toHaveLength(0);
  expect(await page.evaluate(() => sessionStorage.getItem('bot-tts-continue'))).toBeNull();
  expect(errors).toEqual([]);
});

test('blocked autoplay falls back to Continue reading without looping', async ({ page }) => {
  await installSpeechStub(page, { autoNext: true, utterMs: 5, failOnOtherPage: true });
  await page.goto(PAGE_A);

  await page.locator('.listen-main').click();

  await expect(page).toHaveURL(new RegExp(`${PAGE_B}$`), { timeout: 15_000 });
  await expect(page.locator('.listen-continue')).toBeVisible();
  await expect(page.locator('.listen-alert')).toBeHidden();
  await expect(page.locator('.listen-main')).toHaveAttribute('data-state', 'idle');

  // Nothing loops back or advances on its own.
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(new RegExp(`${PAGE_B}$`));

  await setSpeechControl(page, { failOnOtherPage: false, hold: true });
  await page.locator('.listen-continue').click();
  await expect(page.locator('.listen-continue')).toBeHidden();
  await expect(page.locator('.listen-main')).toHaveAttribute('data-state', 'playing');
  expect(await page.evaluate(() => sessionStorage.getItem('bot-tts-continue'))).toBeNull();
});

test('the last message does not navigate', async ({ page }) => {
  await installSpeechStub(page, { autoNext: true, utterMs: 1 });
  const response = await page.request.get('/data/manifest.json');
  const manifest = (await response.json()) as { pages: Array<{ slug: string }> };
  const lastSlug = manifest.pages[manifest.pages.length - 1].slug;

  await page.goto(`/pages/${lastSlug}`);
  await page.locator('.listen-main').click();

  await expect(page.locator('.listen-main')).toHaveAttribute('data-state', 'idle', {
    timeout: 15_000,
  });
  await expect(page).toHaveURL(new RegExp(`/pages/${lastSlug}$`));
  await expect(page.locator('.listen-continue')).toBeHidden();
});
