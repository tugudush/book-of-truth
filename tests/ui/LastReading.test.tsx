// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HomePage } from '../../src/app/routes/HomePage.tsx';
import { MessagePage } from '../../src/app/routes/MessagePage.tsx';
import { ResourcePage } from '../../src/app/routes/ResourcePage.tsx';
import { clearDataCache } from '../../src/lib/data.ts';
import { LAST_READING_STORAGE_KEY } from '../../src/lib/lastReading.ts';
import { ArchiveProvider } from '../../src/providers/ArchiveProvider.tsx';
import { BookmarksProvider } from '../../src/providers/BookmarksProvider.tsx';
import { SpeechProvider } from '../../src/providers/SpeechProvider.tsx';
import { installFakeSpeech, removeFakeSpeech } from './speechStub.ts';

const PAGE_SLUG = 'first-message-from-our-saviour-jesus-christ';
const RESOURCE_SLUG = '10-commandments.58';

function stubDataFetch(): void {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const rel = url.replace(/^\/data\//, '');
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
            <Link to="/">Test Home</Link>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/pages/:slug" element={<MessagePage />} />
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

describe('last reading position UI', () => {
  it('shows Start reading on a fresh HomePage pointing to the introduction', async () => {
    renderApp('/');
    const card = await screen.findByRole('complementary', { name: 'Reading position' });
    expect(within(card).getByText('Start reading')).toBeInTheDocument();
    expect(
      within(card).getByRole('heading', { name: 'Book of Truth: Introduction' })
    ).toBeInTheDocument();
    expect(
      within(card).getByRole('link', { name: 'Start with the Introduction →' })
    ).toHaveAttribute('href', '/pages/intro');
  });

  it('records opened messages and resumes them from HomePage after SPA navigation', async () => {
    renderApp(`/pages/${PAGE_SLUG}`);
    await screen.findByRole('heading', {
      level: 1,
      name: 'First Message Received From Our Saviour Jesus Christ',
    });

    await waitFor(() => {
      expect(localStorage.getItem(LAST_READING_STORAGE_KEY)).toContain(PAGE_SLUG);
    });
    const stored = JSON.parse(localStorage.getItem(LAST_READING_STORAGE_KEY)!);
    expect(stored.kind).toBe('page');
    expect(stored.number).toBe(2);
    expect(stored.section).toContain('Book of Truth Volume I');

    await userEvent.click(screen.getByRole('link', { name: 'Test Home' }));

    const card = await screen.findByRole('complementary', { name: 'Reading position' });
    expect(within(card).getByText('Continue reading')).toBeInTheDocument();
    expect(within(card).getByRole('heading', { level: 2 })).toHaveTextContent(
      'First Message Received From Our Saviour Jesus Christ'
    );
    expect(within(card).getByRole('link', { name: 'Continue reading →' })).toHaveAttribute(
      'href',
      `/pages/${PAGE_SLUG}`
    );
  });

  it('does not overwrite the saved position for unknown page slugs, and tracks resources', async () => {
    localStorage.setItem(
      LAST_READING_STORAGE_KEY,
      JSON.stringify({
        kind: 'page',
        slug: 'deleted-slug',
        title: 'Old Deleted Message',
        href: '/pages/deleted-slug',
        savedAt: '2026-01-01T00:00:00.000Z',
      })
    );
    renderApp('/pages/does-not-exist');
    await screen.findByRole('heading', { level: 1, name: 'Page not found' });
    expect(JSON.parse(localStorage.getItem(LAST_READING_STORAGE_KEY)!).slug).toBe('deleted-slug');

    await userEvent.click(screen.getByRole('link', { name: 'Test Home' }));
    const fallbackCard = await screen.findByRole('complementary', { name: 'Reading position' });
    expect(within(fallbackCard).getByText('Start reading')).toBeInTheDocument();
    expect(within(fallbackCard).getByRole('heading', { level: 2 })).toHaveTextContent(
      'Book of Truth: Introduction'
    );
  });

  it('records loaded resources and resumes them from HomePage', async () => {
    renderApp(`/resources/${RESOURCE_SLUG}`);
    await waitFor(() => {
      const entry = JSON.parse(localStorage.getItem(LAST_READING_STORAGE_KEY)!);
      expect(entry.kind).toBe('resource');
      expect(entry.slug).toBe(RESOURCE_SLUG);
    });

    await userEvent.click(screen.getByRole('link', { name: 'Test Home' }));
    const card = await screen.findByRole('complementary', { name: 'Reading position' });
    await waitFor(() => {
      expect(within(card).getByRole('link', { name: 'Continue reading →' })).toHaveAttribute(
        'href',
        `/resources/${RESOURCE_SLUG}`
      );
    });
  });
});
