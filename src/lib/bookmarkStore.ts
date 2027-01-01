import {
  BOOKMARKS_CHANGED_EVENT,
  MAX_BOOKMARK_NOTE_LENGTH,
  BOOKMARKS_STORAGE_KEY,
  loadBookmarks,
  readBookmarksStorage,
  removeBookmark,
  saveBookmarks,
  setBookmarkNote,
  toggleBookmark,
  type BookmarkEntry,
  type BookmarkInput,
  type BookmarkKind,
} from './bookmarks.ts';

const EMPTY: BookmarkEntry[] = [];

let snapshot: BookmarkEntry[] = EMPTY;
let snapshotRaw: string | null = null;
let listening = false;
const listeners = new Set<() => void>();

export function getBookmarkStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readRaw(): string | null {
  const storage = getBookmarkStorage();
  if (!storage) return null;
  try {
    return storage.getItem(BOOKMARKS_STORAGE_KEY);
  } catch {
    return null;
  }
}

function refresh(): void {
  const raw = readRaw();
  if (raw === snapshotRaw && snapshot !== EMPTY) return;
  snapshotRaw = raw;
  snapshot = loadBookmarks(getBookmarkStorage());
  for (const listener of listeners) listener();
}

function handleExternalChange(): void {
  refresh();
}

function startListening(): void {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener(BOOKMARKS_CHANGED_EVENT, handleExternalChange);
  window.addEventListener('pageshow', handleExternalChange);
  window.addEventListener('storage', (event) => {
    if (event.key === BOOKMARKS_STORAGE_KEY || event.key === null) refresh();
  });
}

export function subscribeBookmarks(listener: () => void): () => void {
  startListening();
  listeners.add(listener);
  if (listeners.size === 1) refresh();
  return () => {
    listeners.delete(listener);
  };
}

export function getBookmarksSnapshot(): BookmarkEntry[] {
  return snapshot;
}

export function getBookmarksServerSnapshot(): BookmarkEntry[] {
  return EMPTY;
}

function notify(): void {
  refresh();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(BOOKMARKS_CHANGED_EVENT));
  }
}

export function toggleBookmarkEntry(input: BookmarkInput): boolean {
  const storage = getBookmarkStorage();
  const read = readBookmarksStorage(storage);
  if (!read.ok) return false;
  const { entries } = toggleBookmark(read.value, input);
  const ok = saveBookmarks(storage, entries);
  if (ok) notify();
  return ok;
}

export function setBookmarkNoteEntry(kind: BookmarkKind, slug: string, note: string): boolean {
  if (note.trim().length > MAX_BOOKMARK_NOTE_LENGTH) return false;
  const storage = getBookmarkStorage();
  const read = readBookmarksStorage(storage);
  if (!read.ok) return false;
  const entries = setBookmarkNote(read.value, kind, slug, note);
  const ok = saveBookmarks(storage, entries);
  if (ok) notify();
  return ok;
}

export function removeBookmarkEntry(kind: BookmarkKind, slug: string): boolean {
  const storage = getBookmarkStorage();
  const read = readBookmarksStorage(storage);
  if (!read.ok) return false;
  const ok = saveBookmarks(storage, removeBookmark(read.value, kind, slug));
  if (ok) notify();
  return ok;
}

export function clearBookmarkEntries(): boolean {
  const ok = saveBookmarks(getBookmarkStorage(), []);
  if (ok) notify();
  return ok;
}
