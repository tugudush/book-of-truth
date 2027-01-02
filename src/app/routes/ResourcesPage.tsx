import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { loadResourcesIndex } from '../../lib/data.ts';
import type { ResourcesIndex } from '../../lib/types.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { useArchive } from '../../providers/ArchiveProvider.tsx';

export function ResourcesPage() {
  useDocumentTitle('Downloads & Resources');
  const { manifest } = useArchive();
  const [index, setIndex] = useState<ResourcesIndex | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    loadResourcesIndex()
      .then((loaded) => {
        if (!cancelled) setIndex(loaded);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load the resources index.');
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const captured = manifest?.fetchedAt.slice(0, 10) ?? '';

  return (
    <>
      <div className="crumbs">
        <Link to="/">Contents</Link> › Downloads &amp; Resources
      </div>
      <h1>Downloads &amp; Resources</h1>
      {error ? (
        <>
          <p className="status" role="alert">
            {error}
          </p>
          <button type="button" className="btn-subtle" onClick={() => setAttempt((n) => n + 1)}>
            Retry
          </button>
        </>
      ) : !index ? (
        <p className="status">Loading resources…</p>
      ) : (
        <>
          <p className="lede">
            {index.count} resources from the site's Downloads section, captured {captured}. Seal of
            the Living God entries download their PDF directly (use “Read text” beside a title to
            open its converted text in the app); other entries open the converted page, with the
            original PDFs available for download.
          </p>

          {index.categories.map((category) => (
            <section key={category.name}>
              <h2>{category.name}</h2>
              <ul className="toc">
                {category.items.map((item) => (
                  <li key={item.slug}>
                    <span className="num">{item.id}</span>
                    {item.directDownload && item.pdfHref ? (
                      <span className="toc-links">
                        <a href={item.pdfHref} download={item.fileName || true}>
                          {item.title}
                        </a>
                        <Link className="toc-read-link" to={`/resources/${item.slug}`}>
                          Read text
                        </Link>
                      </span>
                    ) : item.children?.length ? (
                      <div className="toc-group">
                        <Link to={`/resources/${item.slug}`}>{item.title}</Link>
                        <ul className="resource-sub-list">
                          {item.children.map((child) => (
                            <li key={child.slug}>
                              <Link to={`/resources/${child.slug}`}>{child.title}</Link>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : (
                      <Link to={`/resources/${item.slug}`}>{item.title}</Link>
                    )}
                    {item.fileInfo && <span className="date">{item.fileInfo}</span>}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </>
  );
}
