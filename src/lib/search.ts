import type { SearchEntry } from './types.ts';

export interface SearchOptions {
  exactPhrase?: boolean;
}

export interface SearchHit {
  entry: SearchEntry;
  score: number;
}

export interface SearchSnippet {
  text: string;
  matched: boolean;
}

const QUOTED_OR_WORD_RE = /"([^"]+)"|(\S+)/g;

export function normalizeQuery(rawQuery: string): string {
  return rawQuery.trim().replace(/\s+/g, ' ');
}

export function parseSearchTerms(rawQuery: string, exactPhrase = false): string[] {
  const normalized = normalizeQuery(rawQuery);
  if (!normalized) return [];

  if (exactPhrase) {
    return [normalized.toLowerCase()];
  }

  const terms: string[] = [];
  for (const match of normalized.matchAll(QUOTED_OR_WORD_RE)) {
    const phrase = match[1];
    const word = match[2];
    const value = (phrase !== undefined ? phrase : word).trim().replace(/\s+/g, ' ').toLowerCase();
    if (value) {
      terms.push(value);
    }
  }
  return terms;
}

export function searchEntries(
  entries: SearchEntry[],
  rawQuery: string,
  options: SearchOptions = {}
): { terms: string[]; hits: SearchHit[] } {
  const terms = parseSearchTerms(rawQuery, Boolean(options.exactPhrase));
  if (terms.length === 0) {
    return { terms, hits: [] };
  }

  const hits: SearchHit[] = [];
  for (const entry of entries) {
    const fields = [entry.title, entry.date, entry.section, entry.text].map((field) =>
      field.toLowerCase()
    );
    if (!terms.every((term) => fields.some((field) => field.includes(term)))) {
      continue;
    }

    const lowerTitle = fields[0];
    let score = 0;
    for (const term of terms) {
      if (lowerTitle.includes(term)) score += 10;
    }
    hits.push({ entry, score });
  }

  hits.sort((a, b) => b.score - a.score);
  return { terms, hits };
}

export function buildSnippet(
  text: string,
  terms: string[],
  radius = 90,
  width = 260
): SearchSnippet {
  const lower = text.toLowerCase();
  let pos = -1;
  for (const term of terms) {
    if (!term) continue;
    const index = lower.indexOf(term);
    if (index >= 0 && (pos === -1 || index < pos)) {
      pos = index;
    }
  }

  const start = pos >= 0 ? Math.max(0, pos - radius) : 0;
  const snippet =
    (start > 0 ? '…' : '') +
    text.slice(start, start + width) +
    (start + width < text.length ? '…' : '');
  return { text: snippet, matched: pos >= 0 };
}

export function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] || c
  );
}

export function highlightTerms(text: string, terms: string[]): string {
  const uniqueTerms = Array.from(new Set(terms.filter(Boolean))).sort(
    (a, b) => b.length - a.length
  );
  if (uniqueTerms.length === 0) return escapeHtml(text);

  const pattern = uniqueTerms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const re = new RegExp(pattern, 'gi');

  let out = '';
  let lastIndex = 0;
  for (const match of text.matchAll(re)) {
    const start = match.index ?? 0;
    if (start > lastIndex) {
      out += escapeHtml(text.slice(lastIndex, start));
    }
    out += `<mark>${escapeHtml(match[0])}</mark>`;
    lastIndex = start + match[0].length;
  }
  if (lastIndex < text.length) {
    out += escapeHtml(text.slice(lastIndex));
  }
  return out;
}
