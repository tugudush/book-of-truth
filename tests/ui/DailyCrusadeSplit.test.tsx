// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResourcePage } from '../../src/app/routes/ResourcePage.tsx';
import { ResourcesPage } from '../../src/app/routes/ResourcesPage.tsx';
import { clearDataCache } from '../../src/lib/data.ts';
import { ArchiveProvider } from '../../src/providers/ArchiveProvider.tsx';
import { BookmarksProvider } from '../../src/providers/BookmarksProvider.tsx';
import { SpeechProvider } from '../../src/providers/SpeechProvider.tsx';
import { installFakeSpeech, removeFakeSpeech } from './speechStub.ts';

function stubDataFetch(): void {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const rel = url.replace(/^\/data\//, '').replace(/^\//, '');
    try {
      const body = readFileSync(path.join(process.cwd(), 'public', 'data', rel), 'utf8');
      return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
    } catch {
      return new Response('not found', { status: 404 });
    }
  });
}

function renderApp(initialPath: string) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <ArchiveProvider>
        <BookmarksProvider>
          <SpeechProvider>
            <Routes>
              <Route path="/resources" element={<ResourcesPage />} />
              <Route path="/resources/:slug" element={<ResourcePage />} />
            </Routes>
          </SpeechProvider>
        </BookmarksProvider>
      </ArchiveProvider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  localStorage.clear();
  clearDataCache();
  installFakeSpeech();
  stubDataFetch();
});

afterEach(() => {
  removeFakeSpeech();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('Daily Crusade Prayers separate pages', () => {
  it('lists Daily and Monday–Sunday links on the resource index and hub page', async () => {
    renderApp('/resources');
    const list = await screen.findByText(/61 resources from the site's Downloads section/);
    expect(list).not.toBeNull();

    const mondayLink = await screen.findByRole('link', {
      name: 'Monday Crusade Prayers — Prayers to our Heavenly Father',
    });
    expect(mondayLink.getAttribute('href')).toBe('/resources/daily-crusade-prayers-monday');
    for (const label of [
      'Daily Prayers (Recited Every Day)',
      'Tuesday Crusade Prayers — Prayers to the Holy Spirit',
    ]) {
      expect(await screen.findByRole('link', { name: label })).toBeTruthy();
    }

    await userEvent.click(mondayLink);
    await screen.findByRole('heading', {
      level: 1,
      name: 'Monday Crusade Prayers — Prayers to our Heavenly Father',
    });
  });

  it('serves Daily and weekday prayers without repeating common litanies on weekdays', async () => {
    renderApp('/resources/daily-crusade-prayers-daily');
    const dailyArticle = (
      await screen.findByRole('heading', {
        level: 1,
        name: 'Daily Prayers (Recited Every Day)',
      })
    ).parentElement;
    expect(dailyArticle).not.toBeNull();

    const nav = await screen.findByRole('navigation', { name: 'Daily Crusade Prayers pages' });
    expect(
      within(nav).getByRole('link', { name: 'Daily Prayers' }).getAttribute('aria-current')
    ).toBe('page');

    const dailyBodyEl = document.querySelector('article.resource-article')!;
    expect(dailyBodyEl.textContent).toContain('Litany Prayer (1)');
    expect(dailyBodyEl.textContent).toContain('Litany Prayer (6)');

    const mondayBtn = within(nav).getByRole('link', { name: 'Monday' });
    await userEvent.click(mondayBtn);

    await screen.findByRole('heading', {
      level: 1,
      name: 'Monday Crusade Prayers — Prayers to our Heavenly Father',
    });
    const mondayBodyEl = document.querySelector('article.resource-article')!;
    expect(mondayBodyEl.textContent).toContain('Crusade Prayer (2) Prayer for Global Rulers');
    expect(mondayBodyEl.textContent).not.toContain('Litany Prayer (1)');
    await waitFor(() => {
      expect(document.querySelector('.resource-day-nav a[aria-current="page"]')?.textContent).toBe(
        'Monday'
      );
    });

    expect(screen.getByRole('link', { name: '← Daily Prayers' }).getAttribute('href')).toBe(
      '/resources/daily-crusade-prayers-daily'
    );
    expect(screen.getByRole('link', { name: 'Tuesday →' }).getAttribute('href')).toBe(
      '/resources/daily-crusade-prayers-tuesday'
    );
  });

  it('shows separate page cards on the original combined resource route', async () => {
    renderApp('/resources/daily-crusade-prayers.68');
    await screen.findByRole('heading', { level: 1, name: 'Daily Crusade Prayers' });
    const cards = await screen.findByRole('navigation', { name: 'Choose a prayer page' });
    expect(within(cards).getAllByRole('link')).toHaveLength(8);
  });
});
