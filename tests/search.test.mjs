import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSnippet,
  highlightTerms,
  parseSearchTerms,
  searchEntries,
} from '../src/lib/search.ts';

const sampleEntries = [
  {
    kind: 'page',
    slug: 'exact-hit',
    href: '/pages/exact-hit',
    title: 'Seal of the Living God',
    date: '2012-02-20',
    section: 'Crusade Prayers',
    text: 'Pray for the Seal of the Living God and trust in mercy.',
  },
  {
    kind: 'page',
    slug: 'scattered-words',
    href: '/pages/scattered-words',
    title: 'God and the Living Word',
    date: '2012-03-01',
    section: 'Volume II',
    text: 'A seal was placed upon the living water by God.',
  },
  {
    kind: 'resource',
    slug: 'cross-field',
    href: '/resources/cross-field',
    title: 'Living Prayer',
    date: '2013-04-05',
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

  assert.equal(
    highlightTerms('Mark <script> & "Seal of the Living God"', ['mark', 'amp', 'living god']),
    '<mark>Mark</mark> &lt;script&gt; &amp; &quot;Seal of the <mark>Living God</mark>&quot;'
  );
  assert.equal(
    highlightTerms('The Seal of the Living God', ['seal', 'seal of the living god']),
    'The <mark>Seal of the Living God</mark>'
  );
});
