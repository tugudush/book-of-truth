// Build the Downloads / Resources section into the Markdown mirror:
//   book-of-truth/resources/   converted Markdown (from the PDFs) + deduplicated images
// Run after scripts/build.mjs (build.mjs invokes this automatically when data/resources.json exists).
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const MD_ROOT = path.join(ROOT, 'book-of-truth');
const SITE_SOURCE = 'https://www.botmission.org/index.php';

function safeFilename(name, maxLen = 90) {
  let n = name
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  if (n.length > maxLen) n = n.slice(0, maxLen).trim();
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(n)) n = `${n}_`;
  return n || 'untitled';
}

const mdLink = (target, label) =>
  `[${label.replace(/[[\]]/g, '\\$&')}](${encodeURI(target).replace(/\(/g, '%28').replace(/\)/g, '%29')})`;

// ---------- main ----------

export async function buildResources() {
  const resourcesFile = path.join(ROOT, 'data', 'resources.json');
  if (!existsSync(resourcesFile)) {
    console.log('No data/resources.json — skipping resources build.');
    return;
  }
  const data = JSON.parse(readFileSync(resourcesFile, 'utf8'));
  const catalog = JSON.parse(readFileSync(path.join(ROOT, 'data', 'catalog.json'), 'utf8'));
  const captured = catalog.fetchedAt.slice(0, 10);

  const RES_MD_DIR = path.join(MD_ROOT, 'resources');
  const RES_MD_IMG = path.join(RES_MD_DIR, 'img');

  await rm(RES_MD_DIR, { recursive: true, force: true });
  await mkdir(RES_MD_IMG, { recursive: true });

  const writtenMdImgs = new Set();
  let missingConverted = [];

  // Process each resource
  for (const r of data.resources) {
    const pdfPath = path.join(ROOT, r.file.path);
    const base = path.basename(pdfPath, path.extname(pdfPath));
    const convDir = path.join(path.dirname(pdfPath), base);
    const convMd = path.join(convDir, `${base}.md`);

    r._hasMarkdown = existsSync(convMd);
    if (!r._hasMarkdown) {
      missingConverted.push(r.slug);
      r._md = '';
      continue;
    }
    let md = (await readFile(convMd, 'utf8')).replace(/\r\n/g, '\n');

    // Rewrite and deduplicate images
    const imgMap = new Map();
    const imgRe = /!\[[^\]]*\]\(([^)]+)\)/g;
    let im;
    while ((im = imgRe.exec(md))) {
      const src = im[1].trim();
      if (!/^img\//.test(src)) continue;
      const srcFile = path.join(convDir, src);
      if (!existsSync(srcFile)) continue;
      const buf = await readFile(srcFile);
      const ext = path.extname(srcFile).toLowerCase() || '.bin';
      const name = `${createHash('sha256').update(buf).digest('hex').slice(0, 16)}${ext}`;
      if (!writtenMdImgs.has(name)) {
        await writeFile(path.join(RES_MD_IMG, name), buf);
        writtenMdImgs.add(name);
      }
      imgMap.set(src, `img/${name}`);
    }
    md = md.replace(imgRe, (full, src) => {
      const mapped = imgMap.get(src.trim());
      return mapped ? full.replace(src, mapped) : full;
    });
    r._md = md;
  }

  // ---------- Markdown mirror ----------
  const mdItems = [];
  for (const r of data.resources) {
    const fname = `${String(r.id).padStart(3, '0')} - ${safeFilename(r.title)}.md`;
    r._mdPath = `resources/${fname}`;
    const header = [];
    header.push(`# ${r.title}`, '');
    header.push(`**Category:** ${r.category || '—'}  `);
    if (r.author) header.push(`**Author:** ${r.author}  `);
    if (r.date) header.push(`**Published:** ${r.date}  `);
    if (r.version) header.push(`**Version:** ${r.version}  `);
    if (r.file)
      header.push(`**Original file:** ${r.file.name}${r.fileInfo ? ` (${r.fileInfo})` : ''}  `);
    header.push(`**Original page:** <${r.url}>`, '');
    if (r.description) header.push(`> ${r.description}`, '');
    header.push('---', '');
    header.push(r._hasMarkdown ? r._md.trim() : '*No converted text available.*', '');
    await writeFile(path.join(RES_MD_DIR, fname), header.join('\n'));
    mdItems.push({ r, fname });
  }

  // Resources README (grouped by category)
  {
    const byCat = new Map();
    for (const r of data.resources) {
      const cat = r.category || 'Other';
      if (!byCat.has(cat)) byCat.set(cat, []);
      byCat.get(cat).push(r);
    }
    const out = [];
    out.push('# Downloads & Resources', '');
    out.push(
      `Offline copy of the **Downloads** section of <${SITE_SOURCE}?resources/> (${data.resources.length} resources), captured ${captured}.`,
      ''
    );
    out.push(
      'Each resource below is a PDF from the source site, converted to Markdown (text plus any extracted images).',
      ''
    );
    out.push('[← Table of contents](../index.md)', '');
    for (const [cat, list] of byCat) {
      out.push(`## ${cat}`, '');
      for (const r of list) {
        out.push(
          `- ${mdLink(r._mdPath.split('/').pop(), r.title)}${r.description ? ` — ${r.description}` : ''}${
            r.fileInfo ? ` *(${r.fileInfo})*` : ''
          }`
        );
      }
      out.push('');
    }
    await writeFile(path.join(RES_MD_DIR, 'README.md'), out.join('\n'));
  }

  // Patch book-of-truth/index.md and README.md with a marked resources section
  const patchSection = async (file, sectionLines) => {
    if (!existsSync(file)) return;
    let txt = await readFile(file, 'utf8');
    const start = '<!-- resources:start -->';
    const end = '<!-- resources:end -->';
    const sIdx = txt.indexOf(start);
    const eIdx = txt.indexOf(end);
    if (sIdx !== -1 && eIdx !== -1) {
      txt =
        txt.slice(0, sIdx).trimEnd() +
        '\n\n' +
        sectionLines.join('\n') +
        '\n\n' +
        txt.slice(eIdx + end.length).replace(/^\n+/, '');
    } else {
      txt = txt.trimEnd() + '\n\n' + sectionLines.join('\n') + '\n';
    }
    await writeFile(file, txt);
  };

  const indexSection = [
    '<!-- resources:start -->',
    '## Downloads & Resources',
    '',
    `- ${mdLink('resources/README.md', 'Downloads & Resources')} — ${data.resources.length} PDFs converted to Markdown (Seal of the Living God in many languages, prayers, topic excerpts, booklets)`,
    '<!-- resources:end -->',
  ];
  const readmeSection = [
    '<!-- resources:start -->',
    '## Downloads & Resources',
    '',
    `- [\`resources/README.md\`](resources/README.md) — ${data.resources.length} downloadable PDFs from the site's Downloads section, converted to Markdown (one file per resource, with extracted images).`,
    '<!-- resources:end -->',
  ];
  await patchSection(path.join(MD_ROOT, 'index.md'), indexSection);
  await patchSection(path.join(MD_ROOT, 'README.md'), readmeSection);

  if (missingConverted.length) {
    console.log(
      `Resources without converted Markdown (${missingConverted.length}): ${missingConverted.join(', ')}`
    );
  }
  console.log(
    `Built resources: ${data.resources.length} Markdown files, ${writtenMdImgs.size} unique images.`
  );
}

// Allow running standalone: node scripts/build-resources.mjs
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await buildResources();
}
