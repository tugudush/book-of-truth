import { Link } from 'react-router';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { useArchive } from '../../providers/ArchiveProvider.tsx';

export function HomePage() {
  useDocumentTitle('Home');
  const { manifest } = useArchive();
  if (!manifest) return null;
  const captured = manifest.fetchedAt.slice(0, 10);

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
