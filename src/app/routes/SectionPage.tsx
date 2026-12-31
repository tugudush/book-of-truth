import { Fragment } from 'react';
import { Link, useParams } from 'react-router';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { useArchive } from '../../providers/ArchiveProvider.tsx';
import { NotFoundPage } from './NotFoundPage.tsx';

export function SectionPage() {
  const { section: slug } = useParams<{ section: string }>();
  const { getSection, getPageMeta } = useArchive();
  const section = slug ? getSection(slug) : null;
  useDocumentTitle(section ? section.title : 'Page not found');

  if (!section) return <NotFoundPage />;

  return (
    <>
      <div className="crumbs">
        <Link to="/">Contents</Link>
      </div>
      <h1>{section.title}</h1>
      {section.description && <p className="lede">{section.description}</p>}

      {section.groups.map((group) => (
        <Fragment key={group.id}>
          <h2>{group.title}</h2>
          {group.pages.length === 0 ? (
            <p className="status">This category is empty on the source site.</p>
          ) : (
            <ul className="toc">
              {group.pages.map((pageSlug) => {
                const page = getPageMeta(pageSlug);
                return (
                  <li key={pageSlug}>
                    <span className="num">{page?.number ?? ''}</span>
                    <Link to={`/pages/${pageSlug}`}>{page?.title ?? pageSlug}</Link>
                    {page?.date && <span className="date">{page.date}</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </Fragment>
      ))}
    </>
  );
}
