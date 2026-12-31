import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { BlockPlayButtons } from '../../components/BlockPlayButtons.tsx';
import { BookmarkButton } from '../../components/BookmarkButton.tsx';
import { ListenBar } from '../../components/ListenBar.tsx';
import { PersonalNoteSection } from '../../components/PersonalNoteSection.tsx';
import { DataNotFoundError, loadResource } from '../../lib/data.ts';
import { recordLastReading } from '../../lib/lastReadingStore.ts';
import { escHtml } from '../../lib/markdown.ts';
import { withBase } from '../../lib/paths.ts';
import type { ResourcePageData } from '../../lib/types.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { useSpeech } from '../../providers/SpeechProvider.tsx';
import { NotFoundPage } from './NotFoundPage.tsx';

const BASE = import.meta.env.BASE_URL;

export function ResourcePage() {
  const { slug = '' } = useParams<{ slug: string }>();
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
      next: null,
      getRoots: () => [article],
    });
    return () => clearPage(resource.slug);
  }, [resource, setPage, clearPage]);

  useEffect(() => {
    if (!resource) return;
    const section = resource.category
      ? `Downloads & Resources › ${resource.category}`
      : 'Downloads & Resources';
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
  const bookmarkSection = resource.category
    ? `Downloads & Resources › ${resource.category}`
    : 'Downloads & Resources';

  return (
    <>
      <div className="crumbs">
        <Link to="/">Contents</Link>
        {' › '}
        <Link to="/resources">Downloads &amp; Resources</Link>
        {resource.category ? ` › ${resource.category}` : ''}
      </div>

      <h1 dangerouslySetInnerHTML={{ __html: escHtml(resource.title) }} />

      <ListenBar targetLabel="this resource" />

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

      <article
        className="resource-article"
        ref={articleRef}
        dangerouslySetInnerHTML={{ __html: resource.bodyHtml }}
      />

      <BlockPlayButtons blocks={blocks} onPlay={(index) => play(index)} />

      <PersonalNoteSection
        kind="resource"
        slug={resource.slug}
        title={resource.title}
        href={withBase(`resources/${resource.slug}`, BASE)}
        section={bookmarkSection}
      />
    </>
  );
}
