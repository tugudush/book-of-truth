// @vitest-environment jsdom
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SearchPage } from '../../src/app/routes/SearchPage.tsx';
import { clearDataCache } from '../../src/lib/data.ts';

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
  clearDataCache();
  window.history.replaceState(null, '', '/search');
  stubDataFetch();
});

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('SearchPage', () => {
  it('loads the index, searches, shows more, and syncs the URL', async () => {
    render(<SearchPage />);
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

  it('validates the date range and resets filters', async () => {
    render(<SearchPage />);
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
    render(<SearchPage />);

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

    render(<SearchPage />);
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
});
