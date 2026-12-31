import { expect, test } from '@playwright/test';

test('query, show more, exact phrase, filters, and URL sync', async ({ page }) => {
  await page.goto('/search');
  await expect(page.locator('#status')).toHaveText('1571 pages indexed.');

  await page.locator('#q').fill('mercy');
  await expect(page.locator('#status')).toHaveText('Showing 50 of 725 results');
  await expect(page.locator('.result')).toHaveCount(50);
  await expect(page).toHaveURL(/q=mercy/);

  await page.locator('#show-more').click();
  await expect(page.locator('.result')).toHaveCount(100);
  await expect(page.locator('#status')).toHaveText('Showing 100 of 725 results');

  await page.locator('#exact').check();
  await expect(page.locator('#status')).toHaveText('Showing 50 of 725 results for “mercy”');
  await expect(page).toHaveURL(/exact=1/);

  await page.locator('#type').selectOption('resource');
  await expect(page).toHaveURL(/type=resource/);
  await expect(page.locator('#status')).toContainText('results');
  const metas = await page.locator('.result .meta').allTextContents();
  expect(metas.length).toBeGreaterThan(0);
  for (const meta of metas) expect(meta.startsWith('Downloads ·')).toBe(true);

  await page.locator('#section').selectOption({ index: 1 });
  await expect(page).toHaveURL(/section=/);
});

test('invalid URL filters are ignored with a notice, and date ranges are validated', async ({
  page,
}) => {
  await page.goto('/search?type=bogus&from=nope&to=2012-01-01&section=not-a-section&q=mercy');
  await expect(page.locator('#filter-error')).toContainText(
    'The content type filter in the URL was invalid and was ignored.'
  );
  await expect(page.locator('#filter-error')).toContainText(
    'The start date filter in the URL was invalid and was ignored.'
  );
  await expect(page.locator('#filter-error')).toContainText(
    'The section filter in the URL was invalid or unavailable and was ignored.'
  );
  await expect(page.locator('#status')).toHaveText(/results/);

  await page.locator('#from').fill('2020-01-01');
  await page.locator('#to').fill('2010-01-01');
  await expect(page.locator('#filter-error')).toHaveText(
    'Start date must be on or before end date.'
  );
  await expect(page.locator('#status')).toHaveText('Fix the date range to see results.');
  await expect(page.locator('.result')).toHaveCount(0);

  await page.locator('#reset-filters').click();
  await expect(page.locator('#filter-error')).toBeHidden();
  await expect(page.locator('#status')).toHaveText('Showing 50 of 725 results');
});

test('failed search index load shows retry and recovers', async ({ page }) => {
  let fail = true;
  await page.route('**/data/search-index.json', (route) => {
    if (fail) return route.abort();
    return route.continue();
  });

  await page.goto('/search');
  await expect(page.locator('#status')).toHaveText('Could not load the search index.');
  await expect(page.locator('#search-error')).toBeVisible();
  await expect(page.locator('#retry')).toBeVisible();

  fail = false;
  await page.locator('#retry').click();
  await expect(page.locator('#status')).toHaveText('1571 pages indexed.');
  await expect(page.locator('#retry')).toBeHidden();
  await expect(page.locator('#search-error')).toBeHidden();
});
