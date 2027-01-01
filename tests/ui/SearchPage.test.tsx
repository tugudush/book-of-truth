// @vitest-environment jsdom
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SearchPage } from '../../src/app/routes/SearchPage.tsx';
import { clearDataCache } from '../../src/lib/data.ts';
import { BookmarksProvider } from '../../src/providers/BookmarksProvider.tsx';

function renderSearch() {
  return render(
    <MemoryRouter initialEntries={[window.location.pathname + window.location.search]}>
      <BookmarksProvider>
        <SearchPage />
      </BookmarksProvider>
    </MemoryRouter>
  );
}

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

beforeEach(() => {
  localStorage.clear();
  clearDataCache();
  window.history.replaceState(null, '', '/search');
  stubDataFetch();
});

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('SearchPage', () => {
  it('loads the index, searches, shows more, and syncs the URL', async () => {
    renderSearch();
    expect(await screen.findByText('1571 pages indexed.')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Search titles and text'), 'mercy');
    expect(
      await screen.findByText('Showing 50 of 725 results', {}, { timeout: 2000 })
    ).toBeInTheDocument();
    expect(document.querySelectorAll('.result')).toHaveLength(50);
    expect(window.location.search).toContain('q=mercy');

    await userEvent.click(screen.getByRole('button', { name: /Show more results/ }));
    expect(screen.getByText('Showing 100 of 725 results')).toBeInTheDocument();
    expect(document.querySelectorAll('.result')).toHaveLength(100);

    await userEvent.click(screen.getByLabelText('Exact phrase'));
    expect(await screen.findByText('Showing 50 of 725 results for “mercy”')).toBeInTheDocument();
    expect(window.location.search).toContain('exact=1');
  });

  it('offers both direct PDF download and resource page links for direct-PDF entries', async () => {
    const index = JSON.parse(
      readFileSync(path.join(process.cwd(), 'public', 'data', 'resources', 'index.json'), 'utf8')
    ) as {
      categories: Array<{
        items: Array<{ title: string; slug: string; directDownload: boolean }>;
      }>;
    };
    const direct = index.categories
      .flatMap((category) => category.items)
      .find((item) => item.directDownload)!;

    window.history.replaceState(
      null,
      '',
      `/search?type=resource&exact=1&q=${encodeURIComponent(direct.title)}`
    );
    renderSearch();
    const directHeading = (await screen.findByRole('heading', {
      level: 3,
      name: direct.title,
    })) as HTMLElement;
    expect(directHeading).toBeDefined();
    const card = directHeading.closest('.result') as HTMLElement;
    const downloadLink = card.querySelector('h3 a[download]') as HTMLAnchorElement;
    expect(downloadLink).toHaveAttribute('href', expect.stringContaining('/files/'));
    expect(
      Array.from(card.querySelectorAll('p.meta a')).find(
        (el) => el.textContent === 'Open resource page'
      )
    ).toHaveAttribute('href', `/resources/${direct.slug}`);
  });

  it('validates the date range and resets filters', async () => {
    renderSearch();
    await screen.findByText('1571 pages indexed.');

    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2020-01-01' } });
    fireEvent.change(screen.getByLabelText('To date'), { target: { value: '2010-01-01' } });

    expect(
      await screen.findByText('Start date must be on or before end date.')
    ).toBeInTheDocument();
    expect(screen.getByText('Fix the date range to see results.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() =>
      expect(
        screen.queryByText('Start date must be on or before end date.')
      ).not.toBeInTheDocument()
    );
    expect(screen.getByText('1571 pages indexed.')).toBeInTheDocument();
  });

  it('reports invalid URL filters once the index is loaded', async () => {
    window.history.replaceState(
      null,
      '',
      '/search?type=bogus&from=nope&section=not-a-section&q=mercy'
    );
    renderSearch();

    const notice = await screen.findByText(
      /The content type filter in the URL was invalid and was ignored\./,
      {},
      { timeout: 2000 }
    );
    expect(notice.textContent).toContain(
      'The start date filter in the URL was invalid and was ignored.'
    );
    expect(notice.textContent).toContain(
      'The section filter in the URL was invalid or unavailable and was ignored.'
    );
  });

  it('shows an error with retry when the index fails to load', async () => {
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('nope', { status: 500 }));

    renderSearch();
    expect(await screen.findByText('Could not load the search index.')).toBeInTheDocument();
    expect(
      screen.getByText('Search is unavailable because the index could not be loaded.')
    ).toBeInTheDocument();

    vi.restoreAllMocks();
    stubDataFetch();
    clearDataCache();
    await userEvent.click(screen.getByRole('button', { name: 'Retry loading search index' }));
    expect(
      await screen.findByText('1571 pages indexed.', {}, { timeout: 2000 })
    ).toBeInTheDocument();
  });

  it('searches personal notes and bookmark notes locally without fetching the archive index', async () => {
    localStorage.setItem(
      'bot-personal-notes',
      JSON.stringify([
        {
          kind: 'page',
          slug: 'm-sheep-77',
          title: 'Message about the Harvest',
          href: '/pages/m-sheep-77',
          section: 'Volume I',
          text: 'My zeppelinonia reflection from group study.',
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
          slug: 'm-sheep-77',
          title: 'Message about the Harvest',
          href: '/pages/m-sheep-77',
          note: 'Bookmark reminder about plowguard readings.',
          savedAt: '2027-01-01T00:00:00.000Z',
        },
      ])
    );

    window.history.replaceState(null, '', '/search?scope=personal');
    renderSearch();

    expect(
      await screen.findByText('Searching 1 personal note stored in this browser.')
    ).toBeInTheDocument();
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('From date')).toBeNull();

    await userEvent.type(
      screen.getByLabelText('Search personal notes and page titles'),
      'zeppelinonia'
    );
    expect(await screen.findByText('1 result')).toBeInTheDocument();
    expect(document.querySelector('.note-source-label')).toHaveTextContent('Personal note');
    expect(screen.getByRole('link', { name: 'Message about the Harvest' })).toHaveAttribute(
      'href',
      '/pages/m-sheep-77'
    );
    expect(window.location.search).toContain('scope=personal');

    // Personal note text is not indexed in the Bookmark notes scope (query stays applied).
    await userEvent.click(screen.getByRole('button', { name: 'Bookmark notes' }));
    expect(await screen.findByText('No results found.')).toBeInTheDocument();

    const noteInput = screen.getByLabelText('Search bookmark notes and page titles');
    await userEvent.clear(noteInput);
    await userEvent.type(noteInput, 'plowguard');
    expect(await screen.findByText('1 result')).toBeInTheDocument();
    expect(
      screen.getByText(
        (_, el) =>
          el?.tagName === 'P' && el.textContent === 'Bookmark reminder about plowguard readings.'
      )
    ).toBeInTheDocument();
    expect(globalThis.fetch).not.toHaveBeenCalled();

    // Switching to Archive for the first time triggers the archive index load.
    await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
    expect(await screen.findByText('No results found.')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Search titles and text'));
    expect(
      await screen.findByText('1571 pages indexed.', {}, { timeout: 2000 })
    ).toBeInTheDocument();
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });
});
