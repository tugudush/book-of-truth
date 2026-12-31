import { describe, expect, it } from 'vitest';
import type { BookmarkEntry } from '../src/lib/bookmarks.ts';
import {
  bookmarkNotesToSearchEntries,
  personalNotesToSearchEntries,
  searchEntryRoute,
} from '../src/lib/notesSearch.ts';
import type { PersonalNote } from '../src/lib/personalNotes.ts';
import { searchEntries } from '../src/lib/search.ts';

const personal: PersonalNote[] = [
  {
    id: 'page:moonlight-lily',
    kind: 'page',
    slug: 'moonlight-lily',
    title: 'Message on the Moon',
    href: '/pages/moonlight-lily',
    section: 'Volume III',
    text: 'My private reflection about pomegranate orchards.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  },
];

const bookmarks: BookmarkEntry[] = [
  {
    kind: 'resource',
    slug: 'prayer.sheep',
    title: 'Shepherd Resource',
    href: '/resources/prayer.sheep',
    note: 'Bookmark reminder about Shepherd training.',
    savedAt: '2026-02-01T00:00:00.000Z',
    date: '2012-01-05',
  },
  {
    kind: 'page',
    slug: 'no-note',
    title: 'Bookmark without note',
    href: '/pages/no-note',
    savedAt: '2026-02-02T00:00:00.000Z',
  },
];

describe('notes search adapters', () => {
  it('maps personal notes into searchable entries and searches note text or title', () => {
    const entries = personalNotesToSearchEntries(personal);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      kind: 'page',
      slug: 'moonlight-lily',
      section: 'Volume III',
      text: 'My private reflection about pomegranate orchards.',
    });

    expect(searchEntries(entries, 'pomegranate orchards').hits).toHaveLength(1);
    expect(searchEntries(entries, 'moon', { exactPhrase: true }).hits).toHaveLength(1);
    expect(searchEntries(entries, 'crusade warning from volume').hits).toHaveLength(0);
  });

  it('maps only bookmarks with non-empty notes and derives safe internal links', () => {
    const entries = bookmarkNotesToSearchEntries(bookmarks);
    expect(entries).toHaveLength(1);
    expect(entries[0].text).toBe('Bookmark reminder about Shepherd training.');
    expect(entries[0].dateIso).toBe('2012-01-05');

    expect(searchEntryRoute(entries[0], '/')).toBe('/resources/prayer.sheep');
    expect(searchEntryRoute(entries[0], '/bot/')).toBe('/bot/resources/prayer.sheep');
    expect(searchEntryRoute(personalNotesToSearchEntries(personal)[0], '/')).toBe(
      '/pages/moonlight-lily'
    );
  });
});
