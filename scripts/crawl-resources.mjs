// Crawl the Downloads / Resources section of botmission.org.
// Downloads: listing pages, each resource detail page, and the attached file.
// Writes raw/resources/** and data/resources.json
// Resumable: existing detail pages and files are reused; safe to re-run.
import { mkdir, writeFile, readFile, access, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

const BASE = 'https://www.botmission.org/index.php';
const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'raw', 'resources');
const FILES_DIR = path.join(OUT, 'files');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) local-archive-copy/1.0';
const CONCURRENCY = 5;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exists = (p) => access(p).then(() => true, () => false);

async function fetchRes(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(120000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (e) {
      if (i === tries - 1) throw e;
      await sleep(1500 * (i + 1));
    }
  }
}

function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)));
}
const clean = (s) => decodeEntities(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

function parseListPage(html) {
  const items = [];
  const re = /<li class="resourceListItem[^"]*" id="resource-(\d+)">([\s\S]*?)<\/li>/g;
  let m;
  while ((m = re.exec(html))) {
    const id = Number(m[1]);
    const block = m[2];
    const link = block.match(/href="index\.php\?resources\/([a-z0-9.-]+)\/"/);
    const titleBlock = block.match(/<h3 class="title">([\s\S]*?)<\/h3>/);
    let title = null;
    let version = null;
    if (titleBlock) {
      title = clean(titleBlock[1].replace(/<span class="version">[\s\S]*?<\/span>/, ''));
      const v = titleBlock[1].match(/<span class="version">([\s\S]*?)<\/span>/);
      if (v) version = clean(v[1]);
    }
    const author = block.match(/class="username"[^>]*>([\s\S]*?)<\/a>/);
    const category = block.match(/resources\/categories\/[^"]+"[^>]*>([\s\S]*?)<\/a>/);
    const date = block.match(/class="DateTime" title="([^"]*)"/);
    const tagline = block.match(/<div class="tagLine">([\s\S]*?)<\/div>/);
    if (!link) continue;
    items.push({
      id,
      slug: link[1],
      title: title || link[1],
      version,
      author: author ? clean(author[1]) : null,
      category: category ? clean(category[1]) : null,
      date: date ? decodeEntities(date[1]) : null,
      description: tagline ? clean(tagline[1]) : null,
      url: `${BASE}?resources/${link[1]}/`,
    });
  }
  const pages = [...html.matchAll(/index\.php\?resources\/&amp;page=(\d+)/g)].map((x) => Number(x[1]));
  return { items, maxPage: pages.length ? Math.max(...pages) : 1 };
}

await mkdir(path.join(OUT, 'listings'), { recursive: true });
await mkdir(path.join(OUT, 'pages'), { recursive: true });
await mkdir(FILES_DIR, { recursive: true });

// 1. Listing pages (reuse cached copies when present)
async function getListing(page) {
  const file = path.join(OUT, 'listings', `page-${page}.html`);
  if (await exists(file)) return readFile(file, 'utf8');
  const html = await (await fetchRes(`${BASE}?resources/&page=${page}`)).text();
  await writeFile(file, html);
  await sleep(200);
  return html;
}
const firstHtml = await getListing(1);
let { items: allItems, maxPage } = parseListPage(firstHtml);
for (let p = 2; p <= maxPage; p++) {
  const parsed = parseListPage(await getListing(p));
  for (const it of parsed.items) if (!allItems.some((x) => x.id === it.id)) allItems.push(it);
}
console.log(`Unique resources: ${allItems.length}`);

// Map existing downloaded files by resource id prefix
const existingFiles = new Map();
for (const name of await readdir(FILES_DIR)) {
  const full = path.join(FILES_DIR, name);
  const st = await stat(full).catch(() => null);
  if (!st || !st.isFile()) continue;
  const pm = name.match(/^(\d+) - /);
  if (pm) existingFiles.set(Number(pm[1]), name);
}

let done = 0;
const results = [];
let nextIdx = 0;

async function worker() {
  while (true) {
    const i = nextIdx++;
    if (i >= allItems.length) return;
    const it = allItems[i];
    const detailFile = path.join(OUT, 'pages', `${it.slug}.html`);
    let html;
    if (await exists(detailFile)) {
      html = await readFile(detailFile, 'utf8');
    } else {
      html = await (await fetchRes(it.url)).text();
      await writeFile(detailFile, html);
      await sleep(150);
    }

    const dlMatch = html.match(/href="(index\.php\?resources\/[^"]*\/download[^"]*)"/);
    const sizeType = html.match(/<small class="minorText">([\s\S]*?)<\/small>/);
    const h1 = html.match(/<h1>([\s\S]*?)<\/h1>/);
    const tag = html.match(/<p class="tagLine muted">([\s\S]*?)<\/p>/);
    const resource = {
      ...it,
      title: h1 ? clean(h1[1].replace(/<span class="muted">[\s\S]*?<\/span>/, '')) : it.title,
      version: (h1 && h1[1].match(/<span class="muted">([\s\S]*?)<\/span>/)?.[1]) || it.version,
      description: tag ? clean(tag[1]) : it.description,
      fileInfo: sizeType ? clean(sizeType[1]) : null,
      downloadUrl: dlMatch ? `https://www.botmission.org/${dlMatch[1].replace(/&amp;/g, '&')}` : null,
      file: null,
    };

    if (resource.downloadUrl) {
      const existing = existingFiles.get(resource.id);
      if (existing) {
        const full = path.join(FILES_DIR, existing);
        const st = await stat(full);
        resource.file = {
          name: existing.replace(/^\d+ - /, ''),
          path: `raw/resources/files/${existing}`,
          bytes: st.size,
          contentType: null,
        };
      } else {
        const res = await fetchRes(resource.downloadUrl);
        const cd = res.headers.get('content-disposition') || '';
        const fnMatch = cd.match(/filename="?([^";]+)"?/i);
        const ct = res.headers.get('content-type') || '';
        const buf = Buffer.from(await res.arrayBuffer());
        let ext = '.bin';
        if (buf.subarray(0, 5).toString('latin1') === '%PDF-') ext = '.pdf';
        else if (ct.includes('jpeg')) ext = '.jpg';
        else if (ct.includes('png')) ext = '.png';
        else if (ct.includes('zip')) ext = '.zip';
        let fname = fnMatch ? decodeURIComponent(fnMatch[1].trim()) : `${resource.slug}${ext}`;
        if (!path.extname(fname)) fname += ext;
        fname = fname.replace(/[\\/:*?"<>|]/g, '_');
        const outName = `${String(resource.id).padStart(3, '0')} - ${fname}`;
        await writeFile(path.join(FILES_DIR, outName), buf);
        resource.file = { name: fname, path: `raw/resources/files/${outName}`, bytes: buf.length, contentType: ct };
        await sleep(200);
      }
    }
    results.push(resource);
    done++;
    console.log(
      `[${done}/${allItems.length}] ${resource.id} ${resource.slug} -> ${resource.file ? resource.file.path : 'NO FILE'}`
    );
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

results.sort((a, b) => a.id - b.id);
await writeFile(
  path.join(ROOT, 'data', 'resources.json'),
  JSON.stringify(
    { source: `${BASE}?resources/`, fetchedAt: new Date().toISOString(), count: results.length, resources: results },
    null,
    2
  )
);
const missing = results.filter((r) => !r.file);
console.log(`Wrote data/resources.json (${results.length} resources, ${missing.length} missing files)`);
if (missing.length) console.log('Missing:', missing.map((r) => r.slug).join(', '));
