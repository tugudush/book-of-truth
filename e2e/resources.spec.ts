import { expect, test } from '@playwright/test';
import { installSpeechStub } from './fixtures.ts';

test('resources index lists categories and direct downloads', async ({ page }) => {
  await page.goto('/resources');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Downloads & Resources');
  await expect(page.locator('h2')).toHaveCount(10);
  await expect(page.locator('ul.toc > li')).toHaveCount(61);
  await expect(page.locator('ul.toc .resource-sub-list > li')).toHaveCount(8);
  await expect(page.locator('ul.toc .resource-sub-list').first()).toBeVisible();

  const direct = page.locator('ul.toc li a[download]').first();
  await expect(direct).toHaveAttribute('href', /\/resources\/files\//);
  await expect(direct).toHaveAttribute('download', /\.pdf$/i);
  await expect(page.locator('ul.toc > li a[download]')).toHaveCount(43);
  await expect(page.locator('ul.toc .toc-read-link')).toHaveCount(43);

  // Direct-PDF items also offer converted text in the app (notes, bookmarks, speech).
  const readLink = page.locator('ul.toc .toc-read-link').first();
  const readHref = await readLink.getAttribute('href');
  expect(readHref).toMatch(/^\/resources\/.+/);
  await readLink.click();
  await expect(page).toHaveURL(/\/resources\/.+/);
  await expect(page.locator('.resource-article')).toBeVisible();
  await expect(page.getByRole('link', { name: /Download PDF/ })).toHaveAttribute(
    'href',
    /\/resources\/files\//
  );

  // Keyboard modal behavior: Tab containment, Escape, and focus restoration.
  await page.getByRole('button', { name: 'Back up or restore data' }).click();
  const dialog = page.getByRole('dialog', { name: 'Back up or restore data' });
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 6; i += 1) {
    await page.keyboard.press(i % 2 === 0 ? 'Tab' : 'Shift+Tab');
    const inside = await dialog.evaluate((el) => el.contains(document.activeElement));
    expect(inside).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Back up or restore data' })).toBeFocused();
});

test('a converted resource page renders text, PDF link and read-aloud', async ({ page }) => {
  await installSpeechStub(page, { hold: true });
  await page.goto('/resources/earthquakes.5');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Earthquakes');
  await expect(page.locator('article.resource-article p').first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Download PDF/ })).toHaveAttribute(
    'href',
    /\/resources\/files\//
  );

  await expect(page.locator('.listen-bar')).toBeVisible();
  await page.locator('.listen-main').click();
  await expect(page.locator('.listen-main')).toHaveAttribute('data-state', 'playing');
  await expect(page.locator('.listen-status')).toHaveText(/^Paragraph 1 of \d+$/);
});

test('Daily Crusade Prayers opens separate Daily and Monday–Sunday pages', async ({ page }) => {
  await page.goto('/resources');

  await page
    .locator('ul.toc .resource-sub-list')
    .getByRole('link', { name: 'Monday Crusade Prayers — Prayers to our Heavenly Father' })
    .click();
  await expect(page).toHaveURL(/\/resources\/daily-crusade-prayers-monday$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Monday Crusade Prayers — Prayers to our Heavenly Father'
  );
  await expect(page.locator('article.resource-article')).toContainText(
    'Crusade Prayer (2) Prayer for Global Rulers'
  );
  await expect(page.locator('article.resource-article')).not.toContainText('Litany Prayer (1)');
  await expect(page.locator('.resource-day-nav a[aria-current="page"]')).toHaveText('Monday');

  await page.locator('.resource-day-nav').getByRole('link', { name: 'Daily', exact: true }).click();
  await expect(page).toHaveURL(/\/resources\/daily-crusade-prayers-daily$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Daily Prayers (Recited Every Day)'
  );
  await expect(page.locator('article.resource-article')).toContainText('Litany Prayer (1)');
  await expect(page.locator('article.resource-article')).toContainText('Litany Prayer (6)');
  await expect(page.locator('.pager .next')).toHaveText('Monday →');

  await page.locator('.pager .next').click();
  await expect(page).toHaveURL(/\/resources\/daily-crusade-prayers-monday$/);

  await page.goto('/resources/daily-crusade-prayers.68');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Daily Crusade Prayers');
  await expect(page.locator('.resource-split-cards a')).toHaveCount(8);
  await expect(page.getByRole('navigation', { name: 'Choose a prayer page' })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Choose a prayer page' })
    .getByRole('link', { name: /Sunday Crusade Prayers/ })
    .click();
  await expect(page).toHaveURL(/\/resources\/daily-crusade-prayers-sunday$/);
  await expect(page.getByRole('navigation', { name: 'Choose a prayer page' })).toHaveCount(0);
});
