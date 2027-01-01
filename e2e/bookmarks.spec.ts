import { expect, test } from '@playwright/test';

const MESSAGE = '/pages/first-message-from-our-saviour-jesus-christ';

test('bookmark toggle, header count, list, remove, and persistence', async ({ page }) => {
  await page.goto(MESSAGE);

  const button = page.locator('.bookmark-btn');
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(button).toContainText('Bookmark');

  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(button).toContainText('Bookmarked');
  await expect(page.locator('[data-bookmark-count]')).toHaveText(' (1)');

  await page.reload();
  await expect(page.locator('.bookmark-btn')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-bookmark-count]')).toHaveText(' (1)');

  await page.locator('header.site nav a', { hasText: 'Bookmarks' }).click();
  await expect(page).toHaveURL(/\/bookmarks$/);
  await expect(page.locator('#bookmarks-status')).toHaveText('1 bookmark saved.');
  await expect(page.locator('.bookmark-item')).toHaveCount(1);
  await expect(page.locator('.bookmark-item a')).toContainText(
    'First Message Received From Our Saviour Jesus Christ'
  );

  await page
    .getByRole('button', {
      name: /Remove bookmark for .*First Message Received From Our Saviour Jesus Christ/,
    })
    .click();
  await expect(page.locator('#bookmarks-status')).toHaveText('0 bookmarks saved.');
  await expect(page.locator('.bookmark-item')).toHaveCount(0);
  await expect(page.locator('[data-bookmark-count]')).toBeHidden();
});

test('clear all requires a confirmation click', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'bot-bookmarks',
      JSON.stringify([
        {
          kind: 'page',
          slug: 'intro',
          title: 'Introduction',
          href: '/pages/intro',
          savedAt: '2026-01-01T00:00:00.000Z',
        },
        {
          kind: 'resource',
          slug: 'earthquakes.5',
          title: 'Earthquakes',
          href: '/resources/earthquakes.5',
          savedAt: '2026-01-02T00:00:00.000Z',
        },
      ])
    );
  });

  await page.goto('/bookmarks');
  await expect(page.locator('.bookmark-item')).toHaveCount(2);

  const clear = page.locator('#bookmarks-clear');
  await clear.click();
  await expect(clear).toHaveText('Confirm clear');
  await expect(page.locator('.bookmark-item')).toHaveCount(2);

  await clear.click();
  await expect(page.locator('.bookmark-item')).toHaveCount(0);
  await expect(page.locator('#bookmarks-status')).toHaveText('0 bookmarks saved.');
});

test('bookmarking a message prompts for an optional note', async ({ page }) => {
  await page.goto(MESSAGE);

  await page.locator('.bookmark-btn').click();
  const prompt = page.getByRole('dialog', { name: 'Bookmark note' });
  await expect(prompt).toBeVisible();
  await expect(page.locator('[data-bookmark-count]')).toHaveText(' (1)');

  await prompt.getByLabel('Bookmark note (optional)').fill('Read again during Advent');
  await prompt.getByRole('button', { name: 'Save note' }).click();
  await expect(prompt).toHaveCount(0);

  await page.locator('header.site nav a', { hasText: 'Bookmarks' }).click();
  await expect(page.locator('.bookmark-note')).toHaveText('Read again during Advent');

  // Skipping or pressing Escape keeps the bookmark without adding a note.
  await page.locator('.bookmark-item a').click();
  await page.locator('.bookmark-btn').click();
  await expect(page.locator('.bookmark-btn')).toHaveAttribute('aria-pressed', 'false');

  await page.locator('.bookmark-btn').click();
  await expect(page.getByRole('dialog', { name: 'Bookmark note' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Bookmark note' })).toHaveCount(0);
  await expect(page.locator('.bookmark-btn')).toHaveAttribute('aria-pressed', 'true');
});

test('bookmark note prompt stays within narrow viewports', async ({ page }) => {
  for (const path of [MESSAGE, '/resources/earthquakes.5']) {
    for (const viewport of [
      { width: 320, height: 640 },
      { width: 375, height: 667 },
      { width: 640, height: 320 },
      { width: 768, height: 1024 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto(path);
      await page.getByRole('button', { name: 'Bookmark this page' }).click();
      const prompt = page.getByRole('dialog', { name: 'Bookmark note' });
      await expect(prompt).toBeVisible();
      const bounds = await prompt.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right, width: window.innerWidth };
      });
      expect(bounds.left).toBeGreaterThanOrEqual(0);
      expect(bounds.right).toBeLessThanOrEqual(bounds.width);
      await prompt.getByLabel('Bookmark note (optional)').fill('A mobile note');
      await prompt.getByRole('button', { name: 'Save note' }).click();
      await expect(prompt).toHaveCount(0);
      await page.getByRole('button', { name: 'Remove bookmark' }).click();
    }
  }
});

test('bookmarks sync across tabs through the storage event', async ({ context, page }) => {
  await page.goto('/pages/intro');
  const other = await context.newPage();
  await other.goto('/pages/intro');

  await page.locator('.bookmark-btn').click();
  await expect(other.locator('[data-bookmark-count]')).toHaveText(' (1)');
});
