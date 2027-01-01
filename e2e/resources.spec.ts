import { expect, test } from '@playwright/test';
import { installSpeechStub } from './fixtures.ts';

test('resources index lists categories and direct downloads', async ({ page }) => {
  await page.goto('/resources');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Downloads & Resources');
  await expect(page.locator('h2')).toHaveCount(10);
  await expect(page.locator('ul.toc li')).toHaveCount(61);

  const direct = page.locator('ul.toc li a[download]').first();
  await expect(direct).toHaveAttribute('href', /\/resources\/files\//);
  await expect(direct).toHaveAttribute('download', /\.pdf$/i);
  await expect(page.locator('ul.toc li a[download]')).toHaveCount(43);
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
