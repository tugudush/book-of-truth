import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { BlockPlayButtons } from '../../components/BlockPlayButtons.tsx';
import { BookmarkButton } from '../../components/BookmarkButton.tsx';
import { ListenBar } from '../../components/ListenBar.tsx';
import { PersonalNoteSection } from '../../components/PersonalNoteSection.tsx';
import { DataNotFoundError, loadResource, prefetchResource } from '../../lib/data.ts';
import { recordLastReading } from '../../lib/lastReadingStore.ts';
import { escHtml } from '../../lib/markdown.ts';
import { withBase } from '../../lib/paths.ts';
import type { ResourcePageData } from '../../lib/types.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { useSpeech } from '../../providers/SpeechProvider.tsx';
import { NotFoundPage } from './NotFoundPage.tsx';

const BASE = import.meta.env.BASE_URL;
const BASE_PREFIX = BASE.endsWith('/') ? BASE.slice(0, -1) : BASE;

function stripBase(path: string): string {
  if (BASE_PREFIX && path.startsWith(BASE_PREFIX)) {
    return path.slice(BASE_PREFIX.length) || '/';
  }
  return path;
}

export function ResourcePage() {
  const { slug = '' } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { blocks, setPage, clearPage, play } = useSpeech();
  const [resource, setResource] = useState<ResourcePageData | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const articleRef = useRef<HTMLElement>(null);

  useDocumentTitle(resource?.title ?? 'Page not found');

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setResource(null);
    loadResource(slug)
      .then((loaded) => {
        if (cancelled) return;
        setResource(loaded);
        setStatus('ready');
      })
      .catch((err: unknown) => {
        if (!cancelled) setStatus(err instanceof DataNotFoundError ? 'missing' : 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [slug, attempt]);

  useEffect(() => {
    if (!resource) return;
    const article = articleRef.current;
    if (!article) return;
    setPage({
      slug: resource.slug,
      title: resource.title,
      next: resource.next
        ? { slug: resource.next.slug, href: `/resources/${resource.next.slug}` }
        : null,
      getRoots: () => [article],
    });
    return () => clearPage(resource.slug);
  }, [resource, setPage, clearPage]);

  useEffect(() => {
    prefetchResource(resource?.next?.slug);
  }, [resource]);

  // Keep internal same-origin links inside the article on the client router.
  useEffect(() => {
    const article = articleRef.current;
    if (!article || !resource) return;
    const onClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const anchor = event.target instanceof Element ? event.target.closest('a') : null;
      if (!anchor) return;
      if (anchor.target && anchor.target !== '_self') return;
      if (anchor.hasAttribute('download')) return;
      const href = anchor.getAttribute('href');
      if (!href || !href.startsWith('/') || href.startsWith('//')) return;
      event.preventDefault();
      navigate(stripBase(href));
    };
    article.addEventListener('click', onClick);
    return () => article.removeEventListener('click', onClick);
  }, [resource, navigate]);

  useEffect(() => {
    if (!resource) return;
    const baseSection = resource.category
      ? `Downloads & Resources › ${resource.category}`
      : 'Downloads & Resources';
    const section = resource.parent ? `${baseSection} › ${resource.parent.title}` : baseSection;
    recordLastReading({
      kind: 'resource',
      slug: resource.slug,
      title: resource.title,
      href: withBase(`resources/${resource.slug}`, BASE),
      section,
      date: resource.date ?? undefined,
    });
  }, [resource]);

  if (status === 'missing') return <NotFoundPage />;
  if (status === 'error') {
    return (
      <>
        <p className="status" role="alert">
          Could not load this resource.
        </p>
        <button type="button" className="btn-subtle" onClick={() => setAttempt((n) => n + 1)}>
          Retry
        </button>
      </>
    );
  }
  if (!resource) {
    return <p className="status">Loading resource…</p>;
  }

  const metaParts = [
    resource.category || null,
    resource.author ? `by ${resource.author}` : null,
    resource.date || null,
    resource.version ? `v${resource.version}` : null,
  ].filter((part): part is string => Boolean(part));
  const baseBookmarkSection = resource.category
    ? `Downloads & Resources › ${resource.category}`
    : 'Downloads & Resources';
  const bookmarkSection = resource.parent
    ? `${baseBookmarkSection} › ${resource.parent.title}`
    : baseBookmarkSection;
  const dailySibling =
    resource.parent && resource.siblings && resource.siblings[0]?.slug !== resource.slug
      ? resource.siblings[0]
      : null;

  return (
    <>
      <div className="crumbs">
        <Link to="/">Contents</Link>
        {' › '}
        <Link to="/resources">Downloads &amp; Resources</Link>
        {resource.category ? ` › ${resource.category}` : ''}
        {resource.parent && (
          <>
            {' › '}
            <Link to={`/resources/${resource.parent.slug}`}>{resource.parent.title}</Link>
          </>
        )}
      </div>

      <h1 dangerouslySetInnerHTML={{ __html: escHtml(resource.title) }} />

      {resource.siblings && resource.siblings.length > 0 && resource.parent && (
        <nav className="resource-day-nav" aria-label="Daily Crusade Prayers pages">
          {resource.siblings.map((sib) => (
            <Link
              key={sib.slug}
              to={`/resources/${sib.slug}`}
              className={sib.slug === resource.slug ? 'active' : undefined}
              aria-current={sib.slug === resource.slug ? 'page' : undefined}
            >
              {sib.title}
            </Link>
          ))}
        </nav>
      )}

      <ListenBar targetLabel={resource.parent ? 'these prayers' : 'this resource'} />

      <div className="meta-row">
        <p className="meta">
          {metaParts.length > 0 ? `${metaParts.join(' · ')} · ` : ''}
          <a href={resource.url}>Original page</a>
          {resource.pdfHref && (
            <>
              {' · '}
              <a href={resource.pdfHref}>Download PDF ({resource.file?.name || ''})</a>
            </>
          )}
        </p>
        <BookmarkButton
          kind="resource"
          slug={resource.slug}
          title={resource.title}
          href={withBase(`resources/${resource.slug}`, BASE)}
          section={bookmarkSection}
          date={resource.date ?? undefined}
        />
      </div>

      {resource.description && <p className="lede">{resource.description}</p>}

      {dailySibling && (
        <p className="resource-daily-note">
          Pray with <Link to={`/resources/${dailySibling.slug}`}>{dailySibling.title}</Link> — the
          prayers recited every day are on their own page. Or choose your day above.
        </p>
      )}

      <article
        className="resource-article"
        ref={articleRef}
        dangerouslySetInnerHTML={{ __html: resource.bodyHtml }}
      />

      {resource.children && resource.children.length > 0 && (
        <nav className="resource-split-cards" aria-label="Choose a prayer page">
          <ul>
            {resource.children.map((child, index) => (
              <li key={child.slug} className={index === 0 ? 'daily-card' : undefined}>
                <Link to={`/resources/${child.slug}`}>{child.title}</Link>
              </li>
            ))}
          </ul>
        </nav>
      )}

      <BlockPlayButtons blocks={blocks} onPlay={(index) => play(index)} />

      <PersonalNoteSection
        kind="resource"
        slug={resource.slug}
        title={resource.title}
        href={withBase(`resources/${resource.slug}`, BASE)}
        section={bookmarkSection}
      />

      {(resource.prev || resource.next) && (
        <nav className="pager" aria-label="Previous and next prayer page">
          {resource.prev ? (
            <Link className="prev" to={`/resources/${resource.prev.slug}`}>
              ← {resource.prev.title}
            </Link>
          ) : (
            <span />
          )}
          {resource.next ? (
            <Link className="next" to={`/resources/${resource.next.slug}`}>
              {resource.next.title} →
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </>
  );
}
