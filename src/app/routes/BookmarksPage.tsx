import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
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
  return (
    <>
      <div className="crumbs">
        <Link to="/">Contents</Link> › Bookmarks
      </div>
      <h1>Bookmarks</h1>
      <BookmarksContent />
    </>
  );
}

export function BookmarksDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [hasScrollbar, setHasScrollbar] = useState(false);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const body = bodyRef.current;
    const content = contentRef.current;
    if (!dialog || !body || !content) return;
    if (!dialog.open) dialog.showModal();
    const updateScrollbar = () => setHasScrollbar(body.scrollHeight > body.clientHeight);
    const observer = new ResizeObserver(updateScrollbar);
    observer.observe(body);
    observer.observe(content);
    updateScrollbar();
    const onBackdropClick = (event: MouseEvent) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      ) {
        dialog.close();
      }
    };
    dialog.addEventListener('click', onBackdropClick);
    return () => {
      observer.disconnect();
      dialog.removeEventListener('click', onBackdropClick);
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="clear-dialog bookmarks-dialog"
      aria-labelledby="bookmarks-dialog-title"
      onClose={onClose}
    >
      <div className="clear-dialog-header">
        <h2 id="bookmarks-dialog-title">Bookmarks</h2>
        <button
          type="button"
          className="btn-subtle"
          aria-label="Close"
          title="Close"
          autoFocus
          onClick={() => dialogRef.current?.close()}
        >
          ✕
        </button>
      </div>
      <div
        ref={bodyRef}
        className={hasScrollbar ? 'clear-dialog-body has-scrollbar' : 'clear-dialog-body'}
      >
        <div ref={contentRef} className="bookmarks-dialog-content">
          <BookmarksContent inDialog onNavigate={() => dialogRef.current?.close()} />
        </div>
      </div>
    </dialog>
  );
}

function BookmarksContent({
  inDialog = false,
  onNavigate,
}: {
  inDialog?: boolean;
  onNavigate?: () => void;
}) {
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
      event.preventDefault();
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
  const handleNavigate = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (
      event.button === 0 &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey
    ) {
      onNavigate?.();
    }
  };

  return (
    <>
      <p className="lede">
        Saved messages and resources are stored locally in this browser. Add a note to any bookmark,
        or export a backup with “Back up or restore data” in the header.
      </p>

      <div className="bookmarks-toolbar">
        <p className="status" id={inDialog ? undefined : 'bookmarks-status'} aria-live="polite">
          {statusText}
        </p>
        <button
          type="button"
          className={clearArmed ? 'btn-subtle btn-danger' : 'btn-subtle'}
          id={inDialog ? undefined : 'bookmarks-clear'}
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

      <div id={inDialog ? undefined : 'bookmarks-list'}>
        {!storageAvailable || count === 0 ? (
          <p className="status">
            No bookmarks yet. Open any message or resource and select “Bookmark”.{' '}
            <Link to="/" onClick={handleNavigate}>
              Browse contents
            </Link>{' '}
            or{' '}
            <Link to="/search" onClick={handleNavigate}>
              search pages
            </Link>
            .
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
                    <Link to={resolveBookmarkHref(entry, '/')} onClick={handleNavigate}>
                      {entry.title}
                    </Link>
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
