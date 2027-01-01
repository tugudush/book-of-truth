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

test('long message titles fit within a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/pages/i-am-present-in-the-most-holy-eucharist-through-t');
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toContainText('Transubstantiation');
  const size = await heading.evaluate((element) => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
  }));
  expect(size.scrollWidth).toBeLessThanOrEqual(size.clientWidth);
});

test('reading content uses the available width on mobile', async ({ page }) => {
  for (const width of [320, 375, 412]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ['/pages/sins-are-breaking-my-sacred-heart', '/resources/earthquakes.5']) {
      await page.goto(path);
      const article = page.locator('main > article');
      await expect(article).toBeVisible();
      const layout = await article.evaluate((element) => {
        const styles = getComputedStyle(element);
        const contentWidth =
          element.clientWidth -
          Number.parseFloat(styles.paddingLeft) -
          Number.parseFloat(styles.paddingRight);
        return {
          contentWidth,
          articleWidth: element.getBoundingClientRect().width,
          pageWidth: document.documentElement.scrollWidth,
          viewportWidth: document.documentElement.clientWidth,
        };
      });
      expect(layout.contentWidth / layout.articleWidth, `${path} at ${width}px`).toBeGreaterThan(
        0.88
      );
      expect(layout.pageWidth).toBeLessThanOrEqual(layout.viewportWidth);
    }
  }
});

test('section indexes fit narrow screens without horizontal scrolling', async ({ page }) => {
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 640 });
    for (const path of [
      '/volume-i',
      '/volume-ii',
      '/volume-iii',
      '/volume-iv',
      '/volume-v',
      '/crusade-prayers',
      '/litanies',
      '/resources',
    ]) {
      await page.goto(path);
      await expect(page.locator('ul.toc li').first()).toBeVisible();
      const overflow = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        page: document.documentElement.scrollWidth,
        entries: Array.from(document.querySelectorAll('ul.toc li a, ul.toc .date')).filter(
          (element) => element.scrollWidth > element.clientWidth
        ).length,
      }));
      expect(overflow.page, path).toBeLessThanOrEqual(overflow.viewport);
      expect(overflow.entries, path).toBe(0);
    }
  }
});
