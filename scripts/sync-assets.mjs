// Sync static binary assets (PDF downloads and extracted resource images) into public/resources/
// so Astro dev and build serve them without duplicating binaries in git.
import { mkdir, readdir, stat, copyFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC_PDF_DIR = path.join(ROOT, 'assets', 'resources', 'files');
const SRC_IMG_DIR = path.join(ROOT, 'book-of-truth', 'resources', 'img');
const DST_PDF_DIR = path.join(ROOT, 'public', 'resources', 'files');
const DST_IMG_DIR = path.join(ROOT, 'public', 'resources', 'img');

async function syncDir(srcDir, dstDir, filterFn) {
  await mkdir(dstDir, { recursive: true });
  if (!existsSync(srcDir)) return { copied: 0, total: 0 };

  const srcEntries = await readdir(srcDir, { withFileTypes: true });
  const wanted = new Set();
  let copied = 0;

  for (const entry of srcEntries) {
    if (!entry.isFile() || !filterFn(entry.name)) continue;
    wanted.add(entry.name);
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    const srcStat = await stat(srcPath);
    let needsCopy = true;
    if (existsSync(dstPath)) {
      const dstStat = await stat(dstPath);
      if (dstStat.size === srcStat.size && dstStat.mtimeMs >= srcStat.mtimeMs) {
        needsCopy = false;
      }
    }
    if (needsCopy) {
      await copyFile(srcPath, dstPath);
      copied++;
    }
  }

  const dstEntries = await readdir(dstDir, { withFileTypes: true });
  for (const entry of dstEntries) {
    if (!wanted.has(entry.name)) {
      await rm(path.join(dstDir, entry.name), { recursive: true, force: true });
    }
  }

  return { copied, total: wanted.size };
}

const pdfRes = await syncDir(SRC_PDF_DIR, DST_PDF_DIR, (name) =>
  name.toLowerCase().endsWith('.pdf')
);
const imgRes = await syncDir(SRC_IMG_DIR, DST_IMG_DIR, () => true);

console.log(
  `Synced public/resources: ${pdfRes.total} PDFs (${pdfRes.copied} copied), ${imgRes.total} images (${imgRes.copied} copied).`
);
