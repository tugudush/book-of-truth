import { isValidIsoDate } from './dates.ts';
import { charToAccentPattern, expandSpellingWord, foldDiacritics } from './searchLexicon.ts';
import type { SearchEntry } from './types.ts';

export interface SearchAtom {
  kind: 'term' | 'phrase';
  value: string;
}

export interface SearchQueryPlan {
  clauses: SearchAtom[][];
  excludes: SearchAtom[];
  positiveTerms: string[];
  hasOperators: boolean;
}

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

function numberWithOptionalCommas(digits: string): string {
  let pattern = '';
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) pattern += ',?';
    pattern += digits[i];
  }
  return pattern;
}

const THOUSAND_VARIANT_SOURCE = '(?:thousands?|1,?000)';

function accentLiteralPattern(text: string): string {
  let out = '';
  for (const ch of text) out += charToAccentPattern(ch);
  return out;
}

function digitsPattern(digits: string): string {
  if (digits === '1000') return THOUSAND_VARIANT_SOURCE;
  return digits.length >= 4 ? numberWithOptionalCommas(digits) : digits;
}

function pieceToPattern(piece: string): string {
  return piece
    .split(/([\d,]+|[^\W\d_]+)/u)
    .filter(Boolean)
    .map((part) => {
      if (/^\d+$/.test(part)) return digitsPattern(part);
      if (/^\d{1,3}(?:,\d{3})+$/.test(part)) return digitsPattern(part.replace(/,/g, ''));
      if (/^thousands?$/i.test(part)) return THOUSAND_VARIANT_SOURCE;
      if (/^[^\W\d_]+$/u.test(part)) {
        const variants = expandSpellingWord(part);
        const patterns = variants.map((v) => accentLiteralPattern(v));
        return patterns.length === 1 ? patterns[0] : `(?:${patterns.join('|')})`;
      }
      return accentLiteralPattern(part);
    })
    .join('');
}

function termToRegExpSource(term: string): string {
  return term.trim().split(/\s+/).map(pieceToPattern).join('\\s+');
}

function compileTermRegExp(term: string, flags = 'i'): RegExp {
  return new RegExp(termToRegExpSource(term), flags);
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

function toAtom(value: string): SearchAtom {
  const normalized = value.trim().replace(/\s+/g, ' ').toLowerCase();
  return { kind: /\s/.test(normalized) ? 'phrase' : 'term', value: normalized };
}

/**
 * Parses space-separated AND words, quoted phrases, OR groups, and -exclusions.
 * Trailing '*' is stripped (matching is already prefix-tolerant). Unclosed quotes
 * degrade to plain words without throwing.
 */
export function parseSearchPlan(rawQuery: string, exactPhrase = false): SearchQueryPlan {
  const normalized = normalizeQuery(rawQuery);
  if (!normalized) return { clauses: [], excludes: [], positiveTerms: [], hasOperators: false };

  if (exactPhrase) {
    return {
      clauses: [[toAtom(normalized)]],
      excludes: [],
      positiveTerms: [normalized.toLowerCase()],
      hasOperators: false,
    };
  }

  interface RawToken {
    kind: 'word' | 'phrase' | 'or';
    value: string;
    negated: boolean;
  }

  const rawTokens: RawToken[] = [];
  let i = 0;
  let hasOperators = false;
  while (i < normalized.length) {
    while (i < normalized.length && /\s/.test(normalized[i])) i++;
    if (i >= normalized.length) break;

    let negated = false;
    if (normalized[i] === '-' && normalized[i + 1] && !/\s/.test(normalized[i + 1])) {
      negated = true;
      hasOperators = true;
      i++;
    }

    if (normalized[i] === '"') {
      const close = normalized.indexOf('"', i + 1);
      if (close !== -1) {
        const content = normalized.slice(i + 1, close);
        if (content.trim()) rawTokens.push({ kind: 'phrase', value: content, negated });
        i = close + 1;
        continue;
      }
      // Unclosed quote: treat quote-less remainder as words.
      i++;
    }

    let end = i;
    while (end < normalized.length && !/\s/.test(normalized[end]) && normalized[end] !== '"') {
      end++;
    }
    const word = normalized.slice(i, end);
    i = end;
    if (!word) continue;
    if (!negated && word === 'OR') {
      rawTokens.push({ kind: 'or', value: word, negated: false });
      hasOperators = true;
    } else {
      rawTokens.push({ kind: 'word', value: word, negated });
    }
  }

  const clauses: SearchAtom[][] = [];
  const excludes: SearchAtom[] = [];
  let pendingOr = false;

  const pushPositive = (atom: SearchAtom) => {
    if (!atom.value) return;
    if (pendingOr && clauses.length > 0) clauses[clauses.length - 1].push(atom);
    else clauses.push([atom]);
    pendingOr = false;
  };

  for (const tok of rawTokens) {
    if (tok.kind === 'or') {
      if (clauses.length > 0 && !pendingOr) pendingOr = true;
      continue;
    }
    if (tok.kind === 'phrase') {
      const atom = toAtom(tok.value);
      if (tok.negated) excludes.push(atom);
      else pushPositive(atom);
      continue;
    }
    const value = tok.value.replace(/\*+/g, '');
    if (!value) continue;
    const atom = toAtom(value);
    if (tok.negated) excludes.push(atom);
    else pushPositive(atom);
  }

  const positiveTerms = Array.from(new Set(clauses.flat().map((atom) => atom.value)));
  return { clauses, excludes, positiveTerms, hasOperators };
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

function atomScore(re: RegExp, fields: readonly string[]): number {
  if (re.test(fields[0])) return TITLE_TERM_BONUS;
  if (re.test(fields[1]) || re.test(fields[2])) return METADATA_TERM_BONUS;
  if (re.test(fields[3])) return BODY_TERM_BONUS;
  return 0;
}

export function searchEntries(
  entries: SearchEntry[],
  rawQuery: string,
  options: SearchOptions = {}
): { terms: string[]; hits: SearchHit[] } {
  const exactPhrase = Boolean(options.exactPhrase);
  const plan = parseSearchPlan(rawQuery, exactPhrase);
  if (plan.clauses.length === 0) {
    return { terms: [], hits: [] };
  }

  const terms = plan.positiveTerms;
  const clauseMatchers = plan.clauses.map((group) =>
    group.map((atom) => compileTermRegExp(atom.value))
  );
  const excludeMatchers = plan.excludes.map((atom) => compileTermRegExp(atom.value));
  const phrases = plan.hasOperators
    ? terms.filter((t) => t.includes(' ') || exactPhrase)
    : titlePhrases(rawQuery, terms, exactPhrase);
  const phraseMatchers = phrases.map((phrase) => compileTermRegExp(phrase));

  const ranked: Array<{ hit: SearchHit; order: number }> = [];
  for (let order = 0; order < entries.length; order++) {
    const entry = entries[order];
    const fields = [entry.title, entry.date, entry.section, entry.text];
    if (excludeMatchers.some((re) => fields.some((field) => re.test(field)))) {
      continue;
    }

    let score = 0;
    let matchedAll = true;
    for (const group of clauseMatchers) {
      let bestGroupScore = 0;
      for (const re of group) {
        bestGroupScore = Math.max(bestGroupScore, atomScore(re, fields));
        if (bestGroupScore === TITLE_TERM_BONUS) break;
      }
      if (bestGroupScore === 0) {
        matchedAll = false;
        break;
      }
      score += bestGroupScore;
    }
    if (!matchedAll) continue;

    for (const re of phraseMatchers) {
      if (re.test(fields[0])) score += TITLE_PHRASE_BONUS;
    }
    ranked.push({ hit: { entry, score }, order });
  }

  ranked.sort((a, b) => b.hit.score - a.hit.score || a.order - b.order);
  return { terms, hits: ranked.map(({ hit }) => hit) };
}

export function damerauLevenshtein(a: string, b: string, maxDistance?: number): number {
  if (a === b) return 0;
  if (maxDistance !== undefined && Math.abs(a.length - b.length) > maxDistance) {
    return maxDistance + 1;
  }
  const distanceLimit = maxDistance !== undefined ? maxDistance + 1 : a.length + b.length;
  let prevPrev: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, prevPrev[j - 2] + 1);
      }
      curr.push(value);
      if (value < rowMin) rowMin = value;
    }
    if (rowMin > distanceLimit) return distanceLimit;
    prevPrev = prev;
    prev = curr;
  }
  return prev[b.length];
}

const VOCAB_CACHE = new WeakMap<SearchEntry[], Map<string, number>>();

function getVocabularyDocFreq(entries: SearchEntry[]): Map<string, number> {
  const cached = VOCAB_CACHE.get(entries);
  if (cached) return cached;

  const docFreq = new Map<string, number>();
  for (const entry of entries) {
    const text = foldDiacritics(`${entry.title} ${entry.text}`);
    const words = text.match(/[a-z]{3,}/g);
    if (!words) continue;
    for (const word of new Set(words)) {
      docFreq.set(word, (docFreq.get(word) ?? 0) + 1);
    }
  }
  VOCAB_CACHE.set(entries, docFreq);
  return docFreq;
}

/** Suggests a corpus word for an isolated misspelled term that returned no results. */
export function suggestQueryCorrection(
  entries: SearchEntry[],
  rawQuery: string,
  options: SearchOptions = {}
): string | null {
  if (options.exactPhrase) return null;
  const trimmed = rawQuery.trim();
  if (!/^[\p{L}]+$/u.test(trimmed)) return null;

  const folded = foldDiacritics(trimmed);
  if (folded.length < 3) return null;

  const plan = parseSearchPlan(trimmed);
  if (plan.clauses.length !== 1) return null;

  const docFreq = getVocabularyDocFreq(entries);
  if ((docFreq.get(folded) ?? 0) > 0) return null;

  const maxDistance = folded.length <= 4 ? 1 : folded.length <= 8 ? 2 : 3;
  let best: { word: string; distance: number; docFreq: number } | null = null;

  for (const [word, df] of docFreq) {
    if (df < 1) continue;
    const distance = damerauLevenshtein(folded, word, maxDistance);
    if (distance > maxDistance) continue;
    const isBetter =
      !best || distance < best.distance || (distance === best.distance && df > best.docFreq);
    if (isBetter) best = { word, distance, docFreq: df };
  }

  return best?.word ?? null;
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
  let pos = -1;
  let bestLength = -1;
  for (const term of terms) {
    if (!term) continue;
    const match = compileTermRegExp(term).exec(text);
    if (!match) continue;
    const length = match[0].length;
    if (length > bestLength || (length === bestLength && (pos === -1 || match.index < pos))) {
      pos = match.index;
      bestLength = length;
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

  const pattern = uniqueTerms.map((t) => termToRegExpSource(t)).join('|');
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
