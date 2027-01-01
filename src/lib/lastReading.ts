import {
  isSafeRelativeHref,
  resolveBookmarkHref,
  type BookmarkKind,
  type StorageLike,
} from './bookmarks.ts';

export const LAST_READING_STORAGE_KEY = 'bot-last-reading';
export const LAST_READING_CHANGED_EVENT = 'bot:last-reading-changed';

export interface LastReadingEntry {
  kind: BookmarkKind;
  slug: string;
  title: string;
  href: string;
  section?: string;
  date?: string;
  number?: number | null;
  savedAt: string;
}

export type LastReadingInput = Omit<LastReadingEntry, 'savedAt'>;

export function resolveLastReadingHref(
  entry: Pick<LastReadingEntry, 'kind' | 'slug'>,
  base = '/'
): string {
  return resolveBookmarkHref(entry, base);
}

export function sameReadingPosition(a: LastReadingEntry | null, b: LastReadingInput): boolean {
  return (
    a !== null &&
    a.kind === b.kind &&
    a.slug === b.slug &&
    a.title === b.title &&
    a.href === b.href &&
    (a.section ?? undefined) === (b.section ?? undefined) &&
    (a.date ?? undefined) === (b.date ?? undefined) &&
    (a.number ?? null) === (b.number ?? null)
  );
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

export function parseLastReading(raw: string | null): LastReadingEntry | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const item = parsed as Record<string, unknown>;
  if (item.kind !== 'page' && item.kind !== 'resource') return null;
  if (typeof item.slug !== 'string' || !item.slug.trim()) return null;
  if (typeof item.title !== 'string' || !item.title.trim()) return null;
  if (typeof item.href !== 'string' || !isSafeRelativeHref(item.href)) return null;
  if (typeof item.savedAt !== 'string' || Number.isNaN(Date.parse(item.savedAt))) return null;
  if (item.section !== undefined && typeof item.section !== 'string') return null;
  if (item.date !== undefined && typeof item.date !== 'string') return null;
  if (item.number !== undefined && item.number !== null && !isPositiveInt(item.number)) return null;

  return {
    kind: item.kind,
    slug: item.slug.trim(),
    title: item.title.trim(),
    href: item.href,
    savedAt: item.savedAt,
    ...(typeof item.section === 'string' && item.section ? { section: item.section } : {}),
    ...(typeof item.date === 'string' && item.date ? { date: item.date } : {}),
    ...(item.number !== undefined ? { number: item.number } : {}),
  };
}

export function loadLastReading(storage: StorageLike | null | undefined): LastReadingEntry | null {
  if (!storage) return null;
  try {
    return parseLastReading(storage.getItem(LAST_READING_STORAGE_KEY));
  } catch {
    return null;
  }
}

export type StoredLastReadingRead =
  | { ok: true; value: LastReadingEntry | null }
  | { ok: false; reason: 'unavailable' | 'corrupt' };

export function readLastReadingStorage(
  storage: StorageLike | null | undefined
): StoredLastReadingRead {
  if (!storage) return { ok: false, reason: 'unavailable' };
  let raw: string | null;
  try {
    raw = storage.getItem(LAST_READING_STORAGE_KEY);
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
  if (raw === null || raw.trim() === '') return { ok: true, value: null };
  const entry = parseLastReading(raw);
  return entry ? { ok: true, value: entry } : { ok: false, reason: 'corrupt' };
}

export function saveLastReading(
  storage: StorageLike | null | undefined,
  entry: LastReadingEntry
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(LAST_READING_STORAGE_KEY, JSON.stringify(entry));
    return true;
  } catch {
    return false;
  }
}

export function clearLastReading(storage: StorageLike | null | undefined): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(LAST_READING_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
