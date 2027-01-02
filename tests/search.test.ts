// @ts-nocheck -- ported from a node:test JS suite; types are checked in app code
import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  buildSnippet,
  filterSearchHits,
  highlightTerms,
  parseSearchTerms,
  searchEntries,
  suggestQueryCorrection,
  validateDateRange,
  damerauLevenshtein,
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

test('search, snippets, and highlights treat thousands separators as optional', () => {
  const entries = [
    {
      kind: 'page',
      slug: 'comma',
      href: '/pages/comma',
      title: 'The reign of 1,000 years',
      date: '',
      section: 'Volume I',
      text: 'Peace on Earth for 1,000 years and 10,000 days.',
    },
    {
      kind: 'page',
      slug: 'plain',
      href: '/pages/plain',
      title: 'Paradise',
      date: '',
      section: 'Volume II',
      text: 'Lasts 1000 years and 10000 days, plus 1,000,000 graces.',
    },
  ];

  assert.deepEqual(
    searchEntries(entries, '1000').hits.map((h) => h.entry.slug),
    ['comma', 'plain']
  );
  assert.deepEqual(
    searchEntries(entries, '1,000').hits.map((h) => h.entry.slug),
    ['comma', 'plain']
  );
  assert.deepEqual(
    searchEntries(entries, '"1000 years"').hits.map((h) => h.entry.slug),
    ['comma', 'plain']
  );
  assert.deepEqual(
    searchEntries(entries, '1000000').hits.map((h) => h.entry.slug),
    ['plain']
  );
  assert.deepEqual(
    searchEntries(entries, '1,000,000').hits.map((h) => h.entry.slug),
    ['plain']
  );

  const snippet = buildSnippet('Peacemakers reign for 1,000 years in glory.', ['1000 years']);
  assert.equal(snippet.matched, true);
  assert.match(snippet.text, /1,000 years/);
  assert.equal(
    highlightTerms('Reign for 1,000 years and 1000 days', ['1000 years']),
    'Reign for <mark>1,000 years</mark> and 1000 days'
  );
  assert.equal(
    highlightTerms('Costs $1,000 (or $1000)', ['$1,000']),
    'Costs <mark>$1,000</mark> (or <mark>$1000</mark>)'
  );

  assert.deepEqual(
    searchEntries(entries, 'thousand')
      .hits.map((h) => h.entry.slug)
      .sort(),
    ['comma', 'plain']
  );
  assert.equal(
    highlightTerms('A thousand years and thousands more; 2,000 later', ['1000']),
    'A <mark>thousand</mark> years and <mark>thousands</mark> more; 2,000 later'
  );
  assert.equal(
    buildSnippet('Written thousands upon a thousand years ago.', ['1000']).matched,
    true
  );
});

test('spelling equivalents match both US and UK forms and highlight the actual text', () => {
  const entries = [
    {
      kind: 'page',
      slug: 'a',
      href: '/a',
      title: 'Saviour',
      date: '',
      section: '',
      text: 'Our Saviour has honour and favour.',
    },
    {
      kind: 'page',
      slug: 'b',
      href: '/b',
      title: 'Savior',
      date: '',
      section: '',
      text: 'The savior honors us with grace.',
    },
  ];
  assert.deepEqual(
    searchEntries(entries, 'savior')
      .hits.map((h) => h.entry.slug)
      .sort(),
    ['a', 'b']
  );
  assert.deepEqual(
    searchEntries(entries, '"our savior"').hits.map((h) => h.entry.slug),
    ['a']
  );
  assert.deepEqual(
    searchEntries(entries, 'honour')
      .hits.map((h) => h.entry.slug)
      .sort(),
    ['a', 'b']
  );
  assert.equal(
    highlightTerms('Saviour of my Saviour', ['savior']),
    '<mark>Saviour</mark> of my <mark>Saviour</mark>'
  );
});

test('accent, diacritic, dash, and curly-apostrophe normalization preserve offsets', () => {
  const entries = [
    {
      kind: 'page',
      slug: 'accents',
      href: '/a',
      title: '',
      date: '',
      section: '',
      text: 'María’s café proclaimed God’s love—eternal.',
    },
    {
      kind: 'page',
      slug: 'plain',
      href: '/b',
      title: '',
      date: '',
      section: '',
      text: "Marias cafe proclaimed God's love-eternal.",
    },
  ];
  assert.deepEqual(
    searchEntries(entries, "Maria's").hits.map((h) => h.entry.slug),
    ['accents']
  );
  assert.deepEqual(
    searchEntries(entries, 'cafe').hits.map((h) => h.entry.slug),
    ['accents', 'plain']
  );
  assert.deepEqual(
    searchEntries(entries, 'love eternal')
      .hits.map((h) => h.entry.slug)
      .sort(),
    ['accents', 'plain']
  );
  assert.equal(highlightTerms('God’s love—eternal', ['God’s']), '<mark>God’s</mark> love—eternal');
  assert.equal(
    highlightTerms("Accents: María & God's", ['maria', "god's"]),
    "Accents: <mark>María</mark> &amp; <mark>God's</mark>"
  );
});

test('query operators support OR groups, exclusions, and trailing star prefixes', () => {
  const entries = [
    {
      kind: 'page',
      slug: 'mercy-only',
      href: '',
      title: '',
      date: '',
      section: '',
      text: 'Divine mercy overflows.',
    },
    {
      kind: 'page',
      slug: 'pity-sheep',
      href: '',
      title: '',
      date: '',
      section: '',
      text: 'Have pity on the sheep.',
    },
    {
      kind: 'page',
      slug: 'mercy-sheep',
      href: '',
      title: '',
      date: '',
      section: '',
      text: 'Mercy for the sheep and mercy alone.',
    },
  ];
  assert.deepEqual(
    searchEntries(entries, 'sheep mercy').hits.map((h) => h.entry.slug),
    ['mercy-sheep']
  );
  assert.deepEqual(
    searchEntries(entries, 'mercy OR pity')
      .hits.map((h) => h.entry.slug)
      .sort(),
    ['mercy-only', 'mercy-sheep', 'pity-sheep']
  );
  assert.deepEqual(
    searchEntries(entries, 'mercy OR pity sheep')
      .hits.map((h) => h.entry.slug)
      .sort(),
    ['mercy-sheep', 'pity-sheep']
  );
  const excluded = searchEntries(entries, 'mercy -sheep');
  assert.deepEqual(
    excluded.hits.map((h) => h.entry.slug),
    ['mercy-only']
  );
  assert.deepEqual(excluded.terms, ['mercy']);
  assert.deepEqual(
    searchEntries(entries, 'mercy -"Divine mercy"').hits.map((h) => h.entry.slug),
    ['mercy-sheep']
  );
  assert.deepEqual(
    searchEntries(entries, 'merc*')
      .hits.map((h) => h.entry.slug)
      .sort(),
    ['mercy-only', 'mercy-sheep']
  );
  // Lowercase "or" remains an ordinary required word (only uppercase OR is an operator).
  assert.deepEqual(searchEntries(entries, 'mercy or pity').hits, []);
});

test('typo suggestions find close high-frequency corpus words via Damerau-Levenshtein', () => {
  assert.equal(damerauLevenshtein('savoiur', 'saviour'), 1);
  assert.equal(damerauLevenshtein('kitten', 'sitting'), 3);
  assert.equal(damerauLevenshtein('abc', 'abcdefg', 2), 3);

  const text = Array(20)
    .fill('Our Saviour pours infinite mercy and tenderness on souls.')
    .join(' ');
  const entries = [
    { kind: 'page', slug: 'p', href: '', title: 'Saviour', date: '', section: '', text },
  ];
  assert.equal(suggestQueryCorrection(entries, 'savoiur'), 'saviour');
  assert.equal(suggestQueryCorrection(entries, 'tendernese'), 'tenderness');
  assert.equal(suggestQueryCorrection(entries, 'mercy'), null);
  assert.equal(suggestQueryCorrection(entries, 'savoiur phrase'), null);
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
  assert.equal(entries.filter((entry) => entry.dateIso).length, 1577);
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
    ['mercy', 732],
    ['seal of the living god', 103],
    ['"seal of the living god"', 95],
    ['warning', 399],
    ['rosary', 102],
    ['crusade prayer 33', 38],
    ['latin seal of the living god', 2],
    ['2012', 493],
    ['merc', 753],
    ['no-such-term-xyz', 0],
  ];
  for (const [query, count] of baseline) {
    assert.equal(searchEntries(entries, query).hits.length, count, query);
  }

  const plainCount = searchEntries(entries, '1000').hits.length;
  const commaCount = searchEntries(entries, '1,000').hits.length;
  assert.ok(plainCount > 0);
  assert.equal(plainCount, commaCount);
  assert.equal(
    searchEntries(entries, '"1000 years"').hits.length,
    searchEntries(entries, '"1,000 years"').hits.length
  );
  assert.ok(searchEntries(entries, '"1000 years"').hits.length > 0);

  const wordThousandHits = searchEntries(entries, 'thousand').hits.length;
  const numericThousandHits = searchEntries(entries, '1000').hits.length;
  assert.ok(numericThousandHits > 23);
  assert.equal(wordThousandHits, numericThousandHits);
  assert.equal(searchEntries(entries, '1,000').hits.length, numericThousandHits);
});
