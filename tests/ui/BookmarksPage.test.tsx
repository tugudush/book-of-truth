// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { BookmarksPage } from '../../src/app/routes/BookmarksPage.tsx';
import { BookmarkButton } from '../../src/components/BookmarkButton.tsx';
import { BookmarksProvider, useBookmarks } from '../../src/providers/BookmarksProvider.tsx';

function HeaderCount() {
  const { entries } = useBookmarks();
  return <span data-testid="count">{entries.length}</span>;
}

function renderBookmarks(ui = <BookmarksPage />) {
  return render(
    <MemoryRouter>
      <BookmarksProvider>
        {ui}
        <HeaderCount />
      </BookmarksProvider>
    </MemoryRouter>
  );
}

afterEach(() => {
  localStorage.clear();
});

describe('Bookmarks', () => {
  it('toggles a bookmark, updates the count, and persists to localStorage', async () => {
    renderBookmarks(
      <BookmarkButton
        kind="page"
        slug="intro"
        title="Introduction"
        href="/pages/intro"
        section="Introduction"
      />
    );

    const button = screen.getByRole('button', { name: 'Bookmark this page' });
    expect(screen.getByTestId('count')).toHaveTextContent('0');

    await userEvent.click(button);
    expect(await screen.findByRole('button', { name: 'Remove bookmark' })).toHaveTextContent(
      'Bookmarked'
    );
    expect(screen.getByTestId('count')).toHaveTextContent('1');
    const stored = JSON.parse(localStorage.getItem('bot-bookmarks') ?? '[]') as Array<{
      slug: string;
    }>;
    expect(stored).toHaveLength(1);
    expect(stored[0].slug).toBe('intro');

    await userEvent.click(screen.getByRole('button', { name: 'Remove bookmark' }));
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('0'));
  });

  it('lists saved bookmarks, removes one, and clears all with confirmation', async () => {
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

    renderBookmarks();
    expect(await screen.findByText('2 bookmarks saved.')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(2);

    await userEvent.click(screen.getByRole('button', { name: 'Remove bookmark for Earthquakes' }));
    expect(await screen.findByText('1 bookmark saved.')).toBeInTheDocument();

    const clear = screen.getByRole('button', { name: 'Clear all' });
    await userEvent.click(clear);
    expect(screen.getByRole('button', { name: 'Confirm clear' })).toBeInTheDocument();
    expect(screen.getByText('1 bookmark saved.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Confirm clear' }));
    expect(await screen.findByText('0 bookmarks saved.')).toBeInTheDocument();
    expect(screen.getByText(/No bookmarks yet/)).toBeInTheDocument();
    expect(localStorage.getItem('bot-bookmarks')).toBeNull();
  });
});
