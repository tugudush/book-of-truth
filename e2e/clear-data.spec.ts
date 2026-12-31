import { expect, test } from '@playwright/test';

const MESSAGE = '/pages/first-message-from-our-saviour-jesus-christ';

test('Clear app data dialog clears saved data selectively and updates the live UI', async ({
  page,
}) => {
  await page.goto(MESSAGE);
  await page.locator('.bookmark-btn').click();
  await expect(page.locator('[data-bookmark-count]')).toHaveText(' (1)');

  await page.getByRole('button', { name: 'Dark mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await page.getByRole('button', { name: 'Clear app data' }).click();
  const dialog = page.getByRole('dialog', { name: 'Clear app data' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('1 saved')).toBeVisible();

  // Cancel (and Escape) close without deleting anything.
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-bookmark-count]')).toHaveText(' (1)');

  await page.getByRole('button', { name: 'Clear app data' }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-bookmark-count]')).toHaveText(' (1)');

  // Preserve bookmarks in the first pass and clear everything else.
  await page.getByRole('button', { name: 'Clear app data' }).click();
  await dialog.getByLabel('Bookmarks', { exact: true }).uncheck();
  await dialog.getByRole('button', { name: 'Clear selected data' }).click();
  await dialog.getByRole('button', { name: 'Yes, clear data' }).click();
  await expect(dialog.getByText('Data cleared')).toBeVisible();

  // Bookmarks kept, other categories removed, appearance reset immediately.
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => localStorage.getItem('bot-theme'))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('bot-last-reading'))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('bot-bookmarks'))).not.toBeNull();
  await expect(page.locator('[data-bookmark-count]')).toHaveText(' (1)');

  // Clearing bookmarks resets badge and the Home "Continue reading" position stays cleared.
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole('button', { name: 'Clear app data' }).click();
  await dialog.getByRole('checkbox', { name: 'Select all' }).check();
  await dialog.getByRole('button', { name: 'Clear selected data' }).click();
  await dialog.getByRole('button', { name: 'Yes, clear data' }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();

  await expect(page.locator('[data-bookmark-count]')).toBeHidden();

  await page.getByRole('link', { name: 'Book of Truth', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  const card = page.getByRole('complementary', { name: 'Reading position' });
  await expect(card).toContainText('Start reading');
});
