import { test } from 'vitest';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { localiseBodyHtml, resolveExternalUrl, withBase } from '../src/lib/paths.ts';
import {
  extractResourceBodyMarkdown,
  markdownToPlainText,
  renderResourceMarkdown,
} from '../src/lib/markdown.ts';
import {
  getMessagesArchive,
  getOrderedPages,
  getResources,
  getSearchEntries,
} from '../src/lib/archive.ts';

test('withBase joins paths cleanly', () => {
  assert.equal(withBase('', '/'), '/');
  assert.equal(withBase('pages/intro', '/'), '/pages/intro');
  assert.equal(withBase('/pages/intro', '/bot/'), '/bot/pages/intro');
});

test('localiseBodyHtml rewrites internal page links and preserves external links', () => {
  const input =
    '<p>From <a href="pages/first-message-from-the-virgin-mary/">1 First Message</a> and ' +
    '<a href="https://www.botmission.org/index.php?pages/intro/">Intro</a> and ' +
    '<a href="https://example.com/ref">Ref</a></p>';
  const output = localiseBodyHtml(input, '/');
  assert.match(output, /href="\/pages\/first-message-from-the-virgin-mary"/);
  assert.match(output, /href="\/pages\/intro"/);
  assert.match(output, /href="https:\/\/example\.com\/ref"/);
  assert.equal(
    resolveExternalUrl('index.php?resources/'),
    'https://www.botmission.org/index.php?resources/'
  );
});

test('extractResourceBodyMarkdown strips generated header block', () => {
  const md = '# Title\n\n**Category:** Test\n\n---\n\nBody paragraph.\n';
  assert.equal(extractResourceBodyMarkdown(md), 'Body paragraph.');
});

test('renderResourceMarkdown shifts headings, resolves resource images, and escapes HTML', () => {
  const md = [
    '# Section',
    '',
    'Line one.',
    'Line two <script>alert(1)</script>.',
    '',
    '- First **item**',
    '',
    '![Seal](img/abc123.png)',
  ].join('\n');

  const html = renderResourceMarkdown(md, '/');
  assert.match(html, /<h2>Section<\/h2>/);
  assert.match(html, /<p>Line one\.<br>Line two &lt;script&gt;alert\(1\)&lt;\/script&gt;\.<\/p>/);
  assert.match(html, /<ul><li>First <strong>item<\/strong><\/li><\/ul>/);
  assert.match(
    html,
    /<figure class="res-img"><img src="\/resources\/img\/abc123\.png" alt="Seal" loading="lazy"><\/figure>/
  );
  assert.equal(
    markdownToPlainText('# Heading\n![x](img/a.png)\nhello   world'),
    'Heading hello world'
  );
});

test('archive data loads all 1510 pages and 61 resources with continuous prev/next links', () => {
  const archive = getMessagesArchive();
  assert.equal(archive.counts.pages, 1510);
  assert.equal(archive.sections.length, 8);

  const ordered = getOrderedPages();
  assert.equal(ordered.length, 1510);
  assert.equal(ordered[0].page.slug, 'intro');
  assert.equal(ordered[0].prev, null);
  assert.ok(ordered[0].next);
  assert.equal(ordered[1].prev?.slug, 'intro');
  assert.equal(ordered[ordered.length - 1].next, null);

  const resources = getResources('/');
  assert.equal(resources.length, 61);
  for (const r of resources) {
    assert.ok(r.hasMarkdown, `Missing markdown for ${r.slug}`);
    assert.ok(r.pdfHref, `Missing PDF href for ${r.slug}`);
    const publicPdf = path.join(process.cwd(), 'public', r.pdfHref.replace(/^\//, ''));
    assert.ok(existsSync(publicPdf), `Synced PDF missing: ${publicPdf}`);
  }

  const searchEntries = getSearchEntries('/');
  assert.equal(searchEntries.length, 1571);
});

test('Seal of the Living God resources download PDFs directly instead of using parsed pages', () => {
  const resources = getResources('/');
  const direct = resources.filter((r) => r.directDownload);
  const parsed = resources.filter((r) => !r.directDownload);

  assert.equal(direct.length, 43);
  assert.equal(parsed.length, 18);

  const searchBySlug = new Map(
    getSearchEntries('/')
      .filter((entry) => entry.kind === 'resource')
      .map((entry) => [entry.slug, entry])
  );

  for (const r of direct) {
    assert.match(r.title, /seal of (?:the )?living god/i);
    assert.ok(r.pdfHref, `Missing PDF href for ${r.slug}`);
    const entry = searchBySlug.get(r.slug);
    assert.equal(entry?.href, r.pdfHref);
    assert.equal(entry?.download, r.file?.name);
  }

  for (const r of parsed) {
    assert.doesNotMatch(r.title, /seal of (?:the )?living god/i);
    const entry = searchBySlug.get(r.slug);
    assert.equal(entry?.href, `/resources/${r.slug}`);
    assert.equal(entry?.download, undefined);
  }
});
