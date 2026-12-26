import { withBase } from './paths.ts';

export const BOOKMARKS_STORAGE_KEY = 'bot-bookmarks';
export const BOOKMARKS_CHANGED_EVENT = 'bot:bookmarks-changed';

export type BookmarkKind = 'page' | 'resource';

export interface BookmarkEntry {
  kind: BookmarkKind;
  slug: string;
  title: string;
  href: string;
  section?: string;
  date?: string;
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

function isValidBookmark(value: unknown): value is BookmarkEntry {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  if (item.kind !== 'page' && item.kind !== 'resource') return false;
  if (typeof item.slug !== 'string' || !item.slug.trim()) return false;
  if (typeof item.title !== 'string' || !item.title.trim()) return false;
  if (typeof item.href !== 'string' || !isSafeRelativeHref(item.href)) return false;
  if (typeof item.savedAt !== 'string' || !item.savedAt.trim()) return false;
  if (item.section !== undefined && typeof item.section !== 'string') return false;
  if (item.date !== undefined && typeof item.date !== 'string') return false;
  return true;
}

function compareNewestFirst(a: BookmarkEntry, b: BookmarkEntry): number {
  const aTime = Date.parse(a.savedAt);
  const bTime = Date.parse(b.savedAt);
  if (Number.isNaN(aTime) && Number.isNaN(bTime)) return b.savedAt.localeCompare(a.savedAt);
  if (Number.isNaN(aTime)) return 1;
  if (Number.isNaN(bTime)) return -1;
  return bTime - aTime;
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

  const byKey = new Map<string, BookmarkEntry>();
  for (const candidate of parsed) {
    if (!isValidBookmark(candidate)) continue;
    const key = bookmarkKey(candidate.kind, candidate.slug);
    const existing = byKey.get(key);
    if (!existing || compareNewestFirst(candidate, existing) < 0) {
      const normalized: BookmarkEntry = {
        kind: candidate.kind,
        slug: candidate.slug.trim(),
        title: candidate.title.trim(),
        href: candidate.href,
        savedAt: candidate.savedAt,
        ...(candidate.section ? { section: candidate.section } : {}),
        ...(candidate.date ? { date: candidate.date } : {}),
      };
      byKey.set(key, normalized);
    }
  }

  return Array.from(byKey.values()).sort(compareNewestFirst);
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

  const nextEntry: BookmarkEntry = {
    kind: item.kind,
    slug: item.slug.trim(),
    title: item.title.trim(),
    href: item.href,
    savedAt: now,
    ...(item.section ? { section: item.section } : {}),
    ...(item.date ? { date: item.date } : {}),
  };

  return {
    entries: [nextEntry, ...removeBookmark(entries, item.kind, item.slug)].sort(compareNewestFirst),
    bookmarked: true,
  };
}
