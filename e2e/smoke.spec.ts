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
  await expect(nav.getByRole('link', { name: 'Introduction' })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Search' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Bookmarks' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Notes' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Resources' })).toBeVisible();
  await expect(page.locator('.cards a[href="/pages/intro"]')).toBeVisible();

  await expect(page.locator('.cards .card')).toHaveCount(10);
  await expect(page.locator('footer.site')).toContainText('botmission.org');
  expect(errors).toEqual([]);
});

test('mobile header keeps navigation and actions visible without overlapping', async ({ page }) => {
  for (const width of [320, 375, 414, 600]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    const header = page.locator('header.site');
    await expect(header.getByRole('link')).toHaveCount(6);
    for (const link of await header.locator('nav a').all()) {
      await expect(link).toBeVisible();
      await expect(link.locator('.nav-icon')).toBeVisible();
      await expect(link.locator('.nav-label')).toHaveCSS('position', 'absolute');
      expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
    for (const button of [
      'Light mode',
      'Dark mode',
      'System colour mode',
      'Back up or restore data',
      'Clear app data',
    ]) {
      await expect(header.getByRole('button', { name: button })).toBeVisible();
    }
    const layout = await header.evaluate((element) => {
      const brand = element.querySelector(':scope > a')!.getBoundingClientRect();
      const actions = element.querySelector('.header-actions')!.getBoundingClientRect();
      const linkTops = Array.from(element.querySelectorAll('nav a'), (link) =>
        Math.round(link.getBoundingClientRect().top)
      );
      const overlaps =
        brand.left < actions.right &&
        brand.right > actions.left &&
        brand.top < actions.bottom &&
        brand.bottom > actions.top;
      return {
        overlaps,
        linkTops,
        pageWidth: document.documentElement.scrollWidth,
        viewportWidth: document.documentElement.clientWidth,
        pagePadding: Number.parseFloat(getComputedStyle(element.parentElement!).paddingLeft),
      };
    });
    expect(layout.overlaps, `${width}px`).toBe(false);
    expect(new Set(layout.linkTops).size, `${width}px`).toBe(1);
    expect(layout.pageWidth, `${width}px`).toBeLessThanOrEqual(layout.viewportWidth);
    expect(layout.pagePadding, `${width}px`).toBeLessThan(22.5);
    await header.getByRole('link', { name: 'Search' }).click();
    await expect(header.getByRole('link', { name: 'Search' })).toHaveAttribute(
      'aria-current',
      'page'
    );
  }
});

test('mobile icons retain accessible names and counts; desktop keeps text labels', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'bot-bookmarks',
      JSON.stringify([
        {
          kind: 'page',
          slug: 'intro',
          title: 'Introduction',
          href: '/pages/intro',
          savedAt: '2027-01-01T00:00:00.000Z',
        },
      ])
    );
    localStorage.setItem(
      'bot-personal-notes',
      JSON.stringify([
        {
          kind: 'page',
          slug: 'intro',
          title: 'Introduction',
          href: '/pages/intro',
          text: 'A personal note',
          createdAt: '2027-01-01T00:00:00.000Z',
          updatedAt: '2027-01-01T00:00:00.000Z',
        },
      ])
    );
  });
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/');
  const nav = page.locator('header.site nav');
  for (const name of ['Contents', 'Search', 'Bookmarks (1)', 'Notes (1)', 'Resources']) {
    await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
  }
  for (const badge of await nav.locator('.nav-count:not([hidden])').all()) {
    await expect(badge).toBeVisible();
    const contained = await badge.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      const linkBounds = element.closest('a')?.getBoundingClientRect();
      return Boolean(
        linkBounds && bounds.left >= linkBounds.left && bounds.right <= linkBounds.right
      );
    });
    expect(contained).toBe(true);
  }

  await page.setViewportSize({ width: 1024, height: 800 });
  for (const link of await nav.locator('a').all()) {
    await expect(link.locator('.nav-icon')).toBeHidden();
    await expect(link.locator('.nav-label')).toBeVisible();
  }
});

test('mobile bookmark badge shows large counts without leaving its link', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.addInitScript(() => {
    localStorage.setItem(
      'bot-bookmarks',
      JSON.stringify(
        Array.from({ length: 105 }, (_, index) => ({
          kind: 'page',
          slug: `message-${index}`,
          title: `Message ${index}`,
          href: `/pages/message-${index}`,
          savedAt: '2027-01-01T00:00:00.000Z',
        }))
      )
    );
  });
  await page.goto('/');
  const link = page.getByRole('link', { name: 'Bookmarks (105)', exact: true });
  const badge = link.locator('[data-bookmark-count]');
  await expect(badge).toHaveAttribute('data-badge', '105');
  const contained = await badge.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const linkBounds = element.closest('a')?.getBoundingClientRect();
    return Boolean(
      linkBounds && bounds.left >= linkBounds.left && bounds.right <= linkBounds.right
    );
  });
  expect(contained).toBe(true);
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
