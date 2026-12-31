import { describe, expect, it } from 'vitest';
import type { StorageLike } from '../src/lib/bookmarks.ts';
import {
  MAX_PERSONAL_NOTE_LENGTH,
  PERSONAL_NOTES_STORAGE_KEY,
  getPersonalNote,
  loadPersonalNotes,
  parsePersonalNote,
  parsePersonalNotes,
  removePersonalNote,
  savePersonalNotes,
  upsertPersonalNote,
} from '../src/lib/personalNotes.ts';

function memoryStorage(initial: Record<string, string> = {}): StorageLike {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (key) => (store.has(key) ? store.get(key)! : null),
    setItem: (key, value) => {
      store.set(key, String(value));
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

const input = {
  kind: 'page' as const,
  slug: 'intro',
  title: 'Introduction',
  href: '/pages/intro',
  section: 'Introduction',
  text: '  First reflection.  ',
};

describe('personal notes core', () => {
  it('upserts one note per page, preserves createdAt and bumps updatedAt, and rejects empty/long text', () => {
    const first = upsertPersonalNote([], input, '2026-12-30T10:00:00.000Z');
    expect(first).toHaveLength(1);
    expect(first[0].id).toBe('page:intro');
    expect(first[0].text).toBe('First reflection.');
    expect(first[0].createdAt).toBe('2026-12-30T10:00:00.000Z');

    const second = upsertPersonalNote(
      first,
      { ...input, text: 'Updated reflection' },
      '2026-12-31T10:00:00.000Z'
    );
    expect(second).toHaveLength(1);
    expect(second[0].text).toBe('Updated reflection');
    expect(second[0].createdAt).toBe('2026-12-30T10:00:00.000Z');
    expect(second[0].updatedAt).toBe('2026-12-31T10:00:00.000Z');

    const resource = upsertPersonalNote(
      second,
      {
        kind: 'resource',
        slug: 'intro',
        title: 'Intro PDF',
        href: '/resources/intro',
        text: 'Resource note',
      },
      '2027-01-01T10:00:00.000Z'
    );
    expect(resource).toHaveLength(2);
    expect(getPersonalNote(resource, 'resource', 'intro')?.text).toBe('Resource note');
    expect(getPersonalNote(resource, 'page', 'intro')?.text).toBe('Updated reflection');

    expect(upsertPersonalNote(resource, { ...input, text: '   ' })).toHaveLength(2);
    expect(
      upsertPersonalNote(resource, {
        ...input,
        text: 'a'.repeat(MAX_PERSONAL_NOTE_LENGTH + 1),
      })
    ).toHaveLength(2);

    expect(removePersonalNote(resource, 'page:intro')).toHaveLength(1);
    expect(removePersonalNote(resource, 'page:intro')[0].kind).toBe('resource');
  });

  it('validates, dedupes by id, and sorts newest updated first when parsing', () => {
    const older = {
      kind: 'page',
      slug: 'a',
      title: 'A',
      href: '/pages/a',
      text: 'Old A',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const newerA = {
      ...older,
      id: 'hacked-id',
      text: 'New A',
      updatedAt: '2026-03-01T00:00:00.000Z',
    };
    const other = {
      ...older,
      slug: 'b',
      title: 'B',
      text: 'B note',
      updatedAt: '2026-02-01T00:00:00.000Z',
    };
    const badHref = { ...other, slug: 'evil', href: 'javascript:alert(1)' };

    const parsed = parsePersonalNotes(
      JSON.stringify([older, newerA, other, badHref, { garbage: true }])
    );
    expect(parsed.map((n) => n.id)).toEqual(['page:a', 'page:b']);
    expect(parsed[0].text).toBe('New A');
    expect(parsed[0].id).toBe('page:a');

    expect(parsePersonalNote({ ...older, text: '   ' })).toBeNull();
    expect(parsePersonalNotes('not json')).toEqual([]);
    expect(parsePersonalNotes('{}')).toEqual([]);
    expect(parsePersonalNotes(null)).toEqual([]);
  });

  it('persists to localStorage-like storage and handles storage errors', () => {
    const storage = memoryStorage();
    const notes = upsertPersonalNote([], input);
    expect(savePersonalNotes(storage, notes)).toBe(true);
    expect(storage.getItem(PERSONAL_NOTES_STORAGE_KEY)).not.toBeNull();
    expect(loadPersonalNotes(storage)).toEqual(notes);

    expect(savePersonalNotes(storage, [])).toBe(true);
    expect(storage.getItem(PERSONAL_NOTES_STORAGE_KEY)).toBeNull();

    const throwing: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadPersonalNotes(throwing)).toEqual([]);
    expect(savePersonalNotes(throwing, notes)).toBe(false);
  });
});
