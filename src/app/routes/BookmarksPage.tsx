import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { resolveBookmarkHref, type BookmarkEntry } from '../../lib/bookmarks.ts';
import { getBookmarkStorage } from '../../lib/bookmarkStore.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { useBookmarks } from '../../providers/BookmarksProvider.tsx';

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
  const { entries, remove, clear } = useBookmarks();
  const [storageAvailable, setStorageAvailable] = useState(true);
  const [clearArmed, setClearArmed] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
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

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    []
  );

  const onRemove = (entry: BookmarkEntry) => {
    const ok = remove(entry.kind, entry.slug);
    if (!ok) {
      setStatusMessage('Could not update bookmarks in browser storage.');
      return;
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
      <p className="lede">Saved messages and resources are stored locally in this browser.</p>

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

      <div id="bookmarks-list">
        {!storageAvailable || count === 0 ? (
          <p className="status">
            No bookmarks yet. Open any message or resource and select “Bookmark”.{' '}
            <Link to="/">Browse contents</Link> or <Link to="/search">search pages</Link>.
          </p>
        ) : (
          entries.map((entry) => {
            const metaParts = [
              entry.section || (entry.kind === 'resource' ? 'Downloads & Resources' : null),
              entry.date || null,
              (() => {
                const saved = formatSavedDate(entry.savedAt);
                return saved ? `Saved ${saved}` : null;
              })(),
            ].filter((part): part is string => Boolean(part));
            return (
              <div className="bookmark-item" key={`${entry.kind}:${entry.slug}`}>
                <div className="bookmark-body">
                  <h3>
                    <Link to={resolveBookmarkHref(entry, '/')}>{entry.title}</Link>
                  </h3>
                  <p className="meta">{metaParts.join(' · ')}</p>
                </div>
                <button
                  type="button"
                  className="btn-subtle bookmark-remove"
                  aria-label={`Remove bookmark for ${entry.title}`}
                  onClick={() => onRemove(entry)}
                >
                  Remove
                </button>
              </div>
            );
          })
        )}
      </div>
    </>
  );
}
