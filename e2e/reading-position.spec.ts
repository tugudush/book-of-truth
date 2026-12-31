import { expect, test } from '@playwright/test';

const PAGE_A = '/pages/first-message-from-our-saviour-jesus-christ';

test('fresh home page starts at the introduction', async ({ page }) => {
  await page.goto('/');
  const card = page.getByRole('complementary', { name: 'Reading position' });
  await expect(card).toContainText('Start reading');
  await expect(card.getByRole('heading', { level: 2 })).toHaveText('Book of Truth: Introduction');

  await card.getByRole('link', { name: 'Start with the Introduction →' }).click();
  await expect(page).toHaveURL(/\/pages\/intro$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Book of Truth: Introduction');
});

test('last reading position updates on visit and resumes from home', async ({ page }) => {
  await page.goto(PAGE_A);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'First Message Received From Our Saviour Jesus Christ'
  );

  await page.reload();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const raw = localStorage.getItem('bot-last-reading');
        return raw ? JSON.parse(raw).slug : null;
      })
    )
    .toBe('first-message-from-our-saviour-jesus-christ');

  await page.getByRole('link', { name: 'Book of Truth', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  const card = page.getByRole('complementary', { name: 'Reading position' });
  await expect(card).toContainText('Continue reading');
  await expect(card.getByRole('heading', { level: 2 })).toHaveText(
    'First Message Received From Our Saviour Jesus Christ'
  );

  await card.getByRole('link', { name: 'Continue reading →' }).click();
  await expect(page).toHaveURL(new RegExp(`${PAGE_A}$`));
});
