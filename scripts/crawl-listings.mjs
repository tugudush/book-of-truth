// Crawl the index and all category listings from botmission.org.
// Writes raw HTML into raw/listings/ and a structured catalog to data/catalog.json.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const BASE = 'https://www.botmission.org/index.php';
const ROOT = path.resolve(import.meta.dirname, '..');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) local-archive-copy/1.0';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchText(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      if (i === tries - 1) throw e;
      await sleep(1000 * (i + 1));
    }
  }
}

function decodeEntities(s) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)));
}

const clean = (s) => decodeEntities(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

function parseListing(html) {
  const h1 = html.match(/<h1>([\s\S]*?)<\/h1>/);
  const desc = html.match(/<p id="pageDescription"[^>]*>([\s\S]*?)<\/p>/);

  // Direct page entries in the main listing have class "node page level_2".
  const pages = [];
  const pageRe = /<li class="node page level_2[^"]*">([\s\S]*?)<\/li>/g;
  let m;
  while ((m = pageRe.exec(html))) {
    const block = m[1];
    const a = block.match(/<h3 class="nodeTitle"><a href="index\.php\?pages\/([^"]+)\/">([\s\S]*?)<\/a><\/h3>/);
    if (!a) continue;
    const d = block.match(/<blockquote class="nodeDescription[^"]*"[^>]*>([\s\S]*?)<\/blockquote>/);
    pages.push({
      slug: a[1],
      title: clean(a[2]),
      date: d ? clean(d[1]) : null,
      url: `${BASE}?pages/${a[1]}/`,
    });
  }

  // Child categories (only top-level category pages have these in the main list).
  const children = [];
  const catRe = /<h3 class="nodeTitle"><a href="index\.php\?categories\/([^"]+)\/"/g;
  while ((m = catRe.exec(html))) {
    if (!children.includes(m[1])) children.push(m[1]);
  }

  return {
    title: h1 ? clean(h1[1]) : null,
    description: desc ? clean(desc[1]) : null,
    pages,
    children,
  };
}

const out = { fetchedAt: new Date().toISOString(), sections: {}, indexPages: [] };

// 1. Index page
const indexHtml = await fetchText(BASE);
await writeFile(path.join(ROOT, 'raw', 'index.html'), indexHtml);

// Top-level pages on the index (e.g. Introduction) have class "node page level_1".
{
  const re = /<li class="node page level_1[^"]*">([\s\S]*?)<\/li>/g;
  let m;
  while ((m = re.exec(indexHtml))) {
    const a = m[1].match(/<h3 class="nodeTitle"><a href="index\.php\?pages\/([^"]+)\/">([\s\S]*?)<\/a><\/h3>/);
    if (a) out.indexPages.push({ slug: a[1], title: clean(a[2]), url: `${BASE}?pages/${a[1]}/` });
  }
}

// 2. All categories referenced from the index
const categoryIds = [...new Set([...indexHtml.matchAll(/index\.php\?categories\/([^"\/]+)\//g)].map((m) => m[1]))];
console.log(`Found ${categoryIds.length} categories, ${out.indexPages.length} top-level pages`);

for (const id of categoryIds) {
  const url = `${BASE}?categories/${id}/`;
  const html = await fetchText(url);
  await writeFile(path.join(ROOT, 'raw', 'listings', `${id}.html`), html);
  const parsed = parseListing(html);
  out.sections[id] = { id, url, ...parsed };
  console.log(`  ${id}: ${parsed.pages.length} pages, ${parsed.children.length} children`);
  await sleep(250);
}

await mkdir(path.join(ROOT, 'data'), { recursive: true });
await writeFile(path.join(ROOT, 'data', 'catalog.json'), JSON.stringify(out, null, 2));

const allSlugs = new Set();
for (const s of Object.values(out.sections)) for (const p of s.pages) allSlugs.add(p.slug);
for (const p of out.indexPages) allSlugs.add(p.slug);
console.log(`Total unique pages in catalog: ${allSlugs.size}`);
