import type {
  ArchiveManifest,
  PageData,
  ResourcePageData,
  ResourcesIndex,
  SearchEntry,
} from './types.ts';

const BASE = import.meta.env.BASE_URL;
const BASE_PREFIX = BASE.endsWith('/') ? BASE.slice(0, -1) : BASE;
const BASE_TOKEN = '__BASE__';

const cache = new Map<string, Promise<unknown>>();

export class DataNotFoundError extends Error {
  constructor(relPath: string) {
    super(`Not found: ${relPath}`);
    this.name = 'DataNotFoundError';
  }
}

/** Replaces the build-time `__BASE__` token with the deploy base path. */
export function resolveBaseTokens(value: string): string {
  return value.includes(BASE_TOKEN) ? value.replaceAll(BASE_TOKEN, BASE_PREFIX) : value;
}

export function dataUrl(relPath: string): string {
  return `${BASE}data/${relPath.replace(/^\/+/, '')}`;
}

function fetchJson<T>(relPath: string): Promise<T> {
  return fetch(dataUrl(relPath)).then(async (res) => {
    if (res.status === 404) throw new DataNotFoundError(relPath);
    if (!res.ok) throw new Error(`Failed to load ${relPath} (${res.status})`);
    const text = await res.text();
    try {
      return JSON.parse(text) as T;
    } catch (error) {
      // SPA fallbacks answer missing data paths with index.html and HTTP 200.
      if (/^\s*</.test(text)) throw new DataNotFoundError(relPath);
      throw error;
    }
  });
}

function cached<T>(relPath: string, transform?: (raw: T) => T): Promise<T> {
  let promise = cache.get(relPath) as Promise<T> | undefined;
  if (!promise) {
    const next = fetchJson<T>(relPath)
      .then((raw) => (transform ? transform(raw) : raw))
      .catch((error: unknown) => {
        cache.delete(relPath);
        throw error;
      });
    cache.set(relPath, next);
    promise = next;
  }
  return promise;
}

export function clearDataCache(): void {
  cache.clear();
}

export function loadManifest(): Promise<ArchiveManifest> {
  return cached<ArchiveManifest>('manifest.json');
}

function resolvePage(raw: PageData): PageData {
  return { ...raw, bodyHtml: resolveBaseTokens(raw.bodyHtml) };
}

export function loadPage(slug: string): Promise<PageData> {
  return cached<PageData>(`pages/${encodeURIComponent(slug)}.json`, resolvePage);
}

export function prefetchPage(slug: string | null | undefined): void {
  if (!slug) return;
  void loadPage(slug).catch(() => {
    // Prefetch is best-effort; the page itself reports load errors.
  });
}

function resolveResourcesIndex(raw: ResourcesIndex): ResourcesIndex {
  return {
    ...raw,
    categories: raw.categories.map((category) => ({
      ...category,
      items: category.items.map((item) => ({
        ...item,
        pdfHref: item.pdfHref ? resolveBaseTokens(item.pdfHref) : null,
      })),
    })),
  };
}

export function loadResourcesIndex(): Promise<ResourcesIndex> {
  return cached<ResourcesIndex>('resources/index.json', resolveResourcesIndex);
}

function resolveResource(raw: ResourcePageData): ResourcePageData {
  return {
    ...raw,
    bodyHtml: resolveBaseTokens(raw.bodyHtml),
    pdfHref: raw.pdfHref ? resolveBaseTokens(raw.pdfHref) : null,
  };
}

export function loadResource(slug: string): Promise<ResourcePageData> {
  return cached<ResourcePageData>(`resources/${encodeURIComponent(slug)}.json`, resolveResource);
}

export function prefetchResource(slug: string | null | undefined): void {
  if (!slug) return;
  void loadResource(slug).catch(() => {
    // Prefetch is best-effort; the page itself reports load errors.
  });
}

function resolveSearchIndex(raw: SearchEntry[]): SearchEntry[] {
  return raw.map((entry) => ({ ...entry, href: resolveBaseTokens(entry.href) }));
}

export function loadSearchIndex(): Promise<SearchEntry[]> {
  return cached<SearchEntry[]>('search-index.json', resolveSearchIndex);
}

export function prefetchSearchIndex(): void {
  void loadSearchIndex().catch(() => {
    // Prefetch is best-effort; the search page reports load errors.
  });
}
