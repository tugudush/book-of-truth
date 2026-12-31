import { resolveBookmarkHref, type BookmarkEntry } from './bookmarks.ts';
import type { PersonalNote } from './personalNotes.ts';
import type { SearchEntry } from './types.ts';
import { withBase } from './paths.ts';

export type SearchScope = 'archive' | 'personal' | 'bookmarks';

export function defaultNoteSection(kind: SearchEntry['kind']): string {
  return kind === 'resource' ? 'Downloads & Resources' : 'Pages';
}

/**
 * Maps personal notes to the shared SearchEntry shape so archive ranking,
 * exact-phrase matching, kind/section filtering, and term highlighting work
 * unchanged offline against browser-local notes.
 */
export function personalNotesToSearchEntries(notes: readonly PersonalNote[]): SearchEntry[] {
  return notes.map((note) => ({
    kind: note.kind,
    slug: note.slug,
    href: resolveBookmarkHref(note, '/'),
    title: note.title,
    date: '',
    section: note.section || defaultNoteSection(note.kind),
    text: note.text,
  }));
}

/** Maps bookmarks that carry a non-empty bookmark note to SearchEntry items. */
export function bookmarkNotesToSearchEntries(bookmarks: readonly BookmarkEntry[]): SearchEntry[] {
  const entries: SearchEntry[] = [];
  for (const bookmark of bookmarks) {
    if (!bookmark.note || !bookmark.note.trim()) continue;
    entries.push({
      kind: bookmark.kind,
      slug: bookmark.slug,
      href: resolveBookmarkHref(bookmark, '/'),
      title: bookmark.title,
      date: bookmark.date ?? '',
      dateIso:
        bookmark.date && /^\d{4}-\d{2}-\d{2}/.test(bookmark.date) ? bookmark.date : undefined,
      section: bookmark.section || defaultNoteSection(bookmark.kind),
      text: bookmark.note,
    });
  }
  return entries;
}

/** Router-relative href for a note result (honours a non-root Vite BASE_URL). */
export function searchEntryRoute(entry: SearchEntry, base = '/'): string {
  const folder = entry.kind === 'resource' ? 'resources' : 'pages';
  return withBase(`${folder}/${encodeURIComponent(entry.slug)}`, base);
}
