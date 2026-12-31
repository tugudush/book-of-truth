import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import {
  clearBookmarkEntries,
  getBookmarksServerSnapshot,
  getBookmarksSnapshot,
  removeBookmarkEntry,
  setBookmarkNoteEntry,
  subscribeBookmarks,
  toggleBookmarkEntry,
} from '../lib/bookmarkStore.ts';
import {
  isBookmarked as checkBookmarked,
  type BookmarkEntry,
  type BookmarkInput,
} from '../lib/bookmarks.ts';

interface BookmarksContextValue {
  entries: BookmarkEntry[];
  isBookmarked: (kind: BookmarkInput['kind'], slug: string) => boolean;
  toggle: (input: BookmarkInput) => boolean;
  remove: (kind: BookmarkInput['kind'], slug: string) => boolean;
  setNote: (kind: BookmarkInput['kind'], slug: string, note: string) => boolean;
  clear: () => boolean;
}

const BookmarksContext = createContext<BookmarksContextValue | null>(null);

export function BookmarksProvider({ children }: { children: ReactNode }) {
  const entries = useSyncExternalStore(
    subscribeBookmarks,
    getBookmarksSnapshot,
    getBookmarksServerSnapshot
  );

  const value = useMemo<BookmarksContextValue>(
    () => ({
      entries,
      isBookmarked: (kind, slug) => checkBookmarked(entries, kind, slug),
      toggle: toggleBookmarkEntry,
      remove: removeBookmarkEntry,
      setNote: setBookmarkNoteEntry,
      clear: clearBookmarkEntries,
    }),
    [entries]
  );

  return <BookmarksContext.Provider value={value}>{children}</BookmarksContext.Provider>;
}

export function useBookmarks(): BookmarksContextValue {
  const value = useContext(BookmarksContext);
  if (!value) throw new Error('useBookmarks must be used inside BookmarksProvider');
  return value;
}
