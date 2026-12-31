// @ts-nocheck -- ported from a node:test JS suite; types are checked in app code
import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  BOOKMARKS_STORAGE_KEY,
  isBookmarked,
  isSafeRelativeHref,
  loadBookmarks,
  parseBookmarkEntry,
  parseBookmarks,
  removeBookmark,
  resolveBookmarkHref,
  saveBookmarks,
  setBookmarkNote,
  toggleBookmark,
} from '../src/lib/bookmarks.ts';

function createMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => {
      store.set(key, String(value));
    },
    removeItem: (key) => {
      store.delete(key);
    },
    snapshot: () => Object.fromEntries(store.entries()),
  };
}

test('toggleBookmark adds, distinguishes page vs resource slugs, and removes bookmarks', () => {
  const page = {
    kind: 'page',
    slug: 'seal-of-the-living-god',
    title: 'Seal of the Living God',
    href: '/pages/seal-of-the-living-god',
    section: 'Crusade Prayers',
    date: '2012-02-20',
  };
  const resource = {
    kind: 'resource',
    slug: 'seal-of-the-living-god',
    title: 'English Seal PDF',
    href: '/resources/seal-of-the-living-god',
    section: 'Downloads & Resources',
  };

  const addedPage = toggleBookmark([], page, '2026-12-27T01:00:00.000Z');
  assert.equal(addedPage.bookmarked, true);
  assert.equal(addedPage.entries.length, 1);
  assert.equal(isBookmarked(addedPage.entries, 'page', page.slug), true);
  assert.equal(isBookmarked(addedPage.entries, 'resource', resource.slug), false);

  const addedBoth = toggleBookmark(addedPage.entries, resource, '2026-12-27T02:00:00.000Z');
  assert.equal(addedBoth.bookmarked, true);
  assert.equal(addedBoth.entries.length, 2);
  assert.equal(addedBoth.entries[0].kind, 'resource');
  assert.equal(addedBoth.entries[1].kind, 'page');

  const removedPage = toggleBookmark(addedBoth.entries, page, '2026-12-27T03:00:00.000Z');
  assert.equal(removedPage.bookmarked, false);
  assert.equal(removedPage.entries.length, 1);
  assert.equal(removedPage.entries[0].kind, 'resource');
  assert.deepEqual(removeBookmark(removedPage.entries, 'resource', resource.slug), []);
});

test('parseBookmarks ignores corrupted data, drops unsafe hrefs, deduplicates, and sorts newest first', () => {
  assert.deepEqual(parseBookmarks(null), []);
  assert.deepEqual(parseBookmarks('{bad json'), []);
  assert.deepEqual(parseBookmarks('{"not":"an array"}'), []);

  const raw = JSON.stringify([
    {
      kind: 'page',
      slug: 'intro',
      title: 'Old Intro',
      href: '/pages/intro',
      savedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      kind: 'page',
      slug: 'intro',
      title: 'New Intro',
      href: '/pages/intro',
      savedAt: '2026-06-01T00:00:00.000Z',
    },
    {
      kind: 'resource',
      slug: 'doc-1',
      title: 'Resource 1',
      href: '/resources/doc-1',
      savedAt: '2026-08-01T00:00:00.000Z',
    },
    {
      kind: 'page',
      slug: 'bad-js',
      title: 'Bad URL',
      href: 'javascript:alert(1)',
      savedAt: '2026-09-01T00:00:00.000Z',
    },
    {
      kind: 'page',
      slug: 'bad-proto',
      title: 'Bad Proto',
      href: '//evil.example/x',
      savedAt: '2026-09-01T00:00:00.000Z',
    },
    {
      kind: 'other',
      slug: 'x',
      title: 'Wrong Kind',
      href: '/pages/x',
      savedAt: '2026-09-01T00:00:00.000Z',
    },
  ]);

  const parsed = parseBookmarks(raw);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].slug, 'doc-1');
  assert.equal(parsed[1].slug, 'intro');
  assert.equal(parsed[1].title, 'New Intro');
  assert.equal(isSafeRelativeHref('/pages/intro'), true);
  assert.equal(isSafeRelativeHref('//example.com'), false);
  assert.equal(isSafeRelativeHref('javascript:alert(1)'), false);
});

test('loadBookmarks, saveBookmarks, and resolveBookmarkHref handle persistence, clearing, and errors', () => {
  const storage = createMemoryStorage();
  const { entries } = toggleBookmark(
    [],
    {
      kind: 'page',
      slug: 'intro',
      title: 'Introduction',
      href: '/pages/intro',
      section: 'Introduction',
    },
    '2026-12-27T00:00:00.000Z'
  );

  assert.equal(saveBookmarks(storage, entries), true);
  assert.ok(storage.snapshot()[BOOKMARKS_STORAGE_KEY]);
  assert.deepEqual(loadBookmarks(storage), entries);

  assert.equal(saveBookmarks(storage, []), true);
  assert.equal(BOOKMARKS_STORAGE_KEY in storage.snapshot(), false);
  assert.deepEqual(loadBookmarks(storage), []);

  assert.equal(resolveBookmarkHref({ kind: 'page', slug: 'intro' }, '/bot/'), '/bot/pages/intro');
  assert.equal(resolveBookmarkHref({ kind: 'resource', slug: 'doc-1' }, '/'), '/resources/doc-1');

  const throwingStorage = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('quota');
    },
    removeItem() {
      throw new Error('blocked');
    },
  };
  assert.deepEqual(loadBookmarks(throwingStorage), []);
  assert.equal(saveBookmarks(throwingStorage, entries), false);
});

test('bookmark notes are validated, trimmed, settable, and clearable', () => {
  const base = [
    {
      kind: 'page',
      slug: 'intro',
      title: 'Introduction',
      href: '/pages/intro',
      note: '  Keep me  ',
      savedAt: '2026-01-01T00:00:00.000Z',
    },
  ];
  assert.deepEqual(parseBookmarks(JSON.stringify(base)), [
    {
      kind: 'page',
      slug: 'intro',
      title: base[0].title,
      href: '/pages/intro',
      note: 'Keep me',
      savedAt: '2026-01-01T00:00:00.000Z',
    },
  ]);

  assert.equal(parseBookmarkEntry({ ...base[0], note: 42 }), null);
  assert.equal(parseBookmarkEntry({ ...base[0], note: 'x'.repeat(2001) }), null);
  const blankNote = parseBookmarkEntry({ ...base[0], note: '   ' });
  assert.equal('note' in blankNote, false);

  const updated = setBookmarkNote(
    base.map(parseBookmarkEntry),
    'page',
    'intro',
    '  New reflection  '
  );
  assert.equal(updated[0].note, 'New reflection');
  assert.equal(updated[0].savedAt, base[0].savedAt);

  const cleared = setBookmarkNote(updated, 'page', 'intro', '');
  assert.equal('note' in cleared[0], false);
  const unchanged = setBookmarkNote(cleared, 'page', 'intro', 'a'.repeat(2001));
  assert.equal(unchanged, cleared);
});
