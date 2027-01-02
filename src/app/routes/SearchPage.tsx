import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { loadSearchIndex } from '../../lib/data.ts';
import { isValidIsoDate } from '../../lib/dates.ts';
import {
  bookmarkNotesToSearchEntries,
  personalNotesToSearchEntries,
  searchEntryRoute,
  type SearchScope,
} from '../../lib/notesSearch.ts';
import {
  buildSnippet,
  escapeHtml,
  filterSearchHits,
  highlightTerms,
  searchEntries,
  suggestQueryCorrection,
  validateDateRange,
  type SearchHit,
} from '../../lib/search.ts';
import type { SearchEntry } from '../../lib/types.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { usePersonalNotes } from '../../lib/usePersonalNotes.ts';
import { useBookmarks } from '../../providers/BookmarksProvider.tsx';

const BATCH_SIZE = 50;
const DEBOUNCE_MS = 150;

function downloadMetaLinks(entry: SearchEntry, isArchive: boolean) {
  if (!isArchive || !entry.download) return null;
  return (
    <>
      {' · '}
      <Link to={searchEntryRoute(entry, '/')}>Open resource page</Link>
    </>
  );
}

type ContentType = 'all' | 'page' | 'resource';

interface SearchFiltersState {
  q: string;
  exact: boolean;
  scope: SearchScope;
  type: ContentType;
  section: string;
  from: string;
  to: string;
}

function readInitialState(): { filters: SearchFiltersState; invalid: string[] } {
  const params = new URLSearchParams(window.location.search);
  const invalid: string[] = [];

  const scopeParam = params.get('scope');
  let scope: SearchScope = 'archive';
  if (scopeParam === 'archive' || scopeParam === 'personal' || scopeParam === 'bookmarks') {
    scope = scopeParam;
  } else if (scopeParam) {
    invalid.push('The search scope filter in the URL was invalid and was ignored.');
  }

  const typeParam = params.get('type');
  let type: ContentType = 'all';
  if (typeParam === 'page' || typeParam === 'resource') {
    type = typeParam;
  } else if (typeParam) {
    invalid.push('The content type filter in the URL was invalid and was ignored.');
  }

  const fromParam = params.get('from') ?? '';
  let from = '';
  if (fromParam) {
    if (isValidIsoDate(fromParam)) from = fromParam;
    else invalid.push('The start date filter in the URL was invalid and was ignored.');
  }

  const toParam = params.get('to') ?? '';
  let to = '';
  if (toParam) {
    if (isValidIsoDate(toParam)) to = toParam;
    else invalid.push('The end date filter in the URL was invalid and was ignored.');
  }

  const exactParam = params.get('exact');
  return {
    filters: {
      q: params.get('q') ?? '',
      exact: exactParam === '1' || exactParam === 'true',
      scope,
      type,
      section: params.get('section') ?? '',
      from,
      to,
    },
    invalid,
  };
}

export function SearchPage() {
  useDocumentTitle('Search');

  const { entries: personalNoteEntries } = usePersonalNotes();
  const { entries: bookmarkEntries } = useBookmarks();
  const initial = useMemo(() => readInitialState(), []);
  const [filters, setFilters] = useState<SearchFiltersState>(initial.filters);
  const [appliedQ, setAppliedQ] = useState(initial.filters.q);
  const [entries, setEntries] = useState<SearchEntry[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [visibleCount, setVisibleCount] = useState(BATCH_SIZE);
  const [filterNotice, setFilterNotice] = useState<string | null>(null);
  const invalidRef = useRef<string[]>(initial.invalid);
  const sectionCheckedRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const isArchive = filters.scope === 'archive';

  const personalSearchEntries = useMemo(
    () => personalNotesToSearchEntries(personalNoteEntries),
    [personalNoteEntries]
  );
  const bookmarkSearchEntries = useMemo(
    () => bookmarkNotesToSearchEntries(bookmarkEntries),
    [bookmarkEntries]
  );

  const activeEntries = useMemo<SearchEntry[] | null>(() => {
    if (filters.scope === 'personal') return personalSearchEntries;
    if (filters.scope === 'bookmarks') return bookmarkSearchEntries;
    return entries;
  }, [filters.scope, entries, personalSearchEntries, bookmarkSearchEntries]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Only fetch the large archive index when the Archive scope needs it.
  useEffect(() => {
    if (!isArchive || entries) return;
    let cancelled = false;
    setLoadError(null);
    loadSearchIndex()
      .then((data) => {
        if (!cancelled) setEntries(data);
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError('Search is unavailable because the index could not be loaded.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [attempt, isArchive, entries]);

  // Debounce the typed query.
  useEffect(() => {
    if (filters.q === appliedQ) return;
    const timer = window.setTimeout(() => setAppliedQ(filters.q), DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [filters.q, appliedQ]);

  const allSections = useMemo(() => {
    if (!activeEntries) return [];
    return Array.from(new Set(activeEntries.map((entry) => entry.section).filter(Boolean))).sort(
      (a, b) => a.localeCompare(b)
    );
  }, [activeEntries]);

  const availableSections = useMemo(() => {
    if (!activeEntries) return allSections;
    return allSections.filter(
      (section) =>
        filters.type === 'all' ||
        activeEntries.some((entry) => entry.kind === filters.type && entry.section === section)
    );
  }, [allSections, activeEntries, filters.type]);

  // Validate the section that came from the URL once entries are available for the scope.
  useEffect(() => {
    if (!activeEntries || sectionCheckedRef.current) return;
    sectionCheckedRef.current = true;
    let nextSection = filters.section;
    if (nextSection && !allSections.includes(nextSection)) {
      invalidRef.current = [
        ...invalidRef.current,
        'The section filter in the URL was invalid or unavailable and was ignored.',
      ];
      nextSection = '';
      setFilters((prev) => ({ ...prev, section: '' }));
    }
    setFilterNotice(invalidRef.current.length ? invalidRef.current.join(' ') : null);
    void nextSection;
  }, [activeEntries, allSections, filters.section]);

  // Keep the URL in sync with the current filters.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (filters.q.trim()) url.searchParams.set('q', filters.q.trim());
    else url.searchParams.delete('q');
    if (filters.exact) url.searchParams.set('exact', '1');
    else url.searchParams.delete('exact');
    if (filters.scope !== 'archive') url.searchParams.set('scope', filters.scope);
    else url.searchParams.delete('scope');
    if (filters.type !== 'all') url.searchParams.set('type', filters.type);
    else url.searchParams.delete('type');
    if (filters.section) url.searchParams.set('section', filters.section);
    else url.searchParams.delete('section');
    if (isArchive && filters.from) url.searchParams.set('from', filters.from);
    else url.searchParams.delete('from');
    if (isArchive && filters.to) url.searchParams.set('to', filters.to);
    else url.searchParams.delete('to');
    window.history.replaceState(window.history.state, '', url);
  }, [
    filters.q,
    filters.exact,
    filters.scope,
    filters.type,
    filters.section,
    filters.from,
    filters.to,
    isArchive,
  ]);

  const dateError = isArchive ? validateDateRange(filters.from, filters.to) : null;

  const { terms, hits } = useMemo<{ terms: string[]; hits: SearchHit[] }>(() => {
    if (!activeEntries || dateError || !appliedQ.trim()) return { terms: [], hits: [] };
    const searched = searchEntries(activeEntries, appliedQ, { exactPhrase: filters.exact });
    if (searched.terms.length === 0) return { terms: searched.terms, hits: [] };
    const filtered = filterSearchHits(searched.hits, {
      kind: filters.type,
      section: filters.section,
      from: isArchive ? filters.from : '',
      to: isArchive ? filters.to : '',
    });
    return { terms: searched.terms, hits: filtered };
  }, [
    activeEntries,
    appliedQ,
    filters.exact,
    filters.type,
    filters.section,
    filters.from,
    filters.to,
    dateError,
    isArchive,
  ]);

  useEffect(() => {
    setVisibleCount(Math.min(BATCH_SIZE, hits.length));
  }, [hits]);

  const suggestion = useMemo(() => {
    if (!activeEntries || dateError || hits.length > 0 || !appliedQ.trim()) return null;
    return suggestQueryCorrection(activeEntries, appliedQ, { exactPhrase: filters.exact });
  }, [activeEntries, appliedQ, dateError, hits.length, filters.exact]);

  const clearNotice = () => {
    invalidRef.current = [];
    setFilterNotice(null);
  };

  const onQueryChange = (value: string) => {
    clearNotice();
    setFilters((prev) => ({ ...prev, q: value }));
  };

  const onControlChange = (patch: Partial<SearchFiltersState>) => {
    clearNotice();
    const next = { ...filters, ...patch };
    setFilters(next);
    setAppliedQ(next.q);
  };

  const onTypeChange = (value: ContentType) => {
    const available = allSections.filter(
      (section) =>
        value === 'all' ||
        activeEntries?.some((entry) => entry.kind === value && entry.section === section)
    );
    const nextSection = available.includes(filters.section) ? filters.section : '';
    onControlChange({ type: value, section: nextSection });
  };

  const onScopeChange = (scope: SearchScope) => {
    if (scope === filters.scope) return;
    clearNotice();
    const nextPool =
      scope === 'personal'
        ? personalSearchEntries
        : scope === 'bookmarks'
          ? bookmarkSearchEntries
          : entries;
    const nextSection =
      filters.section && nextPool && !nextPool.some((entry) => entry.section === filters.section)
        ? ''
        : filters.section;
    setFilters((prev) => ({ ...prev, scope, section: nextSection }));
  };

  const onReset = () => {
    clearNotice();
    const next = { ...filters, type: 'all' as const, section: '', from: '', to: '' };
    setFilters(next);
    setAppliedQ(next.q);
  };

  const retryLoad = () => {
    setEntries(null);
    setAttempt((n) => n + 1);
  };

  const filterError = dateError ?? filterNotice;
  const remaining = hits.length - visibleCount;

  let status: string;
  if (!activeEntries) {
    status = loadError ? 'Could not load the search index.' : 'Loading search index…';
  } else if (dateError) {
    status = 'Fix the date range to see results.';
  } else if (terms.length === 0) {
    if (isArchive) {
      status = `${activeEntries.length} pages indexed.`;
    } else {
      const noteCount = activeEntries.length;
      status = `Searching ${noteCount} ${
        filters.scope === 'personal' ? 'personal' : 'bookmark'
      } ${noteCount === 1 ? 'note' : 'notes'} stored in this browser.`;
    }
  } else if (hits.length === 0) {
    status = 'No results found.';
  } else {
    const total = hits.length;
    const countLabel =
      visibleCount < total
        ? `Showing ${visibleCount} of ${total} ${total === 1 ? 'result' : 'results'}`
        : `${total} ${total === 1 ? 'result' : 'results'}`;
    status = filters.exact && terms.length === 1 ? `${countLabel} for “${terms[0]}”` : countLabel;
  }

  const inputLabel = isArchive
    ? 'Search titles and text'
    : filters.scope === 'personal'
      ? 'Search personal notes and page titles'
      : 'Search bookmark notes and page titles';
  const inputPlaceholder = isArchive
    ? 'Search titles and text, e.g. “Crusade Prayer”, “Warning”, “Rosary”'
    : filters.scope === 'personal'
      ? 'Search your personal note text or page titles…'
      : 'Search bookmark note text or titles…';

  return (
    <>
      <h1>Search</h1>
      <div
        className="bookmark-filter-tabs search-scope-tabs"
        role="group"
        aria-label="Search scope"
      >
        {(
          [
            ['archive', 'Archive'],
            ['personal', 'My notes'],
            ['bookmarks', 'Bookmark notes'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={
              filters.scope === value ? 'bookmark-filter-tab active' : 'bookmark-filter-tab'
            }
            aria-pressed={filters.scope === value}
            onClick={() => onScopeChange(value)}
          >
            {label}
          </button>
        ))}
      </div>
      <label className="visually-hidden" htmlFor="q">
        {inputLabel}
      </label>
      <input
        ref={inputRef}
        className="searchbox"
        id="q"
        type="search"
        placeholder={inputPlaceholder}
        aria-describedby="search-hint"
        value={filters.q}
        onChange={(event) => onQueryChange(event.target.value)}
      />
      <div className="search-controls">
        <label className="search-option" htmlFor="exact">
          <input
            id="exact"
            type="checkbox"
            checked={filters.exact}
            onChange={(event) => onControlChange({ exact: event.target.checked })}
          />
          <span>Exact phrase</span>
        </label>
        <span className="search-hint" id="search-hint">
          Or use &ldquo;quotes&rdquo; for phrases, OR, or -exclude
        </span>
      </div>
      <div className="search-filters" role="group" aria-label="Filter results">
        <label className="search-field" htmlFor="type">
          <span>Content type</span>
          <select
            id="type"
            value={filters.type}
            onChange={(event) => onTypeChange(event.target.value as ContentType)}
          >
            <option value="all">All content</option>
            <option value="page">Pages</option>
            <option value="resource">Resources</option>
          </select>
        </label>
        <label className="search-field" htmlFor="section">
          <span>Section or category</span>
          <select
            id="section"
            value={filters.section}
            onChange={(event) => onControlChange({ section: event.target.value })}
          >
            <option value="">All sections and categories</option>
            {availableSections.map((section) => (
              <option key={section} value={section}>
                {section}
              </option>
            ))}
          </select>
        </label>
        {isArchive && (
          <>
            <label className="search-field" htmlFor="from">
              <span>From date</span>
              <input
                id="from"
                type="date"
                value={filters.from}
                onChange={(event) => onControlChange({ from: event.target.value })}
              />
            </label>
            <label className="search-field" htmlFor="to">
              <span>To date</span>
              <input
                id="to"
                type="date"
                value={filters.to}
                onChange={(event) => onControlChange({ to: event.target.value })}
              />
            </label>
          </>
        )}
        <button type="button" id="reset-filters" className="btn-subtle" onClick={onReset}>
          Clear filters
        </button>
      </div>
      <p className="status" id="status" aria-live="polite">
        {status}
      </p>
      {suggestion && (
        <p className="search-suggestion" id="did-you-mean">
          Did you mean{' '}
          <button
            type="button"
            className="btn-link"
            onClick={() => onControlChange({ q: suggestion })}
          >
            {suggestion}
          </button>
          ?
        </p>
      )}
      <p className="search-error" id="filter-error" role="alert" hidden={!filterError}>
        {filterError ?? ''}
      </p>
      <p className="search-error" id="search-error" role="alert" hidden={!isArchive || !loadError}>
        {loadError ?? ''}
      </p>
      <button
        type="button"
        id="retry"
        className="btn-subtle"
        hidden={!isArchive || !loadError}
        onClick={retryLoad}
      >
        Retry loading search index
      </button>
      <div id="results">
        {!isArchive && (activeEntries?.length ?? 0) === 0 && terms.length === 0 && (
          <p className="status" id="notes-empty-hint">
            {filters.scope === 'personal'
              ? 'No personal notes in this browser yet. Open any message or resource to write one on its Personal note card.'
              : 'No bookmarks with notes in this browser yet. Add a note to any saved bookmark on the Bookmarks page.'}
          </p>
        )}
        {hits.slice(0, visibleCount).map(({ entry }) => {
          const snippet = buildSnippet(entry.text, terms);
          return (
            <div className="result" key={`${entry.kind}:${entry.slug}`}>
              <h3>
                {isArchive ? (
                  <a
                    href={entry.href}
                    {...(entry.download ? { download: entry.download } : {})}
                    dangerouslySetInnerHTML={{ __html: highlightTerms(entry.title, terms) }}
                  />
                ) : (
                  <Link
                    to={searchEntryRoute(entry, import.meta.env.BASE_URL)}
                    dangerouslySetInnerHTML={{ __html: highlightTerms(entry.title, terms) }}
                  />
                )}
              </h3>
              <p className="meta">
                {!isArchive ? (
                  <span className="note-source-label">
                    {filters.scope === 'personal' ? 'Personal note' : 'Bookmark note'}
                    {' · '}
                  </span>
                ) : null}
                {entry.section}
                {entry.date ? ` · ${entry.date}` : ''}
                {downloadMetaLinks(entry, isArchive)}
              </p>
              <p
                dangerouslySetInnerHTML={{
                  __html: snippet.matched
                    ? highlightTerms(snippet.text, terms)
                    : escapeHtml(snippet.text),
                }}
              />
            </div>
          );
        })}
      </div>
      <div className="search-more">
        <button
          type="button"
          id="show-more"
          className="btn-subtle"
          aria-controls="results"
          hidden={remaining <= 0}
          onClick={() => setVisibleCount((count) => Math.min(hits.length, count + BATCH_SIZE))}
        >
          {remaining > 0 ? `Show more results (${remaining} remaining)` : 'Show more results'}
        </button>
      </div>
    </>
  );
}
