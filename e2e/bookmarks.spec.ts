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

test('bookmarks sync across tabs through the storage event', async ({ context, page }) => {
  await page.goto('/pages/intro');
  const other = await context.newPage();
  await other.goto('/pages/intro');

  await page.locator('.bookmark-btn').click();
  await expect(other.locator('[data-bookmark-count]')).toHaveText(' (1)');
});
