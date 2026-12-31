import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { ClearDataDialog, ClearDataIcon } from '../../components/ClearDataDialog.tsx';
import { ThemeSwitch } from '../../components/ThemeSwitch.tsx';
import { useArchive } from '../../providers/ArchiveProvider.tsx';
import { useBookmarks } from '../../providers/BookmarksProvider.tsx';

export function AppLayout() {
  const { manifest, error, retry } = useArchive();
  const { entries } = useBookmarks();
  const location = useLocation();
  const [clearDataOpen, setClearDataOpen] = useState(false);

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
          <NavLink to="/" end>
            Contents
          </NavLink>
          <NavLink to={`/pages/${manifest.introSlug}`}>Introduction</NavLink>
          <NavLink to="/search">Search</NavLink>
          <NavLink to="/bookmarks">
            Bookmarks
            <span className="nav-count" data-bookmark-count hidden={count === 0}>
              {count > 0 ? ` (${count})` : ''}
            </span>
          </NavLink>
          <NavLink to="/resources">Resources</NavLink>
          <div className="header-actions">
            <ThemeSwitch />
            <button
              type="button"
              className="clear-data-trigger"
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

      {clearDataOpen && <ClearDataDialog onClose={() => setClearDataOpen(false)} />}
    </div>
  );
}
