import { expect, test } from '@playwright/test';

test('contents -> section -> message -> pager next/prev', async ({ page }) => {
  await page.goto('/');

  await page.locator('.card[href="/volume-i"]').click();
  await expect(page).toHaveURL(/\/volume-i$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Book of Truth Volume I');

  await page.locator('ul.toc a').first().click();
  await expect(page).toHaveURL(/\/pages\/first-message-from-the-virgin-mary$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    'First Message From The Virgin Mary'
  );

  await page.locator('nav.pager a.next').click();
  await expect(page).toHaveURL(/\/pages\/first-message-from-our-saviour-jesus-christ$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    'First Message Received From Our Saviour Jesus Christ'
  );

  await page.locator('nav.pager a.prev').click();
  await expect(page).toHaveURL(/\/pages\/first-message-from-the-virgin-mary$/);
});

test('deep links survive a reload and static routes are not swallowed by :section', async ({
  page,
}) => {
  await page.goto('/pages/first-message-from-our-saviour-jesus-christ');
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    'First Message Received From Our Saviour Jesus Christ'
  );
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    'First Message Received From Our Saviour Jesus Christ'
  );

  await page.goto('/search');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Search');
  await page.goto('/bookmarks');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bookmarks');
  await page.goto('/resources');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Downloads & Resources');
});

test('links inside a message article navigate inside the SPA', async ({ page }) => {
  await page.goto('/pages/intro');
  await page.evaluate(() => {
    (window as unknown as { __spaMarker: string }).__spaMarker = 'kept';
  });

  await page.locator('article a').first().click();
  await expect(page).toHaveURL(/\/pages\/first-message-from-the-virgin-mary$/);
  expect(
    await page.evaluate(() => (window as unknown as { __spaMarker?: string }).__spaMarker)
  ).toBe('kept');
});
