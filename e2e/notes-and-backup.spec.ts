import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

const MESSAGE = '/pages/first-message-from-our-saviour-jesus-christ';

test('bookmark notes and personal notes persist, filter, and list on My notes', async ({
  page,
}) => {
  await page.goto(MESSAGE);
  await page.locator('.bookmark-btn').click();
  await expect(page.locator('[data-bookmark-count]')).toHaveText(' (1)');

  const region = page.getByRole('region', { name: 'Personal note' });
  await region.getByRole('button', { name: 'Add personal note' }).click();
  await region.getByLabel('Personal note text').fill('Private reflection line one\nLine two');
  await region.getByRole('button', { name: 'Save note' }).click();

  await expect(region.locator('.personal-note-text')).toHaveText(
    'Private reflection line one\nLine two'
  );
  await expect(page.locator('[data-note-count]')).toHaveText(' (1)');

  await page.reload();
  await expect(
    page.getByRole('region', { name: 'Personal note' }).locator('.personal-note-text')
  ).toContainText('Private reflection line one');
  await expect(page.locator('[data-note-count]')).toHaveText(' (1)');

  // Add a bookmark note on the Bookmarks page.
  await page
    .getByRole('link', { name: /Bookmarks/ })
    .first()
    .click();
  const bookmarks = page.getByRole('dialog', { name: 'Bookmarks' });
  await expect(bookmarks).toBeVisible();
  await page.getByRole('button', { name: 'Add note' }).first().click();
  await page.locator('.bookmark-note-editor textarea').fill('Study Isaiah cross-references');
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect(page.locator('.bookmark-note')).toHaveText('Study Isaiah cross-references');

  // Filter by Resource vs Message leaves none matching a non-matching search.
  await page.getByLabel('Search bookmarks').fill('Study Isaiah');
  await expect(page.locator('.bookmark-item')).toHaveCount(1);
  await page.getByRole('button', { name: /Resources \(/ }).click();
  await expect(page.locator('.bookmark-item')).toHaveCount(0);
  await expect(page.getByText('No bookmarks match your search or filter.')).toBeVisible();

  // My notes page lists the personal note and its badge navigates there.
  await bookmarks.getByRole('button', { name: 'Close' }).click();
  await page.locator('header.site nav').getByRole('link', { name: /Notes/ }).click();
  await expect(page).toHaveURL(/\/notes$/);
  await expect(page.locator('.note-card')).toHaveCount(1);
  await expect(page.locator('.note-card .personal-note-text')).toContainText('Private reflection');
  await page.getByRole('button', { name: /Delete note for/ }).click();
  await expect(page.locator('.note-card')).toHaveCount(0);
  await expect(page.locator('[data-note-count]')).toBeHidden();
});

test('backup export downloads a versioned JSON (no API key) and imports cleanly on restore', async ({
  page,
}) => {
  await page.goto(MESSAGE);
  await page.locator('.bookmark-btn').click();
  await page
    .getByRole('region', { name: 'Personal note' })
    .getByRole('button', { name: 'Add personal note' })
    .click();
  await page.getByLabel('Personal note text').fill('Saved for reopening later');
  await page
    .getByRole('region', { name: 'Personal note' })
    .getByRole('button', { name: 'Save note' })
    .click();

  await page.evaluate(() => {
    localStorage.setItem('bot-tts-moss-key', 'remembered-super-secret-key');
    sessionStorage.setItem('bot-tts-moss-key', 'session-super-secret-key');
    localStorage.setItem('bot-theme', 'dark');
  });

  await page.getByRole('button', { name: 'Back up or restore data' }).click();
  const dialog = page.getByRole('dialog', { name: 'Back up or restore data' });
  await expect(dialog).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Export backup' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^book-of-truth-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const downloadPath = (await download.path())!;
  const jsonText = await readFile(downloadPath, 'utf8');
  const parsed = JSON.parse(jsonText);
  expect(parsed.format).toBe('book-of-truth-backup');
  expect(parsed.version).toBe(1);
  expect(jsonText).not.toContain('remembered-super-secret-key');
  expect(jsonText).not.toContain('session-super-secret-key');
  expect(jsonText).not.toContain('bot-tts-moss-key');

  await dialog.getByLabel('Close', { exact: true }).click();
  await expect(dialog).toHaveCount(0);

  // Wipe everything and reload — data disappears — then restore from backup.
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.reload();
  await expect(page.locator('[data-bookmark-count]')).toBeHidden();
  await expect(page.locator('[data-note-count]')).toBeHidden();

  await page.getByRole('button', { name: 'Back up or restore data' }).click();
  await dialog.getByLabel('Backup file').setInputFiles({
    name: 'exported-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(jsonText),
  });
  await expect(dialog.getByRole('radio', { name: 'Merge with existing data' })).toBeChecked();
  await dialog.getByRole('button', { name: 'Import selected data' }).click();
  await expect(dialog.getByText('Backup imported')).toBeVisible();
  await dialog.getByRole('button', { name: 'Done' }).click();

  await expect(page.locator('[data-bookmark-count]')).toHaveText(' (1)');
  await expect(page.locator('[data-note-count]')).toHaveText(' (1)');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(
    page.getByRole('region', { name: 'Personal note' }).locator('.personal-note-text')
  ).toHaveText('Saved for reopening later');
  expect(await page.evaluate(() => localStorage.getItem('bot-tts-moss-key'))).toBeNull();

  // Rejecting a malformed file leaves restored data alone.
  await page.getByRole('button', { name: 'Back up or restore data' }).click();
  await dialog.getByLabel('Backup file').setInputFiles({
    name: 'broken.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{not valid json'),
  });
  await expect(dialog.getByRole('alert')).toContainText('not valid JSON');
  await dialog.getByLabel('Close', { exact: true }).click();
  await expect(page.locator('[data-bookmark-count]')).toHaveText(' (1)');
});

test('personal notes category in Clear app data deletes personal notes selectively', async ({
  page,
}) => {
  await page.goto(MESSAGE);
  await page
    .getByRole('region', { name: 'Personal note' })
    .getByRole('button', { name: 'Add personal note' })
    .click();
  await page.getByLabel('Personal note text').fill('Temporary reflection');
  await page
    .getByRole('region', { name: 'Personal note' })
    .getByRole('button', { name: 'Save note' })
    .click();
  await page.locator('.bookmark-btn').click();

  await page.getByRole('button', { name: 'Clear app data' }).click();
  const dialog = page.getByRole('dialog', { name: 'Clear app data' });
  await dialog.getByRole('checkbox', { name: 'Select all' }).uncheck();
  await dialog.getByLabel('Personal notes', { exact: true }).check();
  await dialog.getByRole('button', { name: 'Clear selected data' }).click();
  await dialog.getByRole('button', { name: 'Yes, clear data' }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();

  await expect(page.locator('[data-note-count]')).toBeHidden();
  await expect(page.locator('[data-bookmark-count]')).toHaveText(' (1)');
  await expect(
    page
      .getByRole('region', { name: 'Personal note' })
      .getByText('No personal note on this page yet.')
  ).toBeVisible();
});
