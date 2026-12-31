import { useState } from 'react';
import type { BookmarkKind } from '../lib/bookmarks.ts';
import { useBookmarks } from '../providers/BookmarksProvider.tsx';

interface BookmarkButtonProps {
  kind: BookmarkKind;
  slug: string;
  title: string;
  href: string;
  section?: string;
  date?: string;
}

export function BookmarkButton({ kind, slug, title, href, section, date }: BookmarkButtonProps) {
  const { isBookmarked, toggle } = useBookmarks();
  const [saveFailed, setSaveFailed] = useState(false);
  const active = isBookmarked(kind, slug);

  const onClick = () => {
    const ok = toggle({
      kind,
      slug,
      title,
      href,
      ...(section ? { section } : {}),
      ...(date ? { date } : {}),
    });
    setSaveFailed(!ok);
  };

  return (
    <button
      type="button"
      className={active ? 'bookmark-btn active' : 'bookmark-btn'}
      aria-pressed={active}
      aria-label={active ? 'Remove bookmark' : 'Bookmark this page'}
      title={saveFailed ? 'Could not save bookmark in browser storage.' : undefined}
      onClick={onClick}
    >
      <svg
        className="bookmark-icon"
        viewBox="0 0 24 24"
        width="15"
        height="15"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
      </svg>
      <span data-bookmark-label>{active ? 'Bookmarked' : 'Bookmark'}</span>
    </button>
  );
}
