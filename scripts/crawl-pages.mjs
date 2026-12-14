// Download every page listed in data/catalog.json into raw/pages/<slug>.html.
// Polite: small concurrency, delay between requests, retries, resumes if re-run.
import { readFile, writeFile, access } from 'node:fs/promises';
import path from 'node:path';

const BASE = 'https://www.botmission.org/index.php';
const ROOT = path.resolve(import.meta.dirname, '..');
const PAGES_DIR = path.join(ROOT, 'raw', 'pages');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) local-archive-copy/1.0';
const CONCURRENCY = 4;
const DELAY_MS = 150;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exists = (p) => access(p).then(() => true, () => false);

const catalog = JSON.parse(await readFile(path.join(ROOT, 'data', 'catalog.json'), 'utf8'));
const slugs = [];
const seen = new Set();
const add = (s) => { if (!seen.has(s)) { seen.add(s); slugs.push(s); } };
for (const p of catalog.indexPages) add(p.slug);
for (const s of Object.values(catalog.sections)) for (const p of s.pages) add(p.slug);

let done = 0, skipped = 0, failed = [];
const total = slugs.length;
let next = 0;

async function worker() {
  while (true) {
    const i = next++;
    if (i >= total) return;
    const slug = slugs[i];
    const file = path.join(PAGES_DIR, `${slug}.html`);
    if (await exists(file)) { skipped++; done++; continue; }
    let ok = false;
    for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
      try {
        const res = await fetch(`${BASE}?pages/${slug}/`, { headers: { 'User-Agent': UA } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const html = await res.text();
        if (!html.includes('<article')) throw new Error('unexpected page content');
        await writeFile(file, html);
        ok = true;
      } catch (e) {
        if (attempt === 3) failed.push({ slug, error: String(e) });
        else await sleep(800 * attempt);
      }
    }
    done++;
    if (done % 100 === 0 || done === total) console.log(`${done}/${total} (skipped ${skipped}, failed ${failed.length})`);
    await sleep(DELAY_MS);
  }
}

console.log(`Downloading ${total} pages...`);
await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
if (failed.length) {
  console.log('Failed:', JSON.stringify(failed, null, 2));
  process.exitCode = 1;
} else {
  console.log(`Done. ${skipped} already present, ${total - skipped} downloaded.`);
}
