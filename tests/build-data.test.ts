import { test } from 'vitest';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { localiseBodyHtml, resolveExternalUrl, withBase } from '../src/lib/paths.ts';
import {
  extractResourceBodyMarkdown,
  markdownToPlainText,
  renderResourceMarkdown,
} from '../src/lib/markdown.ts';
import type {
  ArchiveManifest,
  PageData,
  ResourcePageData,
  ResourcesIndex,
  SearchEntry,
} from '../src/lib/types.ts';

const DATA_DIR = path.join(process.cwd(), 'public', 'data');

function readJson<T>(...parts: string[]): T {
  return JSON.parse(readFileSync(path.join(DATA_DIR, ...parts), 'utf8')) as T;
}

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

  const tokenised = localiseBodyHtml(input, '__BASE__');
  assert.match(tokenised, /href="__BASE__\/pages\/first-message-from-the-virgin-mary"/);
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

test('manifest lists all 1510 pages, 8 sections, and a continuous archive order', () => {
  const manifest = readJson<ArchiveManifest>('manifest.json');
  assert.equal(manifest.counts.pages, 1510);
  assert.equal(manifest.sections.length, 8);
  assert.equal(manifest.introSlug, 'intro');
  assert.equal(manifest.pages.length, 1510);
  assert.equal(manifest.pages[0].slug, 'intro');
  assert.equal(manifest.pages[0].kind, 'intro');
  assert.equal(new Set(manifest.pages.map((page) => page.slug)).size, 1510);

  const sectionPages = manifest.sections.flatMap((section) =>
    section.groups.flatMap((group) => group.pages)
  );
  assert.equal(sectionPages.length, 1509);
  assert.deepEqual(
    manifest.pages.slice(1).map((page) => page.slug),
    sectionPages
  );
});

test('page payloads carry localised HTML, prev/next, and no search-only fields', () => {
  const pageFiles = readdirSync(path.join(DATA_DIR, 'pages')).filter((f) => f.endsWith('.json'));
  assert.equal(pageFiles.length, 1510);

  const intro = readJson<PageData>('pages', 'intro.json');
  assert.equal(intro.prev, null);
  assert.ok(intro.next);
  assert.equal(intro.next?.slug, 'first-message-from-the-virgin-mary');
  assert.match(intro.bodyHtml, /href="__BASE__\/pages\/first-message-from-the-virgin-mary"/);
  assert.equal('bodyMarkdown' in intro, false);
  assert.equal('bodyText' in intro, false);

  const second = readJson<PageData>('pages', 'first-message-from-the-virgin-mary.json');
  assert.equal(second.prev?.slug, 'intro');
  assert.ok(second.next);
  assert.ok(second.bodyHtml.length > 0);

  const manifest = readJson<ArchiveManifest>('manifest.json');
  const lastSlug = manifest.pages[manifest.pages.length - 1].slug;
  const last = readJson<PageData>('pages', `${lastSlug}.json`);
  assert.equal(last.next, null);
  assert.ok(last.prev);
});

test('resources index and payloads match the snapshot and ship PDFs from assets/', () => {
  const index = readJson<ResourcesIndex>('resources', 'index.json');
  assert.equal(index.count, 61);
  const items = index.categories.flatMap((category) => category.items);
  assert.equal(items.length, 61);

  const direct = items.filter((item) => item.directDownload);
  const parsed = items.filter((item) => !item.directDownload);
  assert.equal(direct.length, 43);
  assert.equal(parsed.length, 18);

  for (const item of items) {
    assert.ok(item.hasMarkdown, `Missing markdown for ${item.slug}`);
    assert.ok(item.pdfHref, `Missing PDF href for ${item.slug}`);
    assert.match(item.pdfHref, /^__BASE__\/resources\/files\//);
    const sourcePdf = path.join(
      process.cwd(),
      'assets',
      'resources',
      'files',
      path.basename(item.pdfHref.replace('__BASE__/resources/files/', ''))
    );
    assert.ok(existsSync(sourcePdf), `Source PDF missing: ${sourcePdf}`);
  }

  for (const item of direct) {
    assert.match(item.title, /seal of (?:the )?living god/i);
  }
  for (const item of parsed) {
    assert.doesNotMatch(item.title, /seal of (?:the )?living god/i);
    const payload = readJson<ResourcePageData>('resources', `${item.slug}.json`);
    assert.ok(payload.bodyHtml.length > 0);
    assert.equal(payload.hasMarkdown, true);
  }
});

test('search index mirrors page and resource entries with __BASE__ hrefs', () => {
  const entries = readJson<SearchEntry[]>('search-index.json');
  assert.equal(entries.length, 1571);
  assert.equal(entries.filter((entry) => entry.kind === 'page').length, 1510);
  assert.equal(entries.filter((entry) => entry.kind === 'resource').length, 61);

  const intro = entries.find((entry) => entry.slug === 'intro');
  assert.equal(intro?.href, '__BASE__/pages/intro');
  assert.equal(intro?.section, 'Introduction');

  const resources = entries.filter((entry) => entry.kind === 'resource');
  const direct = resources.filter((entry) => entry.download);
  assert.equal(direct.length, 43);
  for (const entry of direct) {
    assert.match(entry.href, /^__BASE__\/resources\/files\//);
  }
  const parsed = resources.filter((entry) => !entry.download);
  assert.equal(parsed.length, 18);
  for (const entry of parsed) {
    assert.equal(entry.href, `__BASE__/resources/${entry.slug}`);
  }
});
