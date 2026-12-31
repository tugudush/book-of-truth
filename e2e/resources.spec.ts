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
