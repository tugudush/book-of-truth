import { expect, test } from '@playwright/test';
import { trackErrors } from './fixtures.ts';

test('home page renders nav, cards and footer without console errors', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');

  await expect(page.getByRole('heading', { level: 1, name: 'Book of Truth' })).toBeVisible();
  await expect(
    page.getByText('A complete archive of the Book of Truth Mission website (botmission.org)')
  ).toBeVisible();

  const nav = page.locator('header.site nav');
  await expect(nav.getByRole('link', { name: 'Contents' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Introduction' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Search' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Bookmarks' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Resources' })).toBeVisible();

  await expect(page.locator('.cards .card')).toHaveCount(10);
  await expect(page.locator('footer.site')).toContainText('botmission.org');
  expect(errors).toEqual([]);
});

test('theme choice persists across reloads', async ({ page }) => {
  await page.goto('/');

  await page.getByRole('button', { name: 'Dark mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => localStorage.getItem('bot-theme'))).toBe('dark');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await page.getByRole('button', { name: 'System colour mode' }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.*/);
  expect(await page.evaluate(() => localStorage.getItem('bot-theme'))).toBeNull();
});

test('unknown routes show the not-found page', async ({ page }) => {
  await page.goto('/definitely-not-a-section');
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();

  await page.goto('/pages/definitely-not-a-page');
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
});
