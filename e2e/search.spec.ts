import { expect, test } from '@playwright/test';

test('query, show more, exact phrase, filters, and URL sync', async ({ page }) => {
  await page.goto('/search');
  await expect(page.locator('#status')).toHaveText('1579 pages indexed.');

  await page.locator('#q').fill('mercy');
  await expect(page.locator('#status')).toHaveText('Showing 50 of 732 results');
  await expect(page.locator('.result')).toHaveCount(50);
  await expect(page).toHaveURL(/q=mercy/);

  await page.locator('#show-more').click();
  await expect(page.locator('.result')).toHaveCount(100);
  await expect(page.locator('#status')).toHaveText('Showing 100 of 732 results');

  await page.locator('#exact').check();
  await expect(page.locator('#status')).toHaveText('Showing 50 of 732 results for “mercy”');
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

test('1000, 1,000, and thousand match digits and word variants with highlighting', async ({
  page,
}) => {
  await page.goto('/search?q=1000');
  await expect(page.locator('#status')).toHaveText(/results?$/);
  await expect(page.locator('.result mark').first()).toContainText(/1,?000|thousands?/i);

  await page.locator('#q').fill('1,000');
  await expect(page).toHaveURL(/q=1%2C000/);
  await expect(page.locator('.result mark').first()).toContainText(/1,?000|thousands?/i);

  await page.locator('#q').fill('thousand');
  await expect(page).toHaveURL(/q=thousand/);
  await expect(page.locator('.result mark').first()).toBeVisible();
});

test('spelling equivalents, OR/exclude operators, and typo suggestions', async ({ page }) => {
  await page.goto('/search?q=savior');
  await expect(page.locator('#status')).not.toHaveText('No results found.');
  await expect(page.locator('.result mark', { hasText: 'Saviour' }).first()).toBeVisible();

  await page.locator('#q').fill('savior -paradise');
  await expect(page).toHaveURL(/savior/);

  await page.locator('#q').fill('mercyy');
  await expect(page.locator('#status')).toHaveText('No results found.');
  await expect(page.locator('#did-you-mean')).toBeVisible();
  await page.locator('#did-you-mean button').click();
  await expect(page.locator('#q')).toHaveValue('mercy');
  await expect(page.locator('#status')).not.toHaveText('No results found.');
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
  await expect(page.locator('#status')).toHaveText('Showing 50 of 732 results');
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
  await expect(page.locator('#status')).toHaveText('1579 pages indexed.');
  await expect(page.locator('#retry')).toBeHidden();
  await expect(page.locator('#search-error')).toBeHidden();
});

test('My notes and Bookmark notes scopes search local notes without fetching the archive index', async ({
  page,
}) => {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.setItem(
      'bot-personal-notes',
      JSON.stringify([
        {
          kind: 'page',
          slug: 'first-message-from-our-saviour-jesus-christ',
          title: 'First Message Received From Our Saviour Jesus Christ',
          href: '/pages/first-message-from-our-saviour-jesus-christ',
          section: 'Volumes › Volume I',
          text: 'Thoughts on serenitypedestal yoga, personal meditation theme.',
          createdAt: '2027-01-01T00:00:00.000Z',
          updatedAt: '2027-01-01T00:00:00.000Z',
        },
      ])
    );
    localStorage.setItem(
      'bot-bookmarks',
      JSON.stringify([
        {
          kind: 'page',
          slug: 'first-message-from-our-saviour-jesus-christ',
          title: 'First Message Received From Our Saviour Jesus Christ',
          href: '/pages/first-message-from-our-saviour-jesus-christ',
          note: 'Re-read before Sunday serenitypedestal litany.',
          savedAt: '2027-01-01T00:00:00.000Z',
        },
      ])
    );
  });

  let indexRequests = 0;
  await page.route('**/data/search-index.json', (route) => {
    indexRequests += 1;
    return route.continue();
  });

  await page.goto('/search?scope=personal');
  await expect(page.locator('#status')).toHaveText(
    'Searching 1 personal note stored in this browser.'
  );
  expect(indexRequests).toBe(0);

  await page.locator('#q').fill('serenitypedestal');
  await expect(page.locator('#status')).toHaveText('1 result');
  await expect(page.locator('.result .note-source-label')).toContainText('Personal note');
  await expect(page.locator('.result p').nth(1)).toContainText('serenitypedestal');

  // Only the bookmark note text (not personal note text) matches in Bookmark notes scope.
  await page.locator('#q').fill('litany');
  await expect(page.locator('#status')).toHaveText('No results found.');
  await page.locator('button', { hasText: 'Bookmark notes' }).click();
  await expect(page.locator('#status')).toHaveText('1 result');
  await expect(page.locator('.result .note-source-label')).toContainText('Bookmark note');

  await page.locator('#q').fill('serenitypedestal');
  await expect(page.locator('.result h3 a')).toBeVisible();
  await page.locator('.result h3 a').click();
  await expect(page).toHaveURL(/\/pages\/first-message-from-our-saviour-jesus-christ$/);

  // Switching to Archive fetches the archive index and shows indexed status.
  await page.goto('/search');
  await expect(page.locator('#status')).toHaveText('1579 pages indexed.');
  expect(indexRequests).toBeGreaterThan(0);
});
