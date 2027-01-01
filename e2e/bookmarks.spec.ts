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
  await expect(page).toHaveURL(new RegExp(`${MESSAGE}$`));
  const dialog = page.getByRole('dialog', { name: 'Bookmarks' });
  await expect(dialog.getByText('1 bookmark saved.')).toBeVisible();
  await expect(dialog.locator('.bookmark-item')).toHaveCount(1);
  await expect(dialog.locator('.bookmark-item a')).toContainText(
    'First Message Received From Our Saviour Jesus Christ'
  );

  await page
    .getByRole('button', {
      name: /Remove bookmark for .*First Message Received From Our Saviour Jesus Christ/,
    })
    .click();
  await expect(dialog.getByText('0 bookmarks saved.')).toBeVisible();
  await expect(dialog.locator('.bookmark-item')).toHaveCount(0);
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

test('bookmark dialog edits notes, closes accessibly, and preserves direct links', async ({
  page,
}) => {
  await page.goto(MESSAGE);
  await page.locator('.bookmark-btn').click();
  await page
    .getByRole('dialog', { name: 'Bookmark note' })
    .getByRole('button', { name: 'Skip' })
    .click();

  const trigger = page.locator('header.site nav a', { hasText: 'Bookmarks' });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Bookmarks' });
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Add note' }).click();
  await dialog.locator('textarea').fill('A private bookmark note');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('textarea')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await trigger.click();
  await page.mouse.click(1, 1);
  await expect(dialog).toHaveCount(0);
  await trigger.click();
  await dialog.getByRole('button', { name: 'Add note' }).click();
  await dialog.locator('textarea').fill('A private bookmark note');
  await dialog.getByRole('button', { name: 'Save note' }).click();
  await expect(dialog.locator('.bookmark-note')).toHaveText('A private bookmark note');
  await dialog.locator('.bookmark-item a').click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`${MESSAGE}$`));

  await page.goto('/bookmarks');
  await expect(page.getByRole('heading', { level: 1, name: 'Bookmarks' })).toBeVisible();
  await expect(page.locator('.bookmark-note')).toHaveText('A private bookmark note');
  await trigger.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.bookmark-note')).toHaveText('A private bookmark note');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
});

test('bookmark dialog fits mobile screens and keeps its controls usable', async ({ page }) => {
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 375, height: 812 },
    { width: 412, height: 915 },
    { width: 640, height: 320 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto(MESSAGE);
    await page.locator('.bookmark-btn').waitFor();
    if (await page.getByRole('button', { name: 'Bookmark this page' }).isVisible()) {
      await page.getByRole('button', { name: 'Bookmark this page' }).click();
      await page
        .getByRole('dialog', { name: 'Bookmark note' })
        .getByRole('button', { name: 'Skip' })
        .click();
    }
    await page.locator('header.site nav a', { hasText: 'Bookmarks' }).click();
    const dialog = page.getByRole('dialog', { name: 'Bookmarks' });
    const bounds = await dialog.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: window.innerWidth,
        height: window.innerHeight,
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
      };
    });
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.top).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(bounds.width);
    expect(bounds.bottom).toBeLessThanOrEqual(bounds.height);
    expect(bounds.scrollWidth).toBeLessThanOrEqual(bounds.clientWidth);
    await dialog.getByLabel('Search bookmarks').fill('First Message');
    await expect(dialog.locator('.bookmark-item')).toHaveCount(1);
    if (viewport.width <= 600) {
      expect(bounds.left).toBeLessThan(12);
      expect(bounds.width - bounds.right).toBeLessThan(12);
      const body = dialog.locator('.clear-dialog-body');
      await expect
        .poll(() =>
          body.evaluate(
            (element) =>
              element.classList.contains('has-scrollbar') ===
              element.scrollHeight > element.clientHeight
          )
        )
        .toBe(true);
      const nestedPadding = await dialog.locator('.bookmark-item').evaluate((element) => {
        const content = element.querySelector('.bookmark-body');
        if (!content) throw new Error('Bookmark content not found');
        return element.getBoundingClientRect().width - content.getBoundingClientRect().width;
      });
      expect(nestedPadding).toBeLessThan(28);
    }
    await dialog.getByRole('button', { name: 'Close' }).click();
  }
});

test('bookmark dialog adjusts scrollbar spacing as content and viewport change', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 1200 });
  await page.addInitScript(() => {
    localStorage.setItem(
      'bot-bookmarks',
      JSON.stringify(
        ['First saved message', 'Second saved message', 'Third saved message'].map((title, i) => ({
          kind: 'page',
          slug: `saved-message-${i}`,
          title,
          href: '/pages/intro',
          savedAt: '2026-01-01T00:00:00.000Z',
        }))
      )
    );
  });
  await page.goto('/');
  await page.locator('header.site nav a', { hasText: 'Bookmarks' }).click();
  const dialog = page.getByRole('dialog', { name: 'Bookmarks' });
  const body = dialog.locator('.clear-dialog-body');
  const padding = () =>
    body.evaluate((element) => {
      const styles = getComputedStyle(element);
      return {
        left: Number.parseFloat(styles.paddingLeft),
        right: Number.parseFloat(styles.paddingRight),
        scrolls: element.scrollHeight > element.clientHeight,
      };
    });

  await expect.poll(async () => (await padding()).scrolls).toBe(false);
  await expect
    .poll(async () => Math.abs((await padding()).right - (await padding()).left))
    .toBeLessThan(1);

  await page.setViewportSize({ width: 375, height: 500 });
  await expect.poll(async () => (await padding()).scrolls).toBe(true);
  await expect.poll(async () => (await padding()).right).toBeGreaterThanOrEqual(20);

  await dialog.getByLabel('Search bookmarks').fill('no matching bookmark');
  await expect.poll(async () => (await padding()).scrolls).toBe(false);
  await expect
    .poll(async () => Math.abs((await padding()).right - (await padding()).left))
    .toBeLessThan(1);

  await dialog.getByLabel('Search bookmarks').clear();
  await expect.poll(async () => (await padding()).right).toBeGreaterThanOrEqual(20);
  await page.setViewportSize({ width: 375, height: 1200 });
  await expect
    .poll(async () => Math.abs((await padding()).right - (await padding()).left))
    .toBeLessThan(1);
});

test('bookmarks sync across tabs through the storage event', async ({ context, page }) => {
  await page.goto('/pages/intro');
  const other = await context.newPage();
  await other.goto('/pages/intro');

  await page.locator('.bookmark-btn').click();
  await expect(other.locator('[data-bookmark-count]')).toHaveText(' (1)');
});
