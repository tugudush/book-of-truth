// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { BookmarksPage } from '../../src/app/routes/BookmarksPage.tsx';
import { NotesPage } from '../../src/app/routes/NotesPage.tsx';
import { PersonalNoteSection } from '../../src/components/PersonalNoteSection.tsx';
import { BookmarksProvider } from '../../src/providers/BookmarksProvider.tsx';

afterEach(() => {
  localStorage.clear();
});

function seedBookmarks() {
  localStorage.setItem(
    'bot-bookmarks',
    JSON.stringify([
      {
        kind: 'page',
        slug: 'm1',
        title: 'First Message',
        href: '/pages/m1',
        section: 'Volume I',
        savedAt: '2026-01-02T00:00:00.000Z',
      },
      {
        kind: 'resource',
        slug: 'pdf-1',
        title: 'Prayer Guide PDF',
        href: '/resources/pdf-1',
        note: 'Print for the group',
        savedAt: '2026-01-01T00:00:00.000Z',
      },
    ])
  );
}

function bookmarkItem(title: string): HTMLElement {
  const article = screen.getByRole('heading', { name: title }).closest('.bookmark-item');
  if (!(article instanceof HTMLElement)) throw new Error(`Bookmark card not found for ${title}`);
  return article;
}

describe('BookmarksPage bookmark notes and filters', () => {
  it('adds, edits, and cancels bookmark notes, and searches and filters the list', async () => {
    seedBookmarks();
    render(
      <MemoryRouter>
        <BookmarksProvider>
          <BookmarksPage />
        </BookmarksProvider>
      </MemoryRouter>
    );

    expect(screen.getByText('Print for the group')).toBeInTheDocument();

    const firstCard = bookmarkItem('First Message');
    await userEvent.click(within(firstCard).getByRole('button', { name: 'Add note' }));
    const noteInput = within(bookmarkItem('First Message')).getByLabelText(
      'Note for First Message'
    );
    await userEvent.type(noteInput, 'Read on Sunday');
    await userEvent.click(
      within(bookmarkItem('First Message')).getByRole('button', { name: 'Save note' })
    );

    expect(within(bookmarkItem('First Message')).getByText('Read on Sunday')).toBeInTheDocument();
    const stored = JSON.parse(localStorage.getItem('bot-bookmarks')!) as Array<{
      slug: string;
      note?: string;
    }>;
    expect(stored.find((entry) => entry.slug === 'm1')?.note).toBe('Read on Sunday');

    // Escape cancels an edit without saving.
    await userEvent.click(
      within(bookmarkItem('First Message')).getByRole('button', { name: 'Edit note' })
    );
    const editInput = within(bookmarkItem('First Message')).getByLabelText(
      'Note for First Message'
    );
    await userEvent.clear(editInput);
    await userEvent.type(editInput, 'Should not be saved');
    await userEvent.keyboard('{Escape}');
    expect(within(bookmarkItem('First Message')).queryByRole('textbox')).toBeNull();
    expect(within(bookmarkItem('First Message')).getByText('Read on Sunday')).toBeInTheDocument();

    // Search matches note content.
    await userEvent.type(screen.getByLabelText('Search bookmarks'), 'Print');
    expect(screen.queryByRole('heading', { name: 'First Message' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Prayer Guide PDF' })).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Search bookmarks'));

    // Filter by bookmark kind.
    await userEvent.click(screen.getByRole('button', { name: 'Resources (1)' }));
    expect(screen.queryByRole('heading', { name: 'First Message' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Messages (1)' }));
    expect(screen.queryByRole('heading', { name: 'Prayer Guide PDF' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'First Message' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'All (2)' }));
    expect(screen.getByRole('heading', { name: 'Prayer Guide PDF' })).toBeInTheDocument();
  });
});

describe('Personal notes pages and section', () => {
  it('saves and edits a page personal note and syncs NotesPage and storage', async () => {
    render(
      <MemoryRouter>
        <>
          <PersonalNoteSection
            kind="page"
            slug="m-call-1"
            title="Message One"
            href="/pages/m-call-1"
            section="Volume I"
          />
          <NotesPage />
        </>
      </MemoryRouter>
    );

    const region = screen.getByRole('region', { name: 'Personal note' });
    await userEvent.click(within(region).getByRole('button', { name: 'Add personal note' }));
    expect(within(region).getByRole('button', { name: 'Save note' })).toBeDisabled();

    const textarea = within(region).getByLabelText('Personal note text');
    await userEvent.type(textarea, 'First line of my reflection.');
    await userEvent.click(within(region).getByRole('button', { name: 'Save note' }));

    expect(within(region).getByText('First line of my reflection.')).toBeInTheDocument();
    expect(await screen.findByText('1 personal note saved on this device.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Message One' })).toBeInTheDocument();
    expect(localStorage.getItem('bot-personal-notes')).toContain('First line of my reflection.');

    const noteCard = screen.getByRole('heading', { name: 'Message One' }).closest('article')!;
    await userEvent.click(within(noteCard).getByRole('button', { name: 'Edit' }));
    const editBox = document.getElementById('note-page:m-call-1') as HTMLTextAreaElement;
    await userEvent.clear(editBox);
    await userEvent.type(editBox, 'Revised reflection');
    await userEvent.click(within(noteCard).getByRole('button', { name: 'Save note' }));

    expect(within(noteCard).getByText('Revised reflection')).toBeInTheDocument();
    expect(within(region).getByText('Revised reflection')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Delete note for Message One' }));
    expect(localStorage.getItem('bot-personal-notes')).toBeNull();
    expect(screen.getByText('0 personal notes saved on this device.')).toBeInTheDocument();
    expect(within(region).getByText('No personal note on this page yet.')).toBeInTheDocument();
  });
});
