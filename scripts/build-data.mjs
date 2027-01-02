// Splits the frozen archive snapshots (data/*.json + book-of-truth/resources/*.md)
// into small per-route JSON files under public/data/ so the SPA never bundles
// the 13 MB messages snapshot. Base-path-independent links are emitted with a
// `__BASE__` token that the client resolves with import.meta.env.BASE_URL.
//
// Publication safety:
// - Every build writes a complete set of files into a private staging folder
//   and verifies it before touching public/data.
// - Writers coordinate with an exclusive lock file so concurrent builds never
//   interleave their updates (works on Windows, where public/data is watched by
//   Vite and cannot itself be renamed).
// - Individual files are replaced by atomic same-directory renames only when
//   their contents changed, after all page/resource payloads are in place.
//   Nothing is removed up front, so interruption never empties or corrupts
//   existing files, and concurrent dev servers keep serving valid JSON.
import * as nodeFs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  extractResourceBodyMarkdown,
  markdownToPlainText,
  renderResourceMarkdown,
} from '../src/lib/markdown.ts';
import { localiseBodyHtml, withBase } from '../src/lib/paths.ts';
import { normalizeSearchDate } from '../src/lib/dates.ts';
import { formatMessageTitle } from '../src/lib/formatTitle.ts';

const moduleDir = import.meta.dirname ?? path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ROOT = path.resolve(moduleDir, '..');
const BASE_TOKEN = '__BASE__';
const SEAL_OF_LIVING_GOD_RE = /seal of (?:the )?living god/i;
const DAILY_CRUSADE_FOLDER = 'daily-crusade-prayers';
export const DAILY_CRUSADE_PARENT_SLUG = 'daily-crusade-prayers.68';

// Separate pages generated for resource 68: common Daily Prayers plus one page per day (Mon–Sun).
export const DAILY_CRUSADE_PARTS = [
  {
    key: 'daily',
    file: 'daily-prayers.md',
    slug: 'daily-crusade-prayers-daily',
    label: 'Daily Prayers',
  },
  {
    key: 'monday',
    file: 'monday.md',
    slug: 'daily-crusade-prayers-monday',
    label: 'Monday',
  },
  {
    key: 'tuesday',
    file: 'tuesday.md',
    slug: 'daily-crusade-prayers-tuesday',
    label: 'Tuesday',
  },
  {
    key: 'wednesday',
    file: 'wednesday.md',
    slug: 'daily-crusade-prayers-wednesday',
    label: 'Wednesday',
  },
  {
    key: 'thursday',
    file: 'thursday.md',
    slug: 'daily-crusade-prayers-thursday',
    label: 'Thursday',
  },
  {
    key: 'friday',
    file: 'friday.md',
    slug: 'daily-crusade-prayers-friday',
    label: 'Friday',
  },
  {
    key: 'saturday',
    file: 'saturday.md',
    slug: 'daily-crusade-prayers-saturday',
    label: 'Saturday',
  },
  { key: 'sunday', file: 'sunday.md', slug: 'daily-crusade-prayers-sunday', label: 'Sunday' },
];

const RETRYABLE_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);
const TMP_FILE_MARKER = '.data-tmp-';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function toError(value) {
  return value instanceof Error ? value : new Error(String(value));
}

async function retryFs(operation, { retries = 10, retryDelayMs = 40 } = {}) {
  try {
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        return await operation();
      } catch (error) {
        const code = error?.code;
        if (!RETRYABLE_CODES.has(code) || attempt === retries) throw error;
        await sleep(retryDelayMs * (attempt + 1));
      }
    }
  } catch (retryError) {
    throw new Error(toError(retryError).message, { cause: retryError });
  }
}

async function pathExists(fsOps, target) {
  try {
    await fsOps.access(target);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

async function listJsonFiles(dir, fsOps) {
  try {
    const entries = await fsOps.readdir(dir);
    return entries.filter((entry) => entry.endsWith('.json')).sort();
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
}

/**
 * Exclusive cross-process file lock with race-safe stale reclaim. Uses a file
 * rather than a directory because Vite's recursive directory watch handles
 * prevent rmdir on watched folders on Windows.
 */
export async function acquireBuildLock(
  lockPath,
  { fsOps = nodeFs, timeoutMs = 30_000, staleMs = 300_000, retryDelayMs = 40 } = {}
) {
  const startedAt = Date.now();
  while (true) {
    let handle = null;
    try {
      handle = await fsOps.open(lockPath, 'wx');
      try {
        await handle.writeFile(`${process.pid} ${Date.now()}\n`, 'utf8');
      } finally {
        await handle.close();
      }
      return async () => {
        await fsOps.rm(lockPath, { force: true }).catch(() => {});
      };
    } catch (openError) {
      if (handle) await handle.close().catch(() => {});
      if (openError?.code !== 'EEXIST') throw openError;

      try {
        const stat = await fsOps.stat(lockPath);
        if (Date.now() - stat.mtimeMs > staleMs) {
          // Rename before unlinking so two contenders cannot both steal a
          // freshly replaced lock from another process.
          const tombstone = `${lockPath}.stale-${process.pid}-${randomUUID()}`;
          try {
            await fsOps.rename(lockPath, tombstone);
            await fsOps.rm(tombstone, { force: true }).catch(() => {});
          } catch {
            // Already reclaimed by another contender or still in use.
          }
          continue;
        }
      } catch (statError) {
        if (statError?.code === 'ENOENT') continue;
      }

      if (Date.now() - startedAt >= timeoutMs) {
        throw new Error(
          `Timed out after ${timeoutMs} ms waiting for another data build to publish (${lockPath}).`,
          { cause: openError }
        );
      }
      await sleep(retryDelayMs);
    }
  }
}

// Payloads are written first, then indexes/manifests last so a new manifest
// never references a page file that has not yet been published.
const ROOT_FILE_ORDER = ['manifest.json', 'search-index.json', 'resources/index.json'];

function filePublishOrder(relPath) {
  const rootIndex = ROOT_FILE_ORDER.findIndex((name) => relPath.replaceAll('\\', '/') === name);
  return rootIndex === -1 ? 0 : relPath.endsWith('manifest.json') ? 2 : 1;
}

async function collectStagedFiles(dir, fsOps, relativeBase = '') {
  const entries = await fsOps.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const rel = relativeBase ? `${relativeBase}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...(await collectStagedFiles(path.join(dir, entry.name), fsOps, rel)));
    } else if (entry.isFile()) {
      files.push(rel);
    }
  }
  return files.sort();
}

async function cleanTempFiles(outDir, fsOps) {
  for (const sub of ['', 'pages', 'resources']) {
    const dir = sub ? path.join(outDir, sub) : outDir;
    let entries = [];
    try {
      entries = await fsOps.readdir(dir);
    } catch {
      continue;
    }
    for (const name of entries) {
      if (name.includes(TMP_FILE_MARKER)) {
        await fsOps.rm(path.join(dir, name), { force: true }).catch(() => {});
      }
    }
  }
}

/**
 * Publishes verified staged data into outDir with atomic per-file renames.
 * Never renames or deletes outDir or its subdirectories (which are watched by
 * Vite on Windows); updates only changed files and removes obsolete JSON files
 * only after all new payloads and manifests are published.
 */
export async function publishStagedDirectory(
  stageDir,
  outDir,
  { fsOps = nodeFs, lockTimeoutMs = 30_000 } = {}
) {
  const parentDir = path.dirname(outDir);
  const baseName = path.basename(outDir);
  await fsOps.mkdir(outDir, { recursive: true });

  const releaseLock = await acquireBuildLock(path.join(parentDir, `.${baseName}.build.lock`), {
    fsOps,
    timeoutMs: lockTimeoutMs,
  });

  try {
    await cleanTempFiles(outDir, fsOps);
    const stagedFiles = (await collectStagedFiles(stageDir, fsOps)).sort(
      (a, b) => filePublishOrder(a) - filePublishOrder(b)
    );

    for (const relPath of stagedFiles) {
      const sourcePath = path.join(stageDir, relPath);
      const destPath = path.join(outDir, relPath);
      const content = await fsOps.readFile(sourcePath);
      let existing = null;
      try {
        existing = await fsOps.readFile(destPath);
      } catch (readError) {
        if (readError?.code !== 'ENOENT') throw readError;
      }
      if (existing && Buffer.compare(existing, content) === 0) continue;

      await fsOps.mkdir(path.dirname(destPath), { recursive: true });
      const tempPath = path.join(
        path.dirname(destPath),
        `.${path.basename(destPath)}${TMP_FILE_MARKER}${process.pid}-${randomUUID()}`
      );
      try {
        await fsOps.writeFile(tempPath, content, { flag: 'wx' });
        await retryFs(() => fsOps.rename(tempPath, destPath));
      } finally {
        await fsOps.rm(tempPath, { force: true }).catch(() => {});
      }
    }

    const stagedPageNames = new Set(await listJsonFiles(path.join(stageDir, 'pages'), fsOps));
    for (const name of await listJsonFiles(path.join(outDir, 'pages'), fsOps)) {
      if (!stagedPageNames.has(name)) {
        await retryFs(() => fsOps.rm(path.join(outDir, 'pages', name), { force: true }), {
          retries: 5,
        });
      }
    }

    const stagedResourceNames = new Set(
      (await listJsonFiles(path.join(stageDir, 'resources'), fsOps)).filter(
        (name) => name !== 'index.json'
      )
    );
    for (const name of await listJsonFiles(path.join(outDir, 'resources'), fsOps)) {
      if (name !== 'index.json' && !stagedResourceNames.has(name)) {
        await retryFs(() => fsOps.rm(path.join(outDir, 'resources', name), { force: true }), {
          retries: 5,
        });
      }
    }
  } finally {
    await releaseLock();
  }
}

function searchDateFields(rawDate) {
  const date = rawDate || '';
  const dateIso = normalizeSearchDate(date);
  return dateIso ? { date, dateIso } : { date };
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

async function stageArchiveData(stageDir, dataDir, resourceMdDir, fsOps) {
  const { mkdir, readFile, readdir, writeFile } = fsOps;
  const writeJsonTo = async (filePath, value) => {
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, JSON.stringify(value), 'utf8');
  };

  const archive = JSON.parse(await readFile(path.join(dataDir, 'messages.json'), 'utf8'));
  const resourcesArchive = JSON.parse(await readFile(path.join(dataDir, 'resources.json'), 'utf8'));

  await mkdir(path.join(stageDir, 'pages'), { recursive: true });
  await mkdir(path.join(stageDir, 'resources'), { recursive: true });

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
  await writeJsonTo(path.join(stageDir, 'manifest.json'), manifest);

  for (const page of ordered) {
    const { prev, next } = neighbours.get(page.slug);
    const payload = {
      ...toManifestPage(page),
      url: page.url,
      bodyHtml: localiseBodyHtml(page.bodyHtml, BASE_TOKEN),
      prev,
      next,
    };
    await writeJsonTo(path.join(stageDir, 'pages', `${page.slug}.json`), payload);
  }

  const mdFiles = (await pathExists(fsOps, resourceMdDir))
    ? (await readdir(resourceMdDir)).filter((f) => f.endsWith('.md') && f !== 'README.md')
    : [];
  const mdByPrefix = new Map();
  for (const file of mdFiles) {
    const match = file.match(/^(\d{3})\s+-\s+/);
    if (match) mdByPrefix.set(match[1], path.join(resourceMdDir, file));
  }

  const resourceSearchEntries = [];
  const extraResourceSearchEntries = [];
  const categories = new Map();
  let extraResourcePages = 0;
  for (const resource of resourcesArchive.resources) {
    const prefix = String(resource.id).padStart(3, '0');
    const mdFile = mdByPrefix.get(prefix);
    const hasMarkdown = Boolean(mdFile && (await pathExists(fsOps, mdFile)));
    const bodyMarkdown =
      hasMarkdown && mdFile ? extractResourceBodyMarkdown(await readFile(mdFile, 'utf8')) : '';
    const baseBodyHtml = hasMarkdown ? renderResourceMarkdown(bodyMarkdown, BASE_TOKEN) : '';
    const bodyText = hasMarkdown ? markdownToPlainText(bodyMarkdown) : resource.description || '';
    const pdfHref = resource.file
      ? withBase(`resources/files/${path.basename(resource.file.path)}`, BASE_TOKEN)
      : null;
    const directDownload = Boolean(pdfHref && SEAL_OF_LIVING_GOD_RE.test(resource.title));

    const page = {
      ...resource,
      hasMarkdown,
      bodyHtml: baseBodyHtml,
      pdfHref,
      directDownload,
    };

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

    let searchText = bodyText || resource.description || '';
    if (resource.slug === DAILY_CRUSADE_PARENT_SLUG) {
      const partsBaseDir = path.join(resourceMdDir, DAILY_CRUSADE_FOLDER);
      const partEntries = [];
      let partsAvailable = await pathExists(fsOps, partsBaseDir);
      if (partsAvailable) {
        for (const part of DAILY_CRUSADE_PARTS) {
          const partPath = path.join(partsBaseDir, part.file);
          if (!(await pathExists(fsOps, partPath))) {
            partsAvailable = false;
            break;
          }
          partEntries.push({ ...part, mdPath: partPath });
        }
      }

      if (partsAvailable) {
        const parsedParts = [];
        for (const part of partEntries) {
          const rawMd = await readFile(part.mdPath, 'utf8');
          const h1Match = rawMd.replace(/\r\n/g, '\n').match(/^#\s+(.+)$/m);
          parsedParts.push({
            ...part,
            title: h1Match ? h1Match[1].trim() : part.label,
            bodyMarkdown: extractResourceBodyMarkdown(rawMd),
          });
        }

        const parentNeighbour = { slug: resource.slug, title: resource.title };
        const siblings = parsedParts.map((p) => ({ slug: p.slug, title: p.label }));
        for (let index = 0; index < parsedParts.length; index += 1) {
          const part = parsedParts[index];
          const prev = index > 0 ? parsedParts[index - 1] : null;
          const next = index < parsedParts.length - 1 ? parsedParts[index + 1] : null;
          const partHtml = renderResourceMarkdown(part.bodyMarkdown, BASE_TOKEN);
          const partText = markdownToPlainText(part.bodyMarkdown);
          const partPayload = {
            ...resource,
            slug: part.slug,
            title: part.title,
            description: `${resource.title} · ${part.label}`,
            hasMarkdown: true,
            bodyHtml: partHtml,
            pdfHref,
            directDownload: false,
            siblings,
            parent: parentNeighbour,
            prev: prev ? { slug: prev.slug, title: prev.label } : null,
            next: next ? { slug: next.slug, title: next.label } : null,
          };
          await writeJsonTo(path.join(stageDir, 'resources', `${part.slug}.json`), partPayload);
          extraResourcePages += 1;
          extraResourceSearchEntries.push({
            kind: 'resource',
            slug: part.slug,
            href: withBase(`resources/${part.slug}`, BASE_TOKEN),
            title: part.title,
            ...searchDateFields(resource.date),
            section: `Downloads · ${category}`,
            text: partText,
          });
        }

        item.children = parsedParts.map((p) => ({ slug: p.slug, title: p.title }));
        page.children = item.children;
        page.bodyHtml = renderResourceMarkdown(
          'This booklet separates the **Daily Prayers** recited every day from the themed Crusade Prayers for **each day from Monday to Sunday**. Each group now has its own page below, so you no longer need to scroll through one long combined page.',
          BASE_TOKEN
        );
        searchText =
          'Daily Crusade Prayers booklet split into separate pages: Daily Prayers recited every day, plus Monday through Sunday themed crusade prayers by weekday and theme.';
      }
    }

    await writeJsonTo(path.join(stageDir, 'resources', `${resource.slug}.json`), page);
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
      text: searchText,
      ...(directDownload && pdfHref && resource.file?.name ? { download: resource.file.name } : {}),
    });
  }

  await writeJsonTo(path.join(stageDir, 'resources', 'index.json'), {
    count: resourcesArchive.count ?? resourcesArchive.resources.length,
    categories: Array.from(categories.entries()).map(([name, items]) => ({ name, items })),
  });

  const pageSearchEntries = ordered.map((page) => ({
    kind: 'page',
    slug: page.slug,
    href: withBase(`pages/${page.slug}`, BASE_TOKEN),
    title: page.number ? `${page.number} ${page.title}` : page.title,
    ...searchDateFields(page.date),
    section: page.sectionTitle || (page.kind === 'intro' ? 'Introduction' : ''),
    text: page.bodyText,
  }));
  const searchEntries = [
    ...pageSearchEntries,
    ...resourceSearchEntries,
    ...extraResourceSearchEntries,
  ];
  await writeJsonTo(path.join(stageDir, 'search-index.json'), searchEntries);

  return {
    pages: ordered.length,
    resources: resourcesArchive.resources.length,
    resourceFiles: resourcesArchive.resources.length + extraResourcePages,
    categories: categories.size,
    searchEntries: searchEntries.length,
  };
}

async function verifyStagedData(stageDir, expected, fsOps) {
  const { readFile } = fsOps;
  const manifestRaw = JSON.parse(await readFile(path.join(stageDir, 'manifest.json'), 'utf8'));
  const searchRaw = JSON.parse(await readFile(path.join(stageDir, 'search-index.json'), 'utf8'));
  const resourcesIndex = JSON.parse(
    await readFile(path.join(stageDir, 'resources', 'index.json'), 'utf8')
  );
  const pageFiles = await listJsonFiles(path.join(stageDir, 'pages'), fsOps);
  const resourceFiles = (await listJsonFiles(path.join(stageDir, 'resources'), fsOps)).filter(
    (name) => name !== 'index.json'
  );

  const ok =
    manifestRaw.pages?.length === expected.pages &&
    Array.isArray(searchRaw) &&
    searchRaw.length === expected.searchEntries &&
    resourcesIndex.count === expected.resources &&
    pageFiles.length === expected.pages &&
    resourceFiles.length === expected.resourceFiles;

  if (!ok) {
    throw new Error(
      `Staged archive failed completeness verification (expected ${expected.pages} pages and ${expected.resources} resources).`
    );
  }
}

export async function buildData(options = {}) {
  const rootDir = options.rootDir ?? DEFAULT_ROOT;
  const dataDir = options.dataDir ?? path.join(rootDir, 'data');
  const resourceMdDir = options.resourceMdDir ?? path.join(rootDir, 'book-of-truth', 'resources');
  const outDir = options.outDir ?? path.join(rootDir, 'public', 'data');
  const fsOps = options.fsOps ?? nodeFs;
  const beforePublish = options.beforePublish;
  const beforeComplete = options.beforeComplete;
  const log = options.quiet ? null : (options.log ?? console.log);

  const parentDir = path.dirname(outDir);
  await fsOps.mkdir(parentDir, { recursive: true });
  const baseName = path.basename(outDir);
  const stageDir = path.join(
    parentDir,
    `.${baseName}.staging${TMP_FILE_MARKER}${process.pid}-${randomUUID()}`
  );
  await fsOps.mkdir(stageDir, { recursive: true });

  try {
    const expected = await stageArchiveData(stageDir, dataDir, resourceMdDir, fsOps);
    await verifyStagedData(stageDir, expected, fsOps);
    if (beforeComplete) await beforeComplete({ stageDir, outDir, expected });
    if (beforePublish) await beforePublish({ stageDir, outDir, expected });
    await publishStagedDirectory(stageDir, outDir, { fsOps });
    log?.(
      `Built ${outDir}: ${expected.pages} pages, ${expected.resources} resources (${expected.categories} categories), search index with ${expected.searchEntries} entries.`
    );
    return { ...expected, outDir };
  } finally {
    await fsOps.rm(stageDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function main() {
  await buildData();
}

const invokedScript = process.argv[1] !== undefined ? path.resolve(process.argv[1]) : '';
const thisScript = path.resolve(fileURLToPath(import.meta.url));
if (
  invokedScript &&
  (invokedScript === thisScript || pathToFileURL(invokedScript).href === import.meta.url)
) {
  await main();
}
