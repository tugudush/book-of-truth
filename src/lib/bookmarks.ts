import { withBase } from './paths.ts';

export const BOOKMARKS_STORAGE_KEY = 'bot-bookmarks';
export const BOOKMARKS_CHANGED_EVENT = 'bot:bookmarks-changed';
export const MAX_BOOKMARK_NOTE_LENGTH = 2000;

export type BookmarkKind = 'page' | 'resource';

export interface BookmarkEntry {
  kind: BookmarkKind;
  slug: string;
  title: string;
  href: string;
  section?: string;
  date?: string;
  note?: string;
  savedAt: string;
}

export type BookmarkInput = Omit<BookmarkEntry, 'savedAt'>;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function bookmarkKey(kind: BookmarkKind, slug: string): string {
  return `${kind}:${slug}`;
}

export function isSafeRelativeHref(href: string): boolean {
  return href.startsWith('/') && !href.startsWith('//') && !/[\r\n]/.test(href);
}

export function resolveBookmarkHref(
  entry: Pick<BookmarkEntry, 'kind' | 'slug'>,
  base = '/'
): string {
  const prefix = entry.kind === 'resource' ? 'resources' : 'pages';
  return withBase(`${prefix}/${entry.slug}`, base);
}

function normalizeNote(value: unknown): { ok: boolean; note?: string } {
  if (value === undefined) return { ok: true };
  if (typeof value !== 'string') return { ok: false };
  const text = value.trim();
  if (text.length > MAX_BOOKMARK_NOTE_LENGTH) return { ok: false };
  return text ? { ok: true, note: text } : { ok: true };
}

export function parseBookmarkEntry(value: unknown): BookmarkEntry | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  if (item.kind !== 'page' && item.kind !== 'resource') return null;
  if (typeof item.slug !== 'string' || !item.slug.trim()) return null;
  if (typeof item.title !== 'string' || !item.title.trim()) return null;
  if (typeof item.href !== 'string' || !isSafeRelativeHref(item.href)) return null;
  if (typeof item.savedAt !== 'string' || !item.savedAt.trim()) return null;
  if (item.section !== undefined && typeof item.section !== 'string') return null;
  if (item.date !== undefined && typeof item.date !== 'string') return null;
  const noteResult = normalizeNote(item.note);
  if (!noteResult.ok) return null;
  return {
    kind: item.kind,
    slug: item.slug.trim(),
    title: item.title.trim(),
    href: item.href,
    savedAt: item.savedAt,
    ...(typeof item.section === 'string' && item.section ? { section: item.section } : {}),
    ...(typeof item.date === 'string' && item.date ? { date: item.date } : {}),
    ...(noteResult.note ? { note: noteResult.note } : {}),
  };
}

function compareNewestFirst(a: BookmarkEntry, b: BookmarkEntry): number {
  const aTime = Date.parse(a.savedAt);
  const bTime = Date.parse(b.savedAt);
  if (Number.isNaN(aTime) && Number.isNaN(bTime)) return b.savedAt.localeCompare(a.savedAt);
  if (Number.isNaN(aTime)) return 1;
  if (Number.isNaN(bTime)) return -1;
  return bTime - aTime;
}

export type StorageReadResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: 'unavailable' | 'corrupt' };

function normalizeBookmarks(items: unknown[]): BookmarkEntry[] {
  const byKey = new Map<string, BookmarkEntry>();
  for (const candidate of items) {
    const entry = parseBookmarkEntry(candidate);
    if (!entry) continue;
    const key = bookmarkKey(entry.kind, entry.slug);
    const existing = byKey.get(key);
    if (!existing || compareNewestFirst(entry, existing) < 0) {
      byKey.set(key, entry);
    }
  }
  return Array.from(byKey.values()).sort(compareNewestFirst);
}

export function parseBookmarks(raw: string | null): BookmarkEntry[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return normalizeBookmarks(parsed);
}

/**
 * Unlike loadBookmarks (which degrades to [] on read failures), this returns
 * whether the stored list could actually be read. Use before merging or
 * exporting so unreadable data is never treated as an empty list and overwritten.
 */
export function readBookmarksStorage(
  storage: StorageLike | null | undefined
): StorageReadResult<BookmarkEntry[]> {
  if (!storage) return { ok: false, reason: 'unavailable' };
  let raw: string | null;
  try {
    raw = storage.getItem(BOOKMARKS_STORAGE_KEY);
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
  if (raw === null || raw.trim() === '') return { ok: true, value: [] };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return { ok: false, reason: 'corrupt' };
    return { ok: true, value: normalizeBookmarks(parsed) };
  } catch {
    return { ok: false, reason: 'corrupt' };
  }
}

export function loadBookmarks(storage: StorageLike | null | undefined): BookmarkEntry[] {
  if (!storage) return [];
  try {
    return parseBookmarks(storage.getItem(BOOKMARKS_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function saveBookmarks(
  storage: StorageLike | null | undefined,
  entries: BookmarkEntry[]
): boolean {
  if (!storage) return false;
  try {
    if (entries.length === 0) {
      storage.removeItem(BOOKMARKS_STORAGE_KEY);
    } else {
      storage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(entries));
    }
    return true;
  } catch {
    return false;
  }
}

export function isBookmarked(entries: BookmarkEntry[], kind: BookmarkKind, slug: string): boolean {
  const key = bookmarkKey(kind, slug);
  return entries.some((entry) => bookmarkKey(entry.kind, entry.slug) === key);
}

export function removeBookmark(
  entries: BookmarkEntry[],
  kind: BookmarkKind,
  slug: string
): BookmarkEntry[] {
  const key = bookmarkKey(kind, slug);
  return entries.filter((entry) => bookmarkKey(entry.kind, entry.slug) !== key);
}

export function toggleBookmark(
  entries: BookmarkEntry[],
  item: BookmarkInput,
  now = new Date().toISOString()
): { entries: BookmarkEntry[]; bookmarked: boolean } {
  if (isBookmarked(entries, item.kind, item.slug)) {
    return {
      entries: removeBookmark(entries, item.kind, item.slug),
      bookmarked: false,
    };
  }

  const noteResult = normalizeNote(item.note);
  const nextEntry: BookmarkEntry = {
    kind: item.kind,
    slug: item.slug.trim(),
    title: item.title.trim(),
    href: item.href,
    savedAt: now,
    ...(item.section ? { section: item.section } : {}),
    ...(item.date ? { date: item.date } : {}),
    ...(noteResult.note ? { note: noteResult.note } : {}),
  };

  return {
    entries: [nextEntry, ...removeBookmark(entries, item.kind, item.slug)].sort(compareNewestFirst),
    bookmarked: true,
  };
}

/**
 * Sets (or clears, when text is blank) the note attached to a bookmark.
 * Returns the input list unchanged when the bookmark is missing or text is too long.
 */
export function setBookmarkNote(
  entries: BookmarkEntry[],
  kind: BookmarkKind,
  slug: string,
  note: string
): BookmarkEntry[] {
  const key = bookmarkKey(kind, slug);
  const trimmed = note.trim();
  if (trimmed.length > MAX_BOOKMARK_NOTE_LENGTH) return entries;
  return entries.map((entry) => {
    if (bookmarkKey(entry.kind, entry.slug) !== key) return entry;
    const copy: BookmarkEntry = { ...entry };
    if (trimmed) copy.note = trimmed;
    else delete copy.note;
    return copy;
  });
}
