import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  extractResourceBodyMarkdown,
  markdownToPlainText,
  renderResourceMarkdown,
} from './markdown.ts';
import { withBase } from './paths.ts';
import { normalizeSearchDate } from './dates.ts';
import type {
  EnrichedResource,
  MessagePage,
  MessagesArchive,
  PageNeighbour,
  ResourcesArchive,
  SearchEntry,
  Section,
} from './types.ts';

const ROOT = process.cwd();
const MESSAGES_PATH = path.join(ROOT, 'data', 'messages.json');
const RESOURCES_PATH = path.join(ROOT, 'data', 'resources.json');
const RESOURCE_MD_DIR = path.join(ROOT, 'book-of-truth', 'resources');
const SEAL_OF_LIVING_GOD_RE = /seal of (?:the )?living god/i;

export function isDirectDownloadResource(
  resource: Pick<EnrichedResource, 'title' | 'pdfHref'>
): boolean {
  return Boolean(resource.pdfHref && SEAL_OF_LIVING_GOD_RE.test(resource.title));
}

let cachedMessages: MessagesArchive | null = null;
let cachedResourcesArchive: ResourcesArchive | null = null;
let cachedEnrichedResources: EnrichedResource[] | null = null;

export function getMessagesArchive(): MessagesArchive {
  if (!cachedMessages) {
    cachedMessages = JSON.parse(readFileSync(MESSAGES_PATH, 'utf8')) as MessagesArchive;
  }
  return cachedMessages;
}

export function getSections(): Section[] {
  return getMessagesArchive().sections;
}

export function getOrderedPages(): Array<{
  page: MessagePage;
  prev: PageNeighbour | null;
  next: PageNeighbour | null;
}> {
  const archive = getMessagesArchive();
  const ordered: MessagePage[] = [archive.intro];
  for (const section of archive.sections) {
    for (const group of section.groups) {
      for (const page of group.pages) {
        ordered.push(page);
      }
    }
  }

  return ordered.map((page, index) => {
    const prevPage = ordered[index - 1];
    const nextPage = ordered[index + 1];
    return {
      page,
      prev: prevPage ? { slug: prevPage.slug, title: prevPage.title } : null,
      next: nextPage ? { slug: nextPage.slug, title: nextPage.title } : null,
    };
  });
}

export function getResourcesArchive(): ResourcesArchive | null {
  if (!existsSync(RESOURCES_PATH)) return null;
  if (!cachedResourcesArchive) {
    cachedResourcesArchive = JSON.parse(readFileSync(RESOURCES_PATH, 'utf8')) as ResourcesArchive;
  }
  return cachedResourcesArchive;
}

export function getResources(base = '/'): EnrichedResource[] {
  if (cachedEnrichedResources && base === '/') return cachedEnrichedResources;

  const archive = getResourcesArchive();
  if (!archive) return [];

  const mdFiles = existsSync(RESOURCE_MD_DIR)
    ? readdirSync(RESOURCE_MD_DIR).filter((f) => f.endsWith('.md') && f !== 'README.md')
    : [];

  const mdByPrefix = new Map<string, string>();
  for (const file of mdFiles) {
    const prefixMatch = file.match(/^(\d{3})\s+-\s+/);
    if (prefixMatch) {
      mdByPrefix.set(prefixMatch[1], path.join(RESOURCE_MD_DIR, file));
    }
  }

  const enriched = archive.resources.map((resource): EnrichedResource => {
    const prefix = String(resource.id).padStart(3, '0');
    const mdFile = mdByPrefix.get(prefix);
    const hasMarkdown = Boolean(mdFile && existsSync(mdFile));
    const bodyMarkdown =
      hasMarkdown && mdFile ? extractResourceBodyMarkdown(readFileSync(mdFile, 'utf8')) : '';
    const bodyHtml = hasMarkdown ? renderResourceMarkdown(bodyMarkdown, base) : '';
    const bodyText = hasMarkdown ? markdownToPlainText(bodyMarkdown) : resource.description || '';
    const pdfHref = resource.file
      ? withBase(`resources/files/${path.basename(resource.file.path)}`, base)
      : null;
    const directDownload = isDirectDownloadResource({ title: resource.title, pdfHref });

    return {
      ...resource,
      hasMarkdown,
      bodyMarkdown,
      bodyHtml,
      bodyText,
      pdfHref,
      directDownload,
    };
  });

  if (base === '/') cachedEnrichedResources = enriched;
  return enriched;
}

export function getResourceCategories(base = '/'): Array<[string, EnrichedResource[]]> {
  const byCategory = new Map<string, EnrichedResource[]>();
  for (const r of getResources(base)) {
    const category = r.category || 'Other';
    const list = byCategory.get(category) ?? [];
    list.push(r);
    byCategory.set(category, list);
  }
  return Array.from(byCategory.entries());
}

function searchDateFields(
  rawDate: string | null | undefined
): Pick<SearchEntry, 'date' | 'dateIso'> {
  const date = rawDate || '';
  const dateIso = normalizeSearchDate(date);
  return dateIso ? { date, dateIso } : { date };
}

export function getSearchEntries(base = '/'): SearchEntry[] {
  const pages = getOrderedPages().map(({ page }): SearchEntry => ({
    kind: 'page',
    slug: page.slug,
    href: withBase(`pages/${page.slug}`, base),
    title: page.number ? `${page.number} ${page.title}` : page.title,
    ...searchDateFields(page.date),
    section: page.sectionTitle || (page.kind === 'intro' ? 'Introduction' : ''),
    text: page.bodyText,
  }));

  const resources = getResources(base).map((r): SearchEntry => ({
    kind: 'resource',
    slug: r.slug,
    href: r.directDownload && r.pdfHref ? r.pdfHref : withBase(`resources/${r.slug}`, base),
    title: r.title,
    ...searchDateFields(r.date),
    section: `Downloads · ${r.category || 'Other'}`,
    text: r.bodyText || r.description || '',
    ...(r.directDownload && r.pdfHref && r.file?.name ? { download: r.file.name } : {}),
  }));

  return [...pages, ...resources];
}
