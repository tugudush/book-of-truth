// @ts-nocheck -- ported from a node:test JS suite; types are checked in app code
import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  buildSnippet,
  filterSearchHits,
  highlightTerms,
  parseSearchTerms,
  searchEntries,
  validateDateRange,
} from '../src/lib/search.ts';
import { isValidIsoDate, normalizeSearchDate } from '../src/lib/dates.ts';
import { readFileSync } from 'node:fs';
import type { SearchEntry } from '../src/lib/types.ts';

function getSearchEntries(): SearchEntry[] {
  return JSON.parse(
    readFileSync(new URL('../public/data/search-index.json', import.meta.url), 'utf8')
  ) as SearchEntry[];
}

const sampleEntries = [
  {
    kind: 'page',
    slug: 'exact-hit',
    href: '/pages/exact-hit',
    title: 'Seal of the Living God',
    date: '2012-02-20',
    dateIso: '2012-02-20',
    section: 'Crusade Prayers',
    text: 'Pray for the Seal of the Living God and trust in mercy.',
  },
  {
    kind: 'page',
    slug: 'scattered-words',
    href: '/pages/scattered-words',
    title: 'God and the Living Word',
    date: '2012-03-01',
    dateIso: '2012-03-01',
    section: 'Volume II',
    text: 'A seal was placed upon the living water by God.',
  },
  {
    kind: 'resource',
    slug: 'cross-field',
    href: '/resources/cross-field',
    title: 'Living Prayer',
    date: '2013-04-05',
    dateIso: '2013-04-05',
    section: 'Downloads · Prayers',
    text: 'Words of encouragement.',
  },
  {
    kind: 'resource',
    slug: 'undated',
    href: '/resources/undated',
    title: 'Living Prayer',
    date: '',
    section: 'Downloads · Prayers',
    text: 'Words of encouragement.',
  },
];

test('parseSearchTerms handles exact phrase mode, quoted phrases, and whitespace normalization', () => {
  assert.deepEqual(parseSearchTerms('   '), []);
  assert.deepEqual(parseSearchTerms('  Seal   of the Living God  ', true), [
    'seal of the living god',
  ]);
  assert.deepEqual(parseSearchTerms('"Seal of the Living God" mercy', false), [
    'seal of the living god',
    'mercy',
  ]);
  assert.deepEqual(parseSearchTerms('Crusade Prayer "2012-02-20"', false), [
    'crusade',
    'prayer',
    '2012-02-20',
  ]);
  assert.deepEqual(parseSearchTerms('"unclosed phrase', false), ['"unclosed', 'phrase']);
});

test('searchEntries matches exact phrases without matching scattered words or cross-field boundaries', () => {
  const broad = searchEntries(sampleEntries, 'seal living god');
  assert.deepEqual(
    broad.hits.map((h) => h.entry.slug),
    ['exact-hit', 'scattered-words']
  );

  const exact = searchEntries(sampleEntries, 'seal of the living god', { exactPhrase: true });
  assert.deepEqual(
    exact.hits.map((h) => h.entry.slug),
    ['exact-hit']
  );

  const quoted = searchEntries(sampleEntries, '"living god" seal');
  assert.deepEqual(
    quoted.hits.map((h) => h.entry.slug),
    ['exact-hit']
  );

  const crossField = searchEntries(sampleEntries, 'prayer 2013', { exactPhrase: true });
  assert.deepEqual(crossField.hits, []);
});

test('buildSnippet centers on matched term and highlightTerms highlights safely without corrupting HTML', () => {
  const entryText =
    'A long introduction sentence that sits well before the actual target phrase appears here in the body text.';
  const snippet = buildSnippet(entryText, ['missing-in-body', 'target phrase'], 20, 60);
  assert.equal(snippet.matched, true);
  assert.match(snippet.text, /target phrase/);

  const strongest = buildSnippet(
    'short alpha here and much longer target phrase appears later in the body',
    ['short', 'target phrase'],
    5,
    60
  );
  assert.match(strongest.text, /target phrase/);

  const preview = buildSnippet('Opening preview of the body text.', ['title-only'], 10, 20);
  assert.equal(preview.matched, false);
  assert.equal(preview.text, 'Opening preview of t…');

  assert.equal(
    highlightTerms('Mark <script> & "Seal of the Living God"', ['mark', 'amp', 'living god']),
    '<mark>Mark</mark> &lt;script&gt; &amp; &quot;Seal of the <mark>Living God</mark>&quot;'
  );
  assert.equal(
    highlightTerms('The Seal of the Living God', ['seal', 'seal of the living god']),
    'The <mark>Seal of the Living God</mark>'
  );
});

test('searchEntries ranks title phrases and title term coverage deterministically while keeping duplicates', () => {
  const entries = [
    {
      kind: 'page',
      slug: 'body',
      href: '/pages/body',
      title: 'Message',
      date: '',
      section: '',
      text: 'seal of the living god',
    },
    {
      kind: 'page',
      slug: 'metadata',
      href: '/pages/metadata',
      title: 'Message',
      date: '2012-02-20',
      section: 'Seal of the living god',
      text: 'unrelated',
    },
    {
      kind: 'page',
      slug: 'title-terms',
      href: '/pages/title-terms',
      title: 'Seal and Living God',
      date: '',
      section: 'of the',
      text: 'unrelated',
    },
    {
      kind: 'page',
      slug: 'title-phrase-first',
      href: '/pages/title-phrase-first',
      title: 'The Seal of the Living God',
      date: '',
      section: '',
      text: 'unrelated',
    },
    {
      kind: 'page',
      slug: 'title-phrase-second',
      href: '/pages/title-phrase-second',
      title: 'The Seal of the Living God',
      date: '',
      section: '',
      text: 'unrelated',
    },
  ];

  const { hits } = searchEntries(entries, 'seal of the living god');
  assert.deepEqual(
    hits.map((hit) => hit.entry.slug),
    ['title-phrase-first', 'title-phrase-second', 'title-terms', 'metadata', 'body']
  );
});

test('filterSearchHits applies kind, section, and inclusive date bounds', () => {
  const { hits } = searchEntries(sampleEntries, 'living');
  assert.deepEqual(
    filterSearchHits(hits, { kind: 'resource' }).map((hit) => hit.entry.slug),
    ['cross-field', 'undated']
  );
  assert.deepEqual(
    filterSearchHits(hits, { section: 'Downloads · Prayers' }).map((hit) => hit.entry.slug),
    ['cross-field', 'undated']
  );
  assert.deepEqual(
    filterSearchHits(hits, { from: '2012-02-20', to: '2012-03-01' }).map((hit) => hit.entry.slug),
    ['exact-hit', 'scattered-words']
  );
  assert.deepEqual(
    filterSearchHits(hits, { from: '2013-04-05' }).map((hit) => hit.entry.slug),
    ['cross-field']
  );
  assert.deepEqual(
    filterSearchHits(hits, {}).map((hit) => hit.entry.slug),
    ['exact-hit', 'scattered-words', 'cross-field', 'undated']
  );
});

test('normalizeSearchDate parses archive date formats and rejects malformed values', () => {
  assert.equal(normalizeSearchDate('Monday, February 20th, 2012 @ 00:20'), '2012-02-20');
  assert.equal(normalizeSearchDate('March 19th, 2014 @ 16:05'), '2014-03-19');
  assert.equal(normalizeSearchDate('Wednesday, May 6th, 2015 @22:31'), '2015-05-06');
  assert.equal(normalizeSearchDate('Jul 7, 2017 at 4:02 PM'), '2017-07-07');
  assert.equal(normalizeSearchDate('February 30th, 2012 @ 10:00'), null);
  assert.equal(normalizeSearchDate('earthquake-in-europe-world-war'), null);
  assert.equal(normalizeSearchDate(''), null);

  assert.equal(isValidIsoDate('2012-02-29'), true);
  assert.equal(isValidIsoDate('2013-02-29'), false);
  assert.equal(isValidIsoDate('2012-13-01'), false);
  assert.equal(isValidIsoDate('not-a-date'), false);
});

test('validateDateRange rejects invalid and reversed ranges', () => {
  assert.equal(validateDateRange('', ''), null);
  assert.equal(validateDateRange('2012-02-20', '2012-02-20'), null);
  assert.equal(validateDateRange('2012-02-20', '2012-03-01'), null);
  assert.match(validateDateRange('not-a-date', ''), /Start date/);
  assert.match(validateDateRange('', '2012-13-01'), /End date/);
  assert.match(validateDateRange('2013-01-01', '2012-01-01'), /on or before/);
});

test('archive search baseline preserves match sets and normalized date coverage', () => {
  const entries = getSearchEntries();
  assert.equal(entries.filter((entry) => entry.dateIso).length, 1569);
  assert.equal(entries.find((entry) => entry.slug === 'intro')?.dateIso, undefined);
  assert.equal(
    entries.find((entry) => entry.slug === 'earthquake-in-europe-world-war')?.dateIso,
    undefined
  );
  assert.equal(
    entries.find((entry) => entry.slug === 'those-who-curse-me-will-be-cursed')?.dateIso,
    '2014-03-19'
  );

  const baseline = [
    ['mercy', 725],
    ['seal of the living god', 97],
    ['"seal of the living god"', 89],
    ['warning', 393],
    ['rosary', 96],
    ['crusade prayer 33', 32],
    ['latin seal of the living god', 2],
    ['2012', 493],
    ['merc', 746],
    ['no-such-term-xyz', 0],
  ];
  for (const [query, count] of baseline) {
    assert.equal(searchEntries(entries, query).hits.length, count, query);
  }
});
