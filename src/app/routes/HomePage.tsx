import { useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { resolveLastReadingHref } from '../../lib/lastReading.ts';
import {
  getLastReadingServerSnapshot,
  getLastReadingSnapshot,
  subscribeLastReading,
} from '../../lib/lastReadingStore.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { useArchive } from '../../providers/ArchiveProvider.tsx';

function formatSavedDate(iso: string): string | null {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function HomePage() {
  useDocumentTitle('Home');
  const { manifest, getPageMeta } = useArchive();
  const storedLast = useSyncExternalStore(
    subscribeLastReading,
    getLastReadingSnapshot,
    getLastReadingServerSnapshot
  );
  if (!manifest) return null;
  const captured = manifest.fetchedAt.slice(0, 10);

  const introMeta = getPageMeta(manifest.introSlug);
  const last =
    storedLast && (storedLast.kind === 'resource' || getPageMeta(storedLast.slug))
      ? storedLast
      : null;

  const metaLine = last
    ? [
        last.section ?? (last.kind === 'resource' ? 'Downloads & Resources' : null),
        last.number ? `Message ${last.number}` : null,
        last.date || null,
        (() => {
          const saved = formatSavedDate(last.savedAt);
          return saved ? `Last read ${saved}` : null;
        })(),
      ]
        .filter((part): part is string => Boolean(part))
        .join(' · ')
    : 'Introduction · Read this first, or browse the volumes and prayers below.';

  return (
    <>
      <h1>Book of Truth</h1>
      <p className="lede">
        A complete archive of the Book of Truth Mission website (botmission.org):{' '}
        {manifest.counts.pages} pages, captured {captured}.
      </p>
      <p>
        <Link to="/search">Search all pages →</Link>
      </p>

      <aside aria-label="Reading position" className="reading-position">
        <p className="reading-position-eyebrow">{last ? 'Continue reading' : 'Start reading'}</p>
        <h2 className="reading-position-title">
          {last ? last.title : (introMeta?.title ?? 'Book of Truth: Introduction')}
        </h2>
        <p className="reading-position-meta">{metaLine}</p>
        <Link
          className="reading-position-link"
          to={last ? resolveLastReadingHref(last, '/') : `/pages/${manifest.introSlug}`}
        >
          {last ? 'Continue reading →' : 'Start with the Introduction →'}
        </Link>
        <p className="reading-position-hint">
          {last
            ? 'Your reading position is saved automatically on this device.'
            : 'Your reading position will be saved automatically on this device.'}
        </p>
      </aside>

      <div className="cards">
        <Link className="card" to={`/pages/${manifest.introSlug}`}>
          <h3>Book of Truth: Introduction</h3>
          <p>Start here</p>
        </Link>

        {manifest.sections.map((section) => {
          const count = section.groups.reduce((n, group) => n + group.pages.length, 0);
          return (
            <Link key={section.slug} className="card" to={`/${section.slug}`}>
              <h3>{section.title}</h3>
              <p>
                {count} {count === 1 ? 'entry' : 'entries'}
                {section.description ? ` · ${section.description}` : ''}
              </p>
            </Link>
          );
        })}

        <Link className="card" to="/resources">
          <h3>Downloads &amp; Resources</h3>
          <p>
            {manifest.resourceCount} PDFs converted to Markdown · Seal of the Living God, prayers,
            excerpts, booklets
          </p>
        </Link>
      </div>
    </>
  );
}
