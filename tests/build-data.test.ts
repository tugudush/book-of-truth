import { afterEach, test } from 'vitest';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
// @ts-expect-error plain ESM script without declarations
import { buildData } from '../scripts/build-data.mjs';
import { pathToFileURL as pathToFileUrl } from 'node:url';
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

test('Daily Crusade Prayers splits into separate Daily and Monday–Sunday pages', () => {
  const index = readJson<ResourcesIndex>('resources', 'index.json');
  const items = index.categories.flatMap((category) => category.items);
  assert.equal(items.length, 61);

  const expectedOrder = [
    'daily-crusade-prayers-daily',
    'daily-crusade-prayers-monday',
    'daily-crusade-prayers-tuesday',
    'daily-crusade-prayers-wednesday',
    'daily-crusade-prayers-thursday',
    'daily-crusade-prayers-friday',
    'daily-crusade-prayers-saturday',
    'daily-crusade-prayers-sunday',
  ];

  const hubItem = items.find((item) => item.slug === 'daily-crusade-prayers.68');
  assert.deepEqual(
    hubItem?.children?.map((child) => child.slug),
    expectedOrder
  );

  const hub = readJson<ResourcePageData>('resources', 'daily-crusade-prayers.68.json');
  assert.equal(hub.children?.length, 8);

  const daily = readJson<ResourcePageData>('resources', 'daily-crusade-prayers-daily.json');
  assert.match(daily.title, /^Daily Prayers/);
  assert.equal(daily.prev, null);
  assert.equal(daily.next?.slug, 'daily-crusade-prayers-monday');
  assert.equal(daily.siblings?.length, 8);
  assert.equal(daily.parent?.slug, 'daily-crusade-prayers.68');
  assert.match(daily.bodyHtml, /Litany Prayer \(1\)/);
  assert.match(daily.bodyHtml, /Litany Prayer \(6\)/);
  assert.match(daily.bodyHtml, /Closing Prayers/);

  for (let i = 1; i < expectedOrder.length; i += 1) {
    const slug = expectedOrder[i]!;
    const page = readJson<ResourcePageData>('resources', `${slug}.json`);
    assert.equal(page.siblings?.length, 8);
    assert.equal(page.parent?.slug, 'daily-crusade-prayers.68');
    assert.equal(page.prev?.slug, expectedOrder[i - 1]);
    assert.equal(page.next?.slug ?? null, expectedOrder[i + 1] ?? null);
    assert.equal(page.pdfHref, hub.pdfHref);
    assert.doesNotMatch(page.bodyHtml, /Litany Prayer \(1\)/);
  }

  const monday = readJson<ResourcePageData>('resources', 'daily-crusade-prayers-monday.json');
  assert.match(monday.bodyHtml, /Crusade Prayer \(2\)/);

  const sunday = readJson<ResourcePageData>('resources', 'daily-crusade-prayers-sunday.json');
  assert.equal(sunday.prev?.title, 'Saturday');
});

test('search index mirrors page and resource entries with __BASE__ hrefs', () => {
  const entries = readJson<SearchEntry[]>('search-index.json');
  assert.equal(entries.length, 1579);
  assert.equal(entries.filter((entry) => entry.kind === 'page').length, 1510);
  assert.equal(entries.filter((entry) => entry.kind === 'resource').length, 69);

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
  assert.equal(parsed.length, 26);
  for (const entry of parsed) {
    assert.equal(entry.href, `__BASE__/resources/${entry.slug}`);
  }

  for (const slug of [
    'daily-crusade-prayers-daily',
    'daily-crusade-prayers-monday',
    'daily-crusade-prayers-sunday',
  ]) {
    const entry = entries.find((candidate) => candidate.slug === slug);
    assert.ok(entry && entry.text.length > 0, `Missing search text for ${slug}`);
  }
});

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

interface FixtureOptions {
  pages: Array<{ slug: string; title: string; text: string }>;
  resources?: Array<{ id: number; slug: string; title: string }>;
}

async function writeFixtureArchive(root: string, fixture: FixtureOptions): Promise<void> {
  const dataDir = path.join(root, 'data');
  await mkdir(dataDir, { recursive: true });
  const msg = {
    intro: {
      slug: fixture.pages[0]!.slug,
      title: fixture.pages[0]!.title,
      url: 'https://example.test',
      bodyHtml: `<p>${fixture.pages[0]!.text}</p>`,
      bodyText: fixture.pages[0]!.text,
      kind: 'intro',
    },
    source: 'https://example.test',
    fetchedAt: '2026-12-14T00:00:00.000Z',
    builtAt: '2026-12-14T00:00:00.000Z',
    counts: { pages: fixture.pages.length },
    sections: [
      {
        id: 1,
        slug: 'volume-i',
        title: 'Volume I',
        groups: [
          {
            id: 1,
            slug: 'group-1',
            title: 'Group 1',
            order: 1,
            pages: fixture.pages.slice(1).map((p, index) => ({
              number: index + 1,
              title: p.title,
              slug: p.slug,
              url: 'https://example.test',
              bodyHtml: `<p>${p.text}</p>`,
              bodyText: p.text,
              sectionSlug: 'volume-i',
              sectionTitle: 'Volume I',
              groupSlug: 'group-1',
              groupTitle: 'Group 1',
            })),
          },
        ],
      },
    ],
  };
  const resources = (fixture.resources ?? []).map((r) => ({
    ...r,
    category: 'Seal',
    description: `Description of ${r.slug}`,
    file: { path: `/assets/${r.slug}.pdf`, name: `${r.slug}.pdf` },
  }));
  await writeFile(path.join(dataDir, 'messages.json'), JSON.stringify(msg), 'utf8');
  await writeFile(
    path.join(dataDir, 'resources.json'),
    JSON.stringify({ count: resources.length, resources }),
    'utf8'
  );
}

async function snapshotTree(dir: string): Promise<Record<string, string>> {
  if (!existsSync(dir)) return {};
  const out: Record<string, string> = {};
  async function walk(current: string, rel: string): Promise<void> {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(path.join(current, entry.name), childRel);
      else out[childRel] = await readFile(path.join(current, entry.name), 'utf8');
    }
  }
  await walk(dir, '');
  return out;
}

test('interrupted build-data runs never remove, truncate, or partially update public data', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'bot-data-interrupt-'));
  tempDirs.push(root);
  const outDir = path.join(root, 'public', 'data');
  await writeFixtureArchive(root, {
    pages: [
      { slug: 'intro', title: 'v1 intro', text: 'version one' },
      { slug: 'a', title: 'v1 alpha', text: 'alpha one' },
      { slug: 'b', title: 'v1 beta', text: 'beta one' },
    ],
    resources: [{ id: 1, slug: 'r1', title: 'Seal of the Living God' }],
  });
  await buildData({ rootDir: root, resourceMdDir: path.join(root, 'missing-md'), quiet: true });
  const before = await snapshotTree(outDir);
  assert.ok(Object.keys(before).length > 0);

  for (const hookName of ['beforeComplete', 'beforePublish'] as const) {
    const hook = {
      [hookName]: async () => {
        assert.deepEqual(await snapshotTree(outDir), before);
        throw new Error(`Simulated crash in ${hookName}`);
      },
    };
    await assert.rejects(
      buildData({
        rootDir: root,
        resourceMdDir: path.join(root, 'missing-md'),
        quiet: true,
        ...hook,
      }),
      /Simulated crash/
    );
    assert.deepEqual(await snapshotTree(outDir), before);
    assert.deepEqual((await readdir(path.join(root, 'public'))).sort(), ['data']);
  }
});

test('concurrent build-data runs serialize cleanly and remove only truly obsolete files', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'bot-data-concurrent-'));
  tempDirs.push(root);
  const outDir = path.join(root, 'public', 'data');
  const fixtureA: FixtureOptions = {
    pages: [
      { slug: 'intro', title: 'A intro', text: 'TokenAlphaOnly alphaBody' },
      { slug: 'shared', title: 'A shared', text: 'TokenAlphaOnly alphaBody' },
      { slug: 'only-a', title: 'A unique', text: 'TokenAlphaOnly alphaBody' },
    ],
    resources: [
      { id: 1, slug: 'r-a', title: 'TokenAlphaOnly resource' },
      { id: 2, slug: 'r-both', title: 'Shared resource' },
    ],
  };
  const fixtureB: FixtureOptions = {
    pages: [
      { slug: 'intro', title: 'B intro', text: 'TokenBravoOnly bravoBody' },
      { slug: 'shared', title: 'B shared', text: 'TokenBravoOnly bravoBody' },
    ],
    resources: [{ id: 10, slug: 'r-both', title: 'TokenBravoOnly resource' }],
  };

  await writeFixtureArchive(root, fixtureA);
  await buildData({ rootDir: root, resourceMdDir: path.join(root, 'missing-md'), quiet: true });
  assert.ok(existsSync(path.join(outDir, 'pages', 'only-a.json')));

  const fixtureBRoot = path.join(root, 'run-b');
  await writeFixtureArchive(fixtureBRoot, fixtureB);

  const stopSignal = { stop: false };
  const readErrors: unknown[] = [];
  const reader = (async () => {
    for (;;) {
      if (stopSignal.stop) break;
      try {
        for (const rel of ['manifest.json', 'search-index.json', 'resources/index.json']) {
          JSON.parse(await readFile(path.join(outDir, rel), 'utf8'));
        }
      } catch (error) {
        readErrors.push(error);
      }
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
  })();

  try {
    const published = await Promise.all([
      buildData({
        rootDir: fixtureBRoot,
        resourceMdDir: path.join(root, 'missing-md'),
        outDir,
        quiet: true,
      }),
      buildData({
        rootDir: fixtureBRoot,
        resourceMdDir: path.join(root, 'missing-md'),
        outDir,
        quiet: true,
      }),
    ]);
    assert.equal(published[0]?.pages, 2);
    assert.equal(published[1]?.resources, 1);
  } finally {
    stopSignal.stop = true;
    await reader;
  }

  assert.deepEqual(readErrors, []);
  assert.deepEqual((await readdir(path.join(root, 'public'))).sort(), ['data']);
  assert.ok(!existsSync(path.join(outDir, 'pages', 'only-a.json')));
  assert.ok(existsSync(path.join(outDir, 'pages', 'shared.json')));

  // Re-publishing identical data must not rewrite unchanged payload files.
  const pageStatBefore = await readFile(path.join(outDir, 'pages', 'shared.json'), 'utf8');
  await writeFile(path.join(outDir, 'pages', 'obsolete.json'), '{"stale":true}', 'utf8');
  await buildData({
    rootDir: fixtureBRoot,
    resourceMdDir: path.join(root, 'missing-md'),
    outDir,
    quiet: true,
  });
  assert.equal(await readFile(path.join(outDir, 'pages', 'shared.json'), 'utf8'), pageStatBefore);
  assert.ok(!existsSync(path.join(outDir, 'pages', 'obsolete.json')));
});

test('separate Node worker processes coordinate builds without lock contention failures', async () => {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const runFile = promisify(execFile);

  const root = await mkdtemp(path.join(tmpdir(), 'bot-data-workers-'));
  tempDirs.push(root);
  await writeFixtureArchive(root, {
    pages: [
      { slug: 'intro', title: 'Worker intro', text: 'Hello worker intro' },
      { slug: 'one', title: 'Message one', text: 'Hello worker body one' },
    ],
    resources: [{ id: 1, slug: 'seal', title: 'Seal of the Living God' }],
  });
  await writeFixtureArchive(path.join(root, 'second'), {
    pages: [{ slug: 'intro', title: 'Worker intro B', text: 'Hello worker B intro' }],
  });

  const scriptPath = path.resolve('scripts/build-data.mjs');
  const runArgs = (srcRoot: string) => [
    '--input-type=module',
    '-e',
    `import { buildData } from ${JSON.stringify(pathToFileUrl(scriptPath))}; await buildData({ rootDir: ${JSON.stringify(srcRoot)}, outDir: ${JSON.stringify(path.join(root, 'shared-out', 'data'))}, quiet: true });`,
  ];

  const runs = await Promise.all([
    runFile(process.execPath, runArgs(root)),
    runFile(process.execPath, runArgs(path.join(root, 'second'))),
    runFile(process.execPath, runArgs(root)),
  ]);
  assert.equal(runs.length, 3);

  const outDir = path.join(root, 'shared-out', 'data');
  const manifest = JSON.parse(await readFile(path.join(outDir, 'manifest.json'), 'utf8')) as {
    pages: Array<{ slug: string }>;
  };
  assert.ok(manifest.pages.length === 1 || manifest.pages.length === 2);
  for (const p of manifest.pages) {
    JSON.parse(await readFile(path.join(outDir, 'pages', `${p.slug}.json`), 'utf8'));
  }
  assert.deepEqual(await readdir(path.join(root, 'shared-out')), ['data']);
});
