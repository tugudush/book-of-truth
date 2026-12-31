import { useEffect, useMemo, useRef, useState } from 'react';
import { loadSearchIndex } from '../../lib/data.ts';
import { isValidIsoDate } from '../../lib/dates.ts';
import {
  buildSnippet,
  escapeHtml,
  filterSearchHits,
  highlightTerms,
  searchEntries,
  validateDateRange,
  type SearchHit,
} from '../../lib/search.ts';
import type { SearchEntry } from '../../lib/types.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';

const BATCH_SIZE = 50;
const DEBOUNCE_MS = 150;

type ContentType = 'all' | 'page' | 'resource';

interface SearchFiltersState {
  q: string;
  exact: boolean;
  type: ContentType;
  section: string;
  from: string;
  to: string;
}

function readInitialState(): { filters: SearchFiltersState; invalid: string[] } {
  const params = new URLSearchParams(window.location.search);
  const invalid: string[] = [];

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

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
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
  }, [attempt]);

  // Debounce the typed query.
  useEffect(() => {
    if (filters.q === appliedQ) return;
    const timer = window.setTimeout(() => setAppliedQ(filters.q), DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [filters.q, appliedQ]);

  const allSections = useMemo(() => {
    if (!entries) return [];
    return Array.from(new Set(entries.map((entry) => entry.section).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b)
    );
  }, [entries]);

  const availableSections = useMemo(() => {
    if (!entries) return allSections;
    return allSections.filter(
      (section) =>
        filters.type === 'all' ||
        entries.some((entry) => entry.kind === filters.type && entry.section === section)
    );
  }, [allSections, entries, filters.type]);

  // Validate the section that came from the URL once the index is loaded.
  useEffect(() => {
    if (!entries || sectionCheckedRef.current) return;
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
  }, [entries, allSections, filters.section]);

  // Keep the URL in sync with the current filters.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (filters.q.trim()) url.searchParams.set('q', filters.q.trim());
    else url.searchParams.delete('q');
    if (filters.exact) url.searchParams.set('exact', '1');
    else url.searchParams.delete('exact');
    if (filters.type !== 'all') url.searchParams.set('type', filters.type);
    else url.searchParams.delete('type');
    if (filters.section) url.searchParams.set('section', filters.section);
    else url.searchParams.delete('section');
    if (filters.from) url.searchParams.set('from', filters.from);
    else url.searchParams.delete('from');
    if (filters.to) url.searchParams.set('to', filters.to);
    else url.searchParams.delete('to');
    window.history.replaceState(window.history.state, '', url);
  }, [filters.q, filters.exact, filters.type, filters.section, filters.from, filters.to]);

  const dateError = validateDateRange(filters.from, filters.to);

  const { terms, hits } = useMemo<{ terms: string[]; hits: SearchHit[] }>(() => {
    if (!entries || dateError || !appliedQ.trim()) return { terms: [], hits: [] };
    const searched = searchEntries(entries, appliedQ, { exactPhrase: filters.exact });
    if (searched.terms.length === 0) return { terms: searched.terms, hits: [] };
    const filtered = filterSearchHits(searched.hits, {
      kind: filters.type,
      section: filters.section,
      from: filters.from,
      to: filters.to,
    });
    return { terms: searched.terms, hits: filtered };
  }, [
    entries,
    appliedQ,
    filters.exact,
    filters.type,
    filters.section,
    filters.from,
    filters.to,
    dateError,
  ]);

  useEffect(() => {
    setVisibleCount(Math.min(BATCH_SIZE, hits.length));
  }, [hits]);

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
        entries?.some((entry) => entry.kind === value && entry.section === section)
    );
    const nextSection = available.includes(filters.section) ? filters.section : '';
    onControlChange({ type: value, section: nextSection });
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
  if (!entries) {
    status = loadError ? 'Could not load the search index.' : 'Loading search index…';
  } else if (dateError) {
    status = 'Fix the date range to see results.';
  } else if (terms.length === 0) {
    status = `${entries.length} pages indexed.`;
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

  return (
    <>
      <h1>Search</h1>
      <label className="visually-hidden" htmlFor="q">
        Search titles and text
      </label>
      <input
        ref={inputRef}
        className="searchbox"
        id="q"
        type="search"
        placeholder="Search titles and text, e.g. “Crusade Prayer”, “Warning”, “Rosary”"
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
          Or wrap phrases in &ldquo;quotes&rdquo;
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
        <button type="button" id="reset-filters" className="btn-subtle" onClick={onReset}>
          Clear filters
        </button>
      </div>
      <p className="status" id="status" aria-live="polite">
        {status}
      </p>
      <p className="search-error" id="filter-error" role="alert" hidden={!filterError}>
        {filterError ?? ''}
      </p>
      <p className="search-error" id="search-error" role="alert" hidden={!loadError}>
        {loadError ?? ''}
      </p>
      <button
        type="button"
        id="retry"
        className="btn-subtle"
        hidden={!loadError}
        onClick={retryLoad}
      >
        Retry loading search index
      </button>
      <div id="results">
        {hits.slice(0, visibleCount).map(({ entry }) => {
          const snippet = buildSnippet(entry.text, terms);
          return (
            <div className="result" key={`${entry.kind}:${entry.slug}`}>
              <h3>
                <a
                  href={entry.href}
                  {...(entry.download ? { download: entry.download } : {})}
                  dangerouslySetInnerHTML={{ __html: highlightTerms(entry.title, terms) }}
                />
              </h3>
              <p className="meta">
                {entry.section}
                {entry.date ? ` · ${entry.date}` : ''}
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
