import { isValidIsoDate } from './dates.ts';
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

export interface SearchFilters {
  kind?: 'all' | SearchEntry['kind'];
  section?: string;
  from?: string;
  to?: string;
}

const QUOTED_OR_WORD_RE = /"([^"]+)"|(\S+)/g;
const TITLE_TERM_BONUS = 10;
const TITLE_PHRASE_BONUS = 50;
const METADATA_TERM_BONUS = 2;
const BODY_TERM_BONUS = 1;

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

function titlePhrases(rawQuery: string, terms: string[], exactPhrase: boolean): string[] {
  const normalized = normalizeQuery(rawQuery).toLowerCase();
  if (!normalized) return [];

  const phrases = new Set<string>();
  if (exactPhrase) {
    phrases.add(normalized);
  } else {
    const unquoted = normalized.replace(/"/g, '').replace(/\s+/g, ' ');
    if (unquoted) phrases.add(unquoted);
    for (const term of terms) {
      if (term.includes(' ')) phrases.add(term);
    }
  }
  return Array.from(phrases);
}

export function searchEntries(
  entries: SearchEntry[],
  rawQuery: string,
  options: SearchOptions = {}
): { terms: string[]; hits: SearchHit[] } {
  const exactPhrase = Boolean(options.exactPhrase);
  const terms = parseSearchTerms(rawQuery, exactPhrase);
  if (terms.length === 0) {
    return { terms, hits: [] };
  }

  const phrases = titlePhrases(rawQuery, terms, exactPhrase);
  const ranked: Array<{ hit: SearchHit; order: number }> = [];
  for (let order = 0; order < entries.length; order++) {
    const entry = entries[order];
    const lowerTitle = entry.title.toLowerCase();
    const lowerDate = entry.date.toLowerCase();
    const lowerSection = entry.section.toLowerCase();
    const lowerText = entry.text.toLowerCase();
    const fields = [lowerTitle, lowerDate, lowerSection, lowerText];
    if (!terms.every((term) => fields.some((field) => field.includes(term)))) {
      continue;
    }

    let score = 0;
    for (const term of terms) {
      if (lowerTitle.includes(term)) score += TITLE_TERM_BONUS;
      else if (lowerDate.includes(term) || lowerSection.includes(term)) {
        score += METADATA_TERM_BONUS;
      } else {
        score += BODY_TERM_BONUS;
      }
    }
    for (const phrase of phrases) {
      if (lowerTitle.includes(phrase)) score += TITLE_PHRASE_BONUS;
    }
    ranked.push({ hit: { entry, score }, order });
  }

  ranked.sort((a, b) => b.hit.score - a.hit.score || a.order - b.order);
  return { terms, hits: ranked.map(({ hit }) => hit) };
}

export function validateDateRange(from = '', to = ''): string | null {
  if (from && !isValidIsoDate(from)) return 'Start date is not a valid date.';
  if (to && !isValidIsoDate(to)) return 'End date is not a valid date.';
  if (from && to && from > to) return 'Start date must be on or before end date.';
  return null;
}

export function filterSearchHits(hits: SearchHit[], filters: SearchFilters = {}): SearchHit[] {
  const kind = filters.kind && filters.kind !== 'all' ? filters.kind : null;
  const section = filters.section?.trim() || '';
  const from = filters.from?.trim() || '';
  const to = filters.to?.trim() || '';

  return hits.filter(({ entry }) => {
    if (kind && entry.kind !== kind) return false;
    if (section && entry.section !== section) return false;
    if (from || to) {
      if (!entry.dateIso) return false;
      if (from && entry.dateIso < from) return false;
      if (to && entry.dateIso > to) return false;
    }
    return true;
  });
}

export function buildSnippet(
  text: string,
  terms: string[],
  radius = 90,
  width = 260
): SearchSnippet {
  const lower = text.toLowerCase();
  let pos = -1;
  let bestLength = -1;
  for (const term of terms) {
    if (!term) continue;
    const index = lower.indexOf(term);
    if (index < 0) continue;
    if (term.length > bestLength || (term.length === bestLength && (pos === -1 || index < pos))) {
      pos = index;
      bestLength = term.length;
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
