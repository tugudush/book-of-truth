// Build the Downloads / Resources section into the archive:
//   book-of-truth/resources/   converted Markdown (from the PDFs) + deduplicated images
//   site/resources.html        index page for the offline site
//   site/resources/<slug>.html one page per resource with rendered content + PDF link
//   site/resources/img/        deduplicated images used by the pages
//   site/resources/files/      copies of the original PDFs
//   updates site/search-index.js with resource entries
// Run after scripts/build.mjs (build.mjs invokes this automatically when data/resources.json exists).
import { readFile, writeFile, mkdir, rm, copyFile } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { THEME_HEAD_SCRIPT, THEME_SWITCH_HTML } from './theme.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const SITE_ROOT = path.join(ROOT, 'site');
const MD_ROOT = path.join(ROOT, 'book-of-truth');
const SITE_SOURCE = 'https://www.botmission.org/index.php';

function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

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

// ---------- minimal Markdown -> HTML renderer (for converted PDF text) ----------

function inlineMd(text, imgMap) {
  let s = escHtml(text);
  // images
  s = s.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, src) => {
    const resolved = imgMap.get(src) || src;
    return `<img src="${escHtml(resolved)}" alt="${escHtml(alt)}" loading="lazy">`;
  });
  // links
  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => {
    const safe = /^(https?:|mailto:|#)/i.test(href) ? href : href;
    return `<a href="${escHtml(safe)}">${label}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  return s;
}

function renderMarkdown(md, imgMap) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let i = 0;
  const isSpecial = (l) =>
    /^#{1,6}\s/.test(l) ||
    /^\s*\|/.test(l) ||
    /^\s*[-*+]\s+/.test(l) ||
    /^!\[[^\]]*\]\([^)]+\)\s*$/.test(l);

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const hm = line.match(/^(#{1,6})\s+(.*)$/);
    if (hm) {
      const level = Math.min(hm[1].length + 1, 6); // keep page h1 for the title
      out.push(`<h${level}>${inlineMd(hm[2], imgMap)}</h${level}>`);
      i++;
      continue;
    }
    if (/^!\[[^\]]*\]\([^)]+\)\s*$/.test(line)) {
      out.push(`<figure class="res-img">${inlineMd(line.trim(), imgMap)}</figure>`);
      i++;
      continue;
    }
    if (/^\s*\|/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        rows.push(lines[i].trim());
        i++;
      }
      const parsed = rows
        .map((r) =>
          r
            .replace(/^\|/, '')
            .replace(/\|$/, '')
            .split('|')
            .map((c) => c.trim())
        )
        .filter((cells) => !cells.every((c) => /^:?-{2,}:?$/.test(c) || c === ''));
      if (parsed.length) {
        const [head, ...body] = parsed;
        out.push(
          `<div class="table-wrap"><table><thead><tr>${head
            .map((c) => `<th>${inlineMd(c, imgMap)}</th>`)
            .join('')}</tr></thead><tbody>${body
            .map((r) => `<tr>${r.map((c) => `<td>${inlineMd(c, imgMap)}</td>`).join('')}</tr>`)
            .join('')}</tbody></table></div>`
        );
      }
      continue;
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
        i++;
      }
      out.push(`<ul>${items.map((t) => `<li>${inlineMd(t, imgMap)}</li>`).join('')}</ul>`);
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !isSpecial(lines[i])) {
      para.push(lines[i]);
      i++;
    }
    if (para.length) {
      // Reflow PDF line wraps into readable prose, but keep intentional short
      // lines (litany responses, labels) as line breaks.
      let html = inlineMd(para[0].trim(), imgMap);
      for (let k = 1; k < para.length; k++) {
        const prev = para[k - 1].trim();
        const hardBreak = prev.length < 80 && /[.!?:;”"'’)\]]$/.test(prev);
        html += (hardBreak ? '<br>' : ' ') + inlineMd(para[k].trim(), imgMap);
      }
      out.push(`<p>${html}</p>`);
    }
  }
  return out.join('\n');
}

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
  const SITE_RES_DIR = path.join(SITE_ROOT, 'resources');
  const SITE_RES_IMG = path.join(SITE_RES_DIR, 'img');
  const SITE_RES_FILES = path.join(SITE_RES_DIR, 'files');

  await rm(RES_MD_DIR, { recursive: true, force: true });
  await rm(SITE_RES_DIR, { recursive: true, force: true });
  await mkdir(RES_MD_IMG, { recursive: true });
  await mkdir(SITE_RES_IMG, { recursive: true });
  await mkdir(SITE_RES_FILES, { recursive: true });
  await mkdir(path.join(SITE_RES_DIR), { recursive: true });

  const writtenMdImgs = new Set();
  const writtenSiteImgs = new Set();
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
      if (!writtenSiteImgs.has(name)) {
        await writeFile(path.join(SITE_RES_IMG, name), buf);
        writtenSiteImgs.add(name);
      }
      imgMap.set(src, `img/${name}`);
    }
    md = md.replace(imgRe, (full, src) => {
      const mapped = imgMap.get(src.trim());
      return mapped ? full.replace(src, mapped) : full;
    });
    r._md = md;
    r._imgMap = imgMap;
    r._text = md
      .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
      .replace(/^#{1,6}\s*/gm, '')
      .replace(/\|/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    // Copy PDF into the site
    await copyFile(pdfPath, path.join(SITE_RES_FILES, path.basename(pdfPath)));
    r._sitePdf = `files/${path.basename(pdfPath)}`;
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
    if (r.file) header.push(`**Original file:** ${r.file.name}${r.fileInfo ? ` (${r.fileInfo})` : ''}  `);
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
      txt = txt.slice(0, sIdx).trimEnd() + '\n\n' + sectionLines.join('\n') + '\n\n' + txt.slice(eIdx + end.length).replace(/^\n+/, '');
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

  // ---------- Offline site ----------
  const htmlPage = ({ title, body, prefix = '' }) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(title)} — Book of Truth (local copy)</title>
<link rel="stylesheet" href="${prefix}style.css">
${THEME_HEAD_SCRIPT}
</head>
<body>
<div class="wrap">
<header class="site">
  <a href="${prefix}index.html">Book of Truth — Local Copy</a>
  <nav>
    <a href="${prefix}index.html">Contents</a>
    <a href="${prefix}search.html">Search</a>
    <a href="${prefix}resources.html">Resources</a>
    <a href="${prefix}pages/intro.html">Introduction</a>
    ${THEME_SWITCH_HTML}
  </nav>
</header>
${body}
<footer class="site">
  Local offline copy of <a href="${SITE_SOURCE}">botmission.org</a>, captured ${captured}.
  All content belongs to the original publisher. Unofficial personal archive; no endorsement implied.
</footer>
</div>
<script src="${prefix}theme.js"></script>
</body>
</html>
`;

  const byCat = new Map();
  for (const r of data.resources) {
    const cat = r.category || 'Other';
    if (!byCat.has(cat)) byCat.set(cat, []);
    byCat.get(cat).push(r);
  }

  // Resources index page
  {
    const parts = [];
    parts.push(`<div class="crumbs"><a href="index.html">Contents</a> › Downloads &amp; Resources</div>`);
    parts.push(`<h1>Downloads &amp; Resources</h1>`);
    parts.push(
      `<p class="lede">${data.resources.length} resources from the site's Downloads section, captured ${captured}. PDFs are converted to readable pages below; the original PDFs are also saved locally.</p>`
    );
    for (const [cat, list] of byCat) {
      parts.push(`<h2>${escHtml(cat)}</h2>`);
      parts.push(`<ul class="toc">`);
      for (const r of list) {
        parts.push(
          `<li><span class="num">${r.id}</span><a href="resources/${r.slug}.html">${escHtml(r.title)}</a>${
            r.fileInfo ? `<span class="date">${escHtml(r.fileInfo)}</span>` : ''
          }</li>`
        );
      }
      parts.push(`</ul>`);
    }
    await writeFile(
      path.join(SITE_ROOT, 'resources.html'),
      htmlPage({ title: 'Downloads & Resources', body: parts.join('\n') })
    );
  }

  // Individual resource pages
  const searchEntries = [];
  for (const r of data.resources) {
    const metaParts = [
      r.category ? escHtml(r.category) : null,
      r.author ? `by ${escHtml(r.author)}` : null,
      r.date ? escHtml(r.date) : null,
      r.version ? `v${escHtml(r.version)}` : null,
    ].filter(Boolean);
    const links = [`<a href="${escHtml(r.url)}">Original page</a>`];
    if (r._sitePdf) links.push(`<a href="${escHtml(r._sitePdf)}">Download PDF (${escHtml(r.file?.name || '')})</a>`);
    const body = `<div class="crumbs"><a href="../index.html">Contents</a> › <a href="../resources.html">Downloads &amp; Resources</a>${
      r.category ? ` › ${escHtml(r.category)}` : ''
    }</div>
<h1>${escHtml(r.title)}</h1>
<p class="meta">${metaParts.join(' · ')}${metaParts.length ? ' · ' : ''}${links.join(' · ')}</p>
${r.description ? `<p class="lede">${escHtml(r.description)}</p>` : ''}
<article class="resource-article">
${
  r._hasMarkdown
    ? renderMarkdown(r._md, r._imgMap)
    : '<p class="status">No converted text available for this resource.</p>'
}
</article>`;
    await writeFile(
      path.join(SITE_RES_DIR, `${r.slug}.html`),
      htmlPage({ title: r.title, body, prefix: '../' })
    );
    searchEntries.push({
      kind: 'resource',
      slug: r.slug,
      href: `resources/${r.slug}.html`,
      title: r.title,
      date: r.date || '',
      section: `Downloads · ${r.category || 'Other'}`,
      text: r._text || r.description || '',
    });
  }

  // Append extra CSS for resource pages
  const cssFile = path.join(SITE_ROOT, 'style.css');
  if (existsSync(cssFile)) {
    let css = await readFile(cssFile, 'utf8');
    const marker = '/* resources */';
    if (!css.includes(marker)) {
      css += `\n${marker}\n.resource-article p { margin: 0 0 1em; }\n.resource-article h2, .resource-article h3 { margin-top: 1.6rem; }\n.resource-article img { max-width: 100%; height: auto; display: block; margin: 1rem auto; border-radius: 6px; }\n.resource-article .res-img { margin: 1.2rem 0; text-align: center; }\n.resource-article .table-wrap { overflow-x: auto; }\n.resource-article table { border-collapse: collapse; font-size: .85rem; margin: 1rem 0; }\n.resource-article th, .resource-article td { border: 1px solid var(--rule); padding: .3rem .5rem; }\n`;
      await writeFile(cssFile, css);
    }
  }

  // Update search index (replace any previous resource entries)
  const searchIndexFile = path.join(SITE_ROOT, 'search-index.js');
  if (existsSync(searchIndexFile)) {
    const raw = await readFile(searchIndexFile, 'utf8');
    const m = raw.match(/window\.BOT_SEARCH_INDEX\s*=\s*([\s\S]*?);\s*$/);
    if (m) {
      let entries = JSON.parse(m[1]);
      entries = entries.filter((e) => e.kind !== 'resource').concat(searchEntries);
      await writeFile(searchIndexFile, `window.BOT_SEARCH_INDEX = ${JSON.stringify(entries)};\n`);
    }
  }

  if (missingConverted.length) {
    console.log(`Resources without converted Markdown (${missingConverted.length}): ${missingConverted.join(', ')}`);
  }
  console.log(
    `Built resources: ${data.resources.length} Markdown files, ${writtenSiteImgs.size} unique images, site pages + PDFs.`
  );
}

// Allow running standalone: node scripts/build-resources.mjs
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await buildResources();
}
