import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { BackupDialog, BackupIcon } from '../../components/BackupDialog.tsx';
import { ClearDataDialog, ClearDataIcon } from '../../components/ClearDataDialog.tsx';
import { ThemeSwitch } from '../../components/ThemeSwitch.tsx';
import { useArchive } from '../../providers/ArchiveProvider.tsx';
import { useBookmarks } from '../../providers/BookmarksProvider.tsx';
import { usePersonalNotes } from '../../lib/usePersonalNotes.ts';
import { useSpeech } from '../../providers/SpeechProvider.tsx';
import { BookmarksDialog } from '../routes/BookmarksPage.tsx';

const navigationIcons = {
  contents: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16M12 8h6M12 12h6M12 16h4" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m16 16 5 5" />
    </>
  ),
  bookmarks: <path d="M6 3h12v18l-6-4-6 4z" />,
  notes: (
    <>
      <path d="M5 3h14v18H5z" />
      <path d="M8 8h8M8 12h8M8 16h5" />
    </>
  ),
  resources: <path d="M3 6h7l2 2h9v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" />,
};

function NavigationIcon({ name }: { name: keyof typeof navigationIcons }) {
  return (
    <svg
      className="nav-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {navigationIcons[name]}
    </svg>
  );
}

export function AppLayout() {
  const { manifest, error, retry } = useArchive();
  const { entries } = useBookmarks();
  const { entries: notes } = usePersonalNotes();
  const { clearMossCache } = useSpeech();
  const location = useLocation();
  const [clearDataOpen, setClearDataOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const bookmarksLinkRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  if (error) {
    return (
      <div className="wrap">
        <p className="status" role="alert">
          {error}
        </p>
        <button type="button" className="btn-subtle" onClick={retry}>
          Retry
        </button>
      </div>
    );
  }

  if (!manifest) {
    return (
      <div className="wrap">
        <p className="status">Loading archive…</p>
      </div>
    );
  }

  const captured = manifest.fetchedAt.slice(0, 10);
  const count = entries.length;

  return (
    <div className="wrap">
      <header className="site">
        <Link to="/">Book of Truth</Link>
        <nav>
          <NavLink to="/" end title="Contents">
            <NavigationIcon name="contents" />
            <span className="nav-label">Contents</span>
          </NavLink>
          <NavLink to="/search" title="Search">
            <NavigationIcon name="search" />
            <span className="nav-label">Search</span>
          </NavLink>
          <NavLink
            ref={bookmarksLinkRef}
            to="/bookmarks"
            title="Bookmarks"
            aria-label={count > 0 ? `Bookmarks (${count})` : 'Bookmarks'}
            aria-haspopup="dialog"
            aria-expanded={bookmarksOpen}
            onClick={(event) => {
              if (
                event.button !== 0 ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
              ) {
                return;
              }
              event.preventDefault();
              setBookmarksOpen(true);
            }}
          >
            <NavigationIcon name="bookmarks" />
            <span className="nav-label">Bookmarks</span>
            <span
              className="nav-count"
              data-bookmark-count
              data-badge={count}
              aria-hidden="true"
              hidden={count === 0}
            >
              {count > 0 ? ` (${count})` : ''}
            </span>
          </NavLink>
          <NavLink
            to="/notes"
            title="Notes"
            aria-label={notes.length > 0 ? `Notes (${notes.length})` : 'Notes'}
          >
            <NavigationIcon name="notes" />
            <span className="nav-label">Notes</span>
            <span
              className="nav-count"
              data-note-count
              data-badge={notes.length}
              aria-hidden="true"
              hidden={notes.length === 0}
            >
              {notes.length > 0 ? ` (${notes.length})` : ''}
            </span>
          </NavLink>
          <NavLink to="/resources" title="Resources">
            <NavigationIcon name="resources" />
            <span className="nav-label">Resources</span>
          </NavLink>
          <div className="header-actions">
            <ThemeSwitch />
            <button
              type="button"
              className="icon-btn-header"
              aria-label="Back up or restore data"
              title="Back up or restore data"
              onClick={() => setBackupOpen(true)}
            >
              <BackupIcon size={14} />
            </button>
            <button
              type="button"
              className="icon-btn-header"
              aria-label="Clear app data"
              title="Clear app data"
              onClick={() => setClearDataOpen(true)}
            >
              <ClearDataIcon size={14} />
            </button>
          </div>
        </nav>
      </header>

      <main>
        <Outlet />
      </main>

      <footer className="site">
        Archive of <a href={manifest.source}>botmission.org</a>, captured {captured}. All content
        belongs to the original publisher. Unofficial personal archive; no endorsement implied.
      </footer>

      {clearDataOpen && (
        <ClearDataDialog onClose={() => setClearDataOpen(false)} clearAudioCache={clearMossCache} />
      )}
      {backupOpen && <BackupDialog onClose={() => setBackupOpen(false)} />}
      {bookmarksOpen && (
        <BookmarksDialog
          onClose={() => {
            setBookmarksOpen(false);
            bookmarksLinkRef.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </div>
  );
}
