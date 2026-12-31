import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { BlockPlayButtons } from '../../components/BlockPlayButtons.tsx';
import { BookmarkButton } from '../../components/BookmarkButton.tsx';
import { ListenBar } from '../../components/ListenBar.tsx';
import { PersonalNoteSection } from '../../components/PersonalNoteSection.tsx';
import { recordLastReading } from '../../lib/lastReadingStore.ts';
import { escHtml } from '../../lib/markdown.ts';
import { withBase } from '../../lib/paths.ts';
import type { PageData } from '../../lib/types.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { useArchive } from '../../providers/ArchiveProvider.tsx';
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

export function MessagePage() {
  const { slug = '' } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { getPageMeta, getNeighbours, loadPage, prefetchPage } = useArchive();
  const { blocks, setPage, clearPage, play } = useSpeech();

  const meta = getPageMeta(slug);
  const neighbours = getNeighbours(slug);
  const [page, setLoadedPage] = useState<PageData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const articleRef = useRef<HTMLElement>(null);

  const heading = page ? page.title : (meta?.title ?? 'Page not found');
  useDocumentTitle(heading);

  useEffect(() => {
    if (!meta) return;
    let cancelled = false;
    setError(null);
    setLoadedPage(null);
    loadPage(slug)
      .then((data) => {
        if (cancelled) return;
        setLoadedPage(data);
        prefetchPage(data.next?.slug);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load this message.');
      });
    return () => {
      cancelled = true;
    };
  }, [slug, meta, loadPage, prefetchPage, attempt]);

  useEffect(() => {
    if (!page) return;
    const article = articleRef.current;
    if (!article) return;
    setPage({
      slug: page.slug,
      title: page.title,
      next: page.next ? { slug: page.next.slug, href: `/pages/${page.next.slug}` } : null,
      getRoots: () => [article],
    });
    return () => clearPage(page.slug);
  }, [page, setPage, clearPage]);

  useEffect(() => {
    if (!meta) return;
    const section =
      meta.kind === 'intro'
        ? 'Introduction'
        : [meta.sectionTitle, !meta.groupDirect ? meta.groupTitle : null]
            .filter(Boolean)
            .join(' › ') || undefined;
    recordLastReading({
      kind: 'page',
      slug: meta.slug,
      title: meta.title,
      href: withBase(`pages/${meta.slug}`, BASE),
      section,
      date: meta.date ?? undefined,
      number: meta.number,
    });
  }, [meta]);

  // Keep same-origin links inside the article in the SPA; external links and
  // downloads fall through to the browser.
  useEffect(() => {
    const article = articleRef.current;
    if (!article || !page) return;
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
  }, [page, navigate]);

  if (!meta) return <NotFoundPage />;
  if (error) {
    return (
      <>
        <p className="status" role="alert">
          {error}
        </p>
        <button type="button" className="btn-subtle" onClick={() => setAttempt((n) => n + 1)}>
          Retry
        </button>
      </>
    );
  }
  if (!page) {
    return (
      <>
        <h1>{heading}</h1>
        <p className="status">Loading message…</p>
      </>
    );
  }

  const isIntro = page.kind === 'intro';
  const bookmarkSection = isIntro
    ? 'Introduction'
    : [page.sectionTitle, !page.groupDirect ? page.groupTitle : null].filter(Boolean).join(' › ') ||
      undefined;

  return (
    <>
      <div className="crumbs">
        <Link to="/">Contents</Link>
        {!isIntro && page.sectionSlug && page.sectionTitle && (
          <>
            {' › '}
            <Link to={`/${page.sectionSlug}`}>{page.sectionTitle}</Link>
            {!page.groupDirect && page.groupTitle ? ` › ${page.groupTitle}` : ''}
          </>
        )}
      </div>

      <h1 dangerouslySetInnerHTML={{ __html: escHtml(heading) }} />

      <ListenBar targetLabel={isIntro ? 'the introduction' : 'this message'} />

      <div className="meta-row">
        <p className="meta">
          {page.number ? `Message ${page.number} · ` : ''}
          {page.date ? `${page.date} · ` : ''}
          <a href={page.url}>Original page</a>
        </p>
        <BookmarkButton
          kind="page"
          slug={page.slug}
          title={heading}
          href={withBase(`pages/${page.slug}`, BASE)}
          section={bookmarkSection}
          date={page.date ?? undefined}
        />
      </div>

      <article ref={articleRef} dangerouslySetInnerHTML={{ __html: page.bodyHtml }} />

      <BlockPlayButtons blocks={blocks} onPlay={(index) => play(index)} />

      <PersonalNoteSection
        kind="page"
        slug={page.slug}
        title={heading}
        href={withBase(`pages/${page.slug}`, BASE)}
        section={bookmarkSection}
      />

      <nav className="pager">
        {neighbours.prev ? (
          <Link className="prev" to={`/pages/${neighbours.prev.slug}`}>
            ← {neighbours.prev.title}
          </Link>
        ) : (
          <span />
        )}
        {neighbours.next ? (
          <Link className="next" to={`/pages/${neighbours.next.slug}`}>
            {neighbours.next.title} →
          </Link>
        ) : (
          <span />
        )}
      </nav>
    </>
  );
}
