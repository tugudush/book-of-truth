// Splits the frozen archive snapshots (data/*.json + book-of-truth/resources/*.md)
// into small per-route JSON files under public/data/ so the SPA never bundles
// the 13 MB messages snapshot. Base-path-independent links are emitted with a
// `__BASE__` token that the client resolves with import.meta.env.BASE_URL.
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  extractResourceBodyMarkdown,
  markdownToPlainText,
  renderResourceMarkdown,
} from '../src/lib/markdown.ts';
import { localiseBodyHtml, withBase } from '../src/lib/paths.ts';
import { normalizeSearchDate } from '../src/lib/dates.ts';
import { formatMessageTitle } from '../src/lib/formatTitle.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const RESOURCE_MD_DIR = path.join(ROOT, 'book-of-truth', 'resources');
const OUT_DIR = path.join(ROOT, 'public', 'data');
const BASE_TOKEN = '__BASE__';
const SEAL_OF_LIVING_GOD_RE = /seal of (?:the )?living god/i;

function searchDateFields(rawDate) {
  const date = rawDate || '';
  const dateIso = normalizeSearchDate(date);
  return dateIso ? { date, dateIso } : { date };
}

async function writeJson(filePath, value) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, JSON.stringify(value), 'utf8');
}

function toManifestPage(page) {
  return {
    slug: page.slug,
    number: page.number ?? null,
    title: page.title,
    date: page.date ?? null,
    ...(page.kind === 'intro' ? { kind: 'intro' } : {}),
    ...(page.sectionSlug ? { sectionSlug: page.sectionSlug } : {}),
    ...(page.sectionTitle ? { sectionTitle: page.sectionTitle } : {}),
    ...(page.groupSlug ? { groupSlug: page.groupSlug } : {}),
    ...(page.groupTitle ? { groupTitle: page.groupTitle } : {}),
    ...(page.groupDirect ? { groupDirect: true } : {}),
  };
}

async function main() {
  const archive = JSON.parse(await readFile(path.join(DATA_DIR, 'messages.json'), 'utf8'));
  const resourcesArchive = JSON.parse(
    await readFile(path.join(DATA_DIR, 'resources.json'), 'utf8')
  );

  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(path.join(OUT_DIR, 'pages'), { recursive: true });
  await mkdir(path.join(OUT_DIR, 'resources'), { recursive: true });

  // --- ordered pages + prev/next -------------------------------------------------
  const ordered = [{ ...archive.intro, title: formatMessageTitle(archive.intro.title) }];
  for (const section of archive.sections) {
    for (const group of section.groups) {
      for (const page of group.pages) {
        ordered.push({ ...page, title: formatMessageTitle(page.title) });
      }
    }
  }
  const neighbours = new Map();
  ordered.forEach((page, index) => {
    const prev = ordered[index - 1];
    const next = ordered[index + 1];
    neighbours.set(page.slug, {
      prev: prev ? { slug: prev.slug, title: prev.title } : null,
      next: next ? { slug: next.slug, title: next.title } : null,
    });
  });

  // --- manifest ------------------------------------------------------------------
  const manifest = {
    source: archive.source,
    fetchedAt: archive.fetchedAt,
    builtAt: archive.builtAt,
    counts: archive.counts,
    introSlug: archive.intro.slug,
    resourceCount: resourcesArchive.count ?? resourcesArchive.resources.length,
    pages: ordered.map(toManifestPage),
    sections: archive.sections.map((section) => ({
      id: section.id,
      slug: section.slug,
      title: section.title,
      ...(section.description ? { description: section.description } : {}),
      groups: section.groups.map((group) => ({
        id: group.id,
        slug: group.slug,
        title: group.title,
        order: group.order,
        ...(group.direct ? { direct: true } : {}),
        pages: group.pages.map((page) => page.slug),
      })),
    })),
  };
  await writeJson(path.join(OUT_DIR, 'manifest.json'), manifest);

  // --- per-page payloads -----------------------------------------------------------
  for (const page of ordered) {
    const { prev, next } = neighbours.get(page.slug);
    const payload = {
      ...toManifestPage(page),
      url: page.url,
      bodyHtml: localiseBodyHtml(page.bodyHtml, BASE_TOKEN),
      prev,
      next,
    };
    await writeJson(path.join(OUT_DIR, 'pages', `${page.slug}.json`), payload);
  }

  // --- resources --------------------------------------------------------------------
  const mdFiles = existsSync(RESOURCE_MD_DIR)
    ? (await readdir(RESOURCE_MD_DIR)).filter((f) => f.endsWith('.md') && f !== 'README.md')
    : [];
  const mdByPrefix = new Map();
  for (const file of mdFiles) {
    const match = file.match(/^(\d{3})\s+-\s+/);
    if (match) mdByPrefix.set(match[1], path.join(RESOURCE_MD_DIR, file));
  }

  const resourceSearchEntries = [];
  const categories = new Map();
  for (const resource of resourcesArchive.resources) {
    const prefix = String(resource.id).padStart(3, '0');
    const mdFile = mdByPrefix.get(prefix);
    const hasMarkdown = Boolean(mdFile && existsSync(mdFile));
    const bodyMarkdown =
      hasMarkdown && mdFile ? extractResourceBodyMarkdown(await readFile(mdFile, 'utf8')) : '';
    const bodyHtml = hasMarkdown ? renderResourceMarkdown(bodyMarkdown, BASE_TOKEN) : '';
    const bodyText = hasMarkdown ? markdownToPlainText(bodyMarkdown) : resource.description || '';
    const pdfHref = resource.file
      ? withBase(`resources/files/${path.basename(resource.file.path)}`, BASE_TOKEN)
      : null;
    const directDownload = Boolean(pdfHref && SEAL_OF_LIVING_GOD_RE.test(resource.title));

    const page = {
      ...resource,
      hasMarkdown,
      bodyHtml,
      pdfHref,
      directDownload,
    };
    await writeJson(path.join(OUT_DIR, 'resources', `${resource.slug}.json`), page);

    const category = resource.category || 'Other';
    const item = {
      id: resource.id,
      slug: resource.slug,
      title: resource.title,
      ...(resource.category ? { category: resource.category } : {}),
      ...(resource.date ? { date: resource.date } : {}),
      ...(resource.fileInfo ? { fileInfo: resource.fileInfo } : {}),
      pdfHref,
      directDownload,
      hasMarkdown,
      ...(resource.file?.name ? { fileName: resource.file.name } : {}),
    };
    const list = categories.get(category) ?? [];
    list.push(item);
    categories.set(category, list);

    resourceSearchEntries.push({
      kind: 'resource',
      slug: resource.slug,
      href:
        directDownload && pdfHref ? pdfHref : withBase(`resources/${resource.slug}`, BASE_TOKEN),
      title: resource.title,
      ...searchDateFields(resource.date),
      section: `Downloads · ${category}`,
      text: bodyText || resource.description || '',
      ...(directDownload && pdfHref && resource.file?.name ? { download: resource.file.name } : {}),
    });
  }

  await writeJson(path.join(OUT_DIR, 'resources', 'index.json'), {
    count: resourcesArchive.count ?? resourcesArchive.resources.length,
    categories: Array.from(categories.entries()).map(([name, items]) => ({ name, items })),
  });

  // --- search index ------------------------------------------------------------------
  const pageSearchEntries = ordered.map((page) => ({
    kind: 'page',
    slug: page.slug,
    href: withBase(`pages/${page.slug}`, BASE_TOKEN),
    title: page.number ? `${page.number} ${page.title}` : page.title,
    ...searchDateFields(page.date),
    section: page.sectionTitle || (page.kind === 'intro' ? 'Introduction' : ''),
    text: page.bodyText,
  }));
  await writeJson(path.join(OUT_DIR, 'search-index.json'), [
    ...pageSearchEntries,
    ...resourceSearchEntries,
  ]);

  console.log(
    `Built public/data: ${ordered.length} pages, ${resourcesArchive.resources.length} resources (${categories.size} categories), search index with ${pageSearchEntries.length + resourceSearchEntries.length} entries.`
  );
}

await main();
