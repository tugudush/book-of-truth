import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  MAX_BOOKMARK_NOTE_LENGTH,
  resolveBookmarkHref,
  type BookmarkEntry,
  type BookmarkKind,
} from '../../lib/bookmarks.ts';
import { getBookmarkStorage } from '../../lib/bookmarkStore.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { useBookmarks } from '../../providers/BookmarksProvider.tsx';

type BookmarkFilter = 'all' | BookmarkKind;

function formatSavedDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function BookmarksPage() {
  useDocumentTitle('Bookmarks');
  const { entries, remove, clear, setNote } = useBookmarks();
  const [storageAvailable, setStorageAvailable] = useState(true);
  const [clearArmed, setClearArmed] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [filter, setFilter] = useState<BookmarkFilter>('all');
  const [search, setSearch] = useState('');
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setStorageAvailable(getBookmarkStorage() !== null);
  }, []);

  const resetClear = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setClearArmed(false);
  }, []);

  useEffect(() => {
    resetClear();
  }, [entries, resetClear]);

  useEffect(() => {
    if (!editingKey) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setEditingKey(null);
      setDraftNote('');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingKey]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    []
  );

  const counts = useMemo(() => {
    let pages = 0;
    let resources = 0;
    for (const entry of entries) {
      if (entry.kind === 'page') pages += 1;
      else resources += 1;
    }
    return { all: entries.length, page: pages, resource: resources };
  }, [entries]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return entries.filter((entry) => {
      if (filter !== 'all' && entry.kind !== filter) return false;
      if (!query) return true;
      return (
        entry.title.toLowerCase().includes(query) ||
        (entry.section?.toLowerCase().includes(query) ?? false) ||
        (entry.note?.toLowerCase().includes(query) ?? false)
      );
    });
  }, [entries, filter, search]);

  const onRemove = (entry: BookmarkEntry) => {
    const ok = remove(entry.kind, entry.slug);
    if (!ok) {
      setStatusMessage('Could not update bookmarks in browser storage.');
      return;
    }
    if (editingKey === `${entry.kind}:${entry.slug}`) {
      setEditingKey(null);
      setDraftNote('');
    }
    setStatusMessage(null);
    resetClear();
  };

  const onClear = () => {
    if (!clearArmed) {
      setClearArmed(true);
      timerRef.current = window.setTimeout(resetClear, 4000);
      return;
    }
    const ok = clear();
    resetClear();
    if (!ok) {
      setStatusMessage('Could not clear bookmarks in browser storage.');
      return;
    }
    setEditingKey(null);
    setDraftNote('');
    setStatusMessage(null);
  };

  const startEditing = (entry: BookmarkEntry) => {
    setEditingKey(`${entry.kind}:${entry.slug}`);
    setDraftNote(entry.note ?? '');
    setStatusMessage(null);
  };

  const saveEditing = (entry: BookmarkEntry) => {
    if (draftNote.trim().length > MAX_BOOKMARK_NOTE_LENGTH) {
      setStatusMessage(`Notes are limited to ${MAX_BOOKMARK_NOTE_LENGTH} characters.`);
      return;
    }
    const ok = setNote(entry.kind, entry.slug, draftNote);
    if (!ok) {
      setStatusMessage('Could not save bookmark note in browser storage.');
      return;
    }
    setEditingKey(null);
    setDraftNote('');
    setStatusMessage(null);
  };

  const count = entries.length;
  const statusText = !storageAvailable
    ? 'Browser storage is unavailable in this session.'
    : (statusMessage ?? `${count} ${count === 1 ? 'bookmark' : 'bookmarks'} saved.`);

  return (
    <>
      <div className="crumbs">
        <Link to="/">Contents</Link> › Bookmarks
      </div>
      <h1>Bookmarks</h1>
      <p className="lede">
        Saved messages and resources are stored locally in this browser. Add a note to any bookmark,
        or export a backup with “Back up or restore data” in the header.
      </p>

      <div className="bookmarks-toolbar">
        <p className="status" id="bookmarks-status" aria-live="polite">
          {statusText}
        </p>
        <button
          type="button"
          className={clearArmed ? 'btn-subtle btn-danger' : 'btn-subtle'}
          id="bookmarks-clear"
          hidden={!storageAvailable || count === 0}
          onClick={onClear}
        >
          {clearArmed ? 'Confirm clear' : 'Clear all'}
        </button>
      </div>

      {storageAvailable && count > 0 && (
        <div className="bookmark-controls">
          <input
            type="search"
            className="bookmark-search"
            placeholder="Search title, section, or note…"
            aria-label="Search bookmarks"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <div className="bookmark-filter-tabs" role="group" aria-label="Filter bookmarks">
            {(
              [
                ['all', `All (${counts.all})`],
                ['page', `Messages (${counts.page})`],
                ['resource', `Resources (${counts.resource})`],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={filter === value ? 'bookmark-filter-tab active' : 'bookmark-filter-tab'}
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div id="bookmarks-list">
        {!storageAvailable || count === 0 ? (
          <p className="status">
            No bookmarks yet. Open any message or resource and select “Bookmark”.{' '}
            <Link to="/">Browse contents</Link> or <Link to="/search">search pages</Link>.
          </p>
        ) : filtered.length === 0 ? (
          <p className="status">No bookmarks match your search or filter.</p>
        ) : (
          filtered.map((entry) => {
            const itemKey = `${entry.kind}:${entry.slug}`;
            const isEditing = editingKey === itemKey;
            const metaParts = [
              entry.section || (entry.kind === 'resource' ? 'Downloads & Resources' : null),
              entry.date || null,
              (() => {
                const saved = formatSavedDate(entry.savedAt);
                return saved ? `Saved ${saved}` : null;
              })(),
            ].filter((part): part is string => Boolean(part));
            return (
              <div className="bookmark-item" key={itemKey}>
                <div className="bookmark-body">
                  <h3>
                    <Link to={resolveBookmarkHref(entry, '/')}>{entry.title}</Link>
                  </h3>
                  <p className="meta">{metaParts.join(' · ')}</p>
                  {isEditing ? (
                    <div className="bookmark-note-editor">
                      <textarea
                        aria-label={`Note for ${entry.title}`}
                        placeholder="Add a reflection or study note…"
                        maxLength={MAX_BOOKMARK_NOTE_LENGTH}
                        rows={3}
                        value={draftNote}
                        onChange={(event) => setDraftNote(event.target.value)}
                      />
                      <div className="note-actions">
                        <button
                          type="button"
                          className="btn-subtle primary"
                          onClick={() => saveEditing(entry)}
                        >
                          Save note
                        </button>
                        <button
                          type="button"
                          className="btn-subtle"
                          onClick={() => {
                            setEditingKey(null);
                            setDraftNote('');
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {entry.note ? <p className="bookmark-note">{entry.note}</p> : null}
                      <div className="note-actions">
                        <button
                          type="button"
                          className="btn-subtle"
                          onClick={() => startEditing(entry)}
                        >
                          {entry.note ? 'Edit note' : 'Add note'}
                        </button>
                        <button
                          type="button"
                          className="btn-subtle bookmark-remove"
                          aria-label={`Remove bookmark for ${entry.title}`}
                          onClick={() => onRemove(entry)}
                        >
                          Remove
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </>
  );
}
