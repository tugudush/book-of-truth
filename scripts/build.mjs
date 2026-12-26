// Convert raw HTML in raw/ into:
//   data/messages.json   structured archive (all pages + content)
//   book-of-truth/       Markdown mirror (README, index, one file per message)
import { writeFile, mkdir, rm } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const RAW_PAGES = path.join(ROOT, 'raw', 'pages');
const SITE_SOURCE = 'https://www.botmission.org/index.php';

// ---------- text helpers ----------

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

const stripTags = (s) => s.replace(/<[^>]+>/g, ' ');
const cleanText = (s) =>
  decodeEntities(stripTags(s.replace(/<br\s*\/?>/gi, ' ')))
    .replace(/\s+/g, ' ')
    .trim();

function resolveUrl(href) {
  href = href.trim();
  if (/^https?:\/\//i.test(href)) return href;
  if (href.startsWith('index.php?')) return `${SITE_SOURCE.split('/index.php')[0]}/${href}`;
  if (href.startsWith('pages/')) return `${SITE_SOURCE}?${href}`;
  if (href.startsWith('/')) return `https://www.botmission.org${href}`;
  return href;
}

function htmlToMarkdown(html) {
  let s = html;
  // Links -> [text](url)
  s = s.replace(/<a\s+[^>]*href\s*=\s*"([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, text) => {
    return `[${cleanText(text)}](${resolveUrl(href)})`;
  });
  // Line breaks: two or more -> paragraph break, single -> markdown hard break
  s = s.replace(/(?:\s*<br\s*\/?>\s*){2,}/gi, '\n\n');
  s = s.replace(/<br\s*\/?>/gi, '  \n');
  // Paragraph tags
  s = s.replace(/<\/?p[^>]*>/gi, '\n\n');
  // Bold / italic
  s = s.replace(/<(b|strong)>/gi, '**').replace(/<\/(b|strong)>/gi, '**');
  s = s.replace(/<(i|em)>/gi, '*').replace(/<\/(i|em)>/gi, '*');
  // Font colour tags are dropped, text kept
  s = s.replace(/<\/?font[^>]*>/gi, '');
  // Any remaining tags
  s = s.replace(/<[^>]+>/g, '');
  s = decodeEntities(s);
  // Normalise
  s = s.replace(/\r\n/g, '\n');
  s = s
    .split('\n')
    .map((l) => l.replace(/^[ \t]+/, ''))
    .join('\n');
  s = s.replace(/[ \t]+\n(?![ ])/g, '\n'); // keep intentional two-space hard breaks
  s = s.replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

function safeFilename(name, maxLen = 90) {
  let n = name
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, "'")
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  if (n.length > maxLen) n = n.slice(0, maxLen).trim();
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(n)) n = `${n}_`;
  return n || 'untitled';
}

const pad = (n, w) => String(n).padStart(w, '0');

// ---------- article parsing ----------

function parseArticle(articleHtml, pageDesc) {
  let rest = articleHtml.trim();
  let heading = null;

  // 1. Leading bold heading, e.g. <b>1 Title<br /><br /></b> or <B>...</B>
  let m = rest.match(/^(?:<br\s*\/?>\s*)*<(b|strong)>([\s\S]*?)<\/\1>/i);
  if (m) {
    heading = cleanText(m[2]);
    rest = rest.slice(m[0].length);
  } else {
    // 2. Fallback: numbered heading before the <i> date (some pages lack the opening <b>)
    const im = rest.match(/^([\s\S]{1,500}?)<i>/i);
    if (im) {
      const candidate = cleanText(im[1].replace(/<\/b>/gi, ' '));
      if (/^\d{1,4}\s+\S/.test(candidate)) {
        heading = candidate;
        rest = rest.slice(im[1].length);
      }
    }
  }

  rest = rest.replace(/^(?:\s|<br\s*\/?>)+/i, '');

  // Date: from the listing/pageDescription first, else from the article itself.
  // Always strip a leading date block from the body (either <i>date</i> or plain text).
  let date = pageDesc || null;
  const im = rest.match(/^<i>([\s\S]*?)<\/i>\s*/i);
  if (im && /\d{4}/.test(im[1])) {
    if (!date) date = cleanText(im[1]);
    rest = rest.slice(im[0].length);
  } else {
    const dm = rest.match(
      /^([A-Z][a-z]+day,?\s+[^<]{3,60}?(?:@\s*\d{1,2}:\d{2}|\d{1,2}[.:]\d{2}))\s*(?:<br\s*\/?>\s*)*/i
    );
    if (dm) {
      if (!date) date = cleanText(dm[1]);
      rest = rest.slice(dm[0].length);
    }
  }

  rest = rest.replace(/^(?:\s|<br\s*\/?>)+/i, '');

  // Heading analysis
  let number = null;
  let title = heading || '';
  if (heading) {
    const nm = heading.match(/^(\d{1,4})\s+(.+)$/);
    if (nm) {
      number = parseInt(nm[1], 10);
      title = nm[2].trim();
    }
  }

  return { heading, number, title, date, bodyHtml: rest.trim() };
}

function parsePage(slug) {
  const html = readFileSync(path.join(RAW_PAGES, `${slug}.html`), 'utf8');
  const h1 = cleanText((html.match(/<h1>([\s\S]*?)<\/h1>/) || [])[1] || '');
  const desc = cleanText(
    (html.match(/<p id="pageDescription"[^>]*>([\s\S]*?)<\/p>/) || [])[1] || ''
  );
  const start = html.indexOf('<article>');
  const end = html.indexOf('</article>');
  const articleHtml = start >= 0 && end > start ? html.slice(start + '<article>'.length, end) : '';
  const parsed = parseArticle(articleHtml, desc || null);

  const bodyText = cleanText(parsed.bodyHtml);
  const bodyMd = htmlToMarkdown(parsed.bodyHtml);

  return {
    slug,
    url: `${SITE_SOURCE}?pages/${slug}/`,
    h1,
    heading: parsed.heading,
    number: parsed.number,
    title: parsed.title || h1,
    date: parsed.date,
    bodyHtml: parsed.bodyHtml,
    bodyMarkdown: bodyMd,
    bodyText,
    sourceHtml: html,
  };
}

// ---------- build archive tree ----------

const catalog = JSON.parse(readFileSync(path.join(ROOT, 'data', 'catalog.json'), 'utf8'));
const resourcesPath = path.join(ROOT, 'data', 'resources.json');
const resourcesData = existsSync(resourcesPath)
  ? JSON.parse(readFileSync(resourcesPath, 'utf8'))
  : null;
const childIds = new Set(Object.values(catalog.sections).flatMap((s) => s.children));
const topLevel = Object.values(catalog.sections).filter((s) => !childIds.has(s.id));

const SECTION_SLUGS = {
  'book-of-truth-volume-i.98': 'volume-i',
  'book-of-truth-volume-ii.99': 'volume-ii',
  'book-of-truth-volume-iii.102': 'volume-iii',
  'book-of-truth-volume-iv.103': 'volume-iv',
  'book-of-truth-volume-v.108': 'volume-v',
  'book-of-truth-crusade-prayers.43': 'crusade-prayers',
  'book-of-truth-litanies.44': 'litanies',
  'other-book-of-truth-prayers.45': 'other-prayers',
};

const sections = [];
for (const top of topLevel) {
  const sectionSlug = SECTION_SLUGS[top.id] || top.id.split('.')[0];
  const groups = [];
  if (top.children.length) {
    for (const cid of top.children) {
      const g = catalog.sections[cid];
      groups.push({
        id: cid,
        title: g.title,
        pages: g.pages,
      });
    }
  }
  if (top.pages.length) {
    groups.push({ id: top.id, title: top.title, pages: top.pages, direct: true });
  }
  sections.push({
    id: top.id,
    slug: sectionSlug,
    title: top.title,
    description: top.description,
    groups,
  });
}

// Parse every page and assign archive order (intro first, then sections/groups/pages)
const introSlug = catalog.indexPages[0]?.slug || 'intro';
const intro = parsePage(introSlug);
intro.title = intro.h1;
intro.kind = 'intro';

let order = 0;
const allPages = [];
for (const section of sections) {
  for (let gi = 0; gi < section.groups.length; gi++) {
    const group = section.groups[gi];
    group.order = gi + 1;
    group.slug = group.direct ? section.slug : `${pad(gi + 1, 2)}-${group.id.split('.')[0]}`;
    group.pages = group.pages.map((p, idx) => {
      const page = parsePage(p.slug);
      page.order = order++;
      page.indexInGroup = idx + 1;
      page.sectionSlug = section.slug;
      page.sectionTitle = section.title;
      page.groupSlug = group.slug;
      page.groupTitle = group.title;
      page.groupDirect = !!group.direct;
      if (!page.heading && page.slug !== introSlug) page.title = page.h1;
      allPages.push(page);
      return page;
    });
  }
}

intro.order = -1;

// ---------- report extraction problems ----------
const problems = [];
for (const p of allPages) {
  if (!p.bodyText) problems.push(`empty body: ${p.slug}`);
  if (!p.date) problems.push(`missing date: ${p.slug}`);
  if (!p.heading) problems.push(`no bold heading (using h1): ${p.slug}`);
  if (/^[A-Z][a-z]+day,?\s+\w+\s+\d{1,2}/.test(p.bodyText.slice(0, 60))) {
    problems.push(`possible leftover date at body start: ${p.slug} :: ${p.bodyText.slice(0, 70)}`);
  }
}
if (problems.length) {
  console.log(`Extraction notes (${problems.length}):`);
  for (const x of problems.slice(0, 40)) console.log('  ' + x);
  if (problems.length > 40) console.log(`  ... and ${problems.length - 40} more`);
}

// ---------- write data/messages.json ----------
const strip = (p) => {
  const { sourceHtml, ...rest } = p;
  return rest;
};
await writeFile(
  path.join(ROOT, 'data', 'messages.json'),
  JSON.stringify(
    {
      source: SITE_SOURCE,
      fetchedAt: catalog.fetchedAt,
      builtAt: new Date().toISOString(),
      counts: { pages: allPages.length + 1, sections: sections.length },
      intro: strip(intro),
      sections: sections.map((s) => ({
        ...s,
        groups: s.groups.map((g) => ({ ...g, pages: g.pages.map(strip) })),
      })),
    },
    null,
    2
  )
);
console.log(`Wrote data/messages.json (${allPages.length + 1} pages)`);

// ---------- Markdown mirror ----------
const MD_ROOT = path.join(ROOT, 'book-of-truth');
await rm(MD_ROOT, { recursive: true, force: true });
await mkdir(MD_ROOT, { recursive: true });

const mdLink = (target, label) =>
  `[${label.replace(/[[\]]/g, '\\$&')}](${encodeURI(target).replace(/\(/g, '%28').replace(/\)/g, '%29')})`;

function writeMessageMd(filePath, page) {
  const lines = [];
  const headingText = page.number ? `${page.number} ${page.title}` : page.title;
  lines.push(`# ${headingText}`, '');
  if (page.date) lines.push(`**Date:** ${page.date}  `);
  lines.push(
    `**Section:** ${page.sectionTitle}${page.groupTitle && !page.groupDirect ? ` › ${page.groupTitle}` : ''}  `
  );
  lines.push(`**Original page:** <${page.url}>`, '');
  lines.push('---', '');
  lines.push(page.bodyMarkdown, '');
  return writeFile(filePath, lines.join('\n'));
}

// Introduction
await writeFile(
  path.join(MD_ROOT, 'introduction.md'),
  `# ${intro.title}\n\n**Original page:** <${intro.url}>\n\n---\n\n${intro.bodyMarkdown}\n`
);

// Section pages + per-message files
for (const section of sections) {
  const secDir = path.join(MD_ROOT, section.slug);
  await mkdir(secDir, { recursive: true });
  const sectionIndex = [];
  sectionIndex.push(`# ${section.title}`, '');
  if (section.description) sectionIndex.push(`*${section.description}*`, '');
  sectionIndex.push(`[← Table of contents](../index.md)`, '');

  for (const group of section.groups) {
    let targetDir = secDir;
    if (!group.direct) {
      targetDir = path.join(secDir, group.slug);
      await mkdir(targetDir, { recursive: true });
    }
    const items = [];
    const used = new Set();
    for (const page of group.pages) {
      const numPart = page.number ? pad(page.number, 4) : pad(page.indexInGroup, 4);
      const base = `${numPart} - ${safeFilename(page.title)}`;
      let fname = `${base}.md`;
      let k = 2;
      while (used.has(fname.toLowerCase())) fname = `${base} (${k++}).md`;
      used.add(fname.toLowerCase());
      await writeMessageMd(path.join(targetDir, fname), page);
      page.mdPath = path.relative(MD_ROOT, path.join(targetDir, fname)).replace(/\\/g, '/');
      page.mdDir = path.relative(MD_ROOT, targetDir).replace(/\\/g, '/');
      items.push(
        `- ${page.number ? `**${page.number}** ` : ''}${mdLink(fname, page.title)}${page.date ? ` — *${page.date}*` : ''}`
      );
    }

    if (group.direct) {
      sectionIndex.push(`## ${group.title}`, '');
      if (!items.length) sectionIndex.push('*No entries in this category on the source site.*', '');
      else sectionIndex.push(...items, '');
    } else {
      const groupReadme = [
        `# ${group.title}`,
        '',
        `*${section.title}* · [← ${section.title}](../README.md)`,
        '',
        ...(items.length ? items : ['*No entries in this category on the source site.*']),
        '',
      ];
      await writeFile(path.join(targetDir, 'README.md'), groupReadme.join('\n'));
      sectionIndex.push(
        `- ${mdLink(`${group.slug}/README.md`, group.title)} (${group.pages.length} ${
          group.pages.length === 1 ? 'message' : 'messages'
        })`
      );
    }
  }
  if (section.groups.some((g) => !g.direct)) sectionIndex.push('');
  await writeFile(path.join(secDir, 'README.md'), sectionIndex.join('\n'));
}

// Master index.md
const idx = [];
idx.push('# Book of Truth — Local Copy', '');
idx.push(
  `Offline copy of <${SITE_SOURCE}> (Book of Truth Mission), saved ${catalog.fetchedAt.slice(0, 10)}.`,
  ''
);
idx.push(`- ${mdLink('introduction.md', 'Book of Truth: Introduction')}`);
for (const section of sections) {
  const count = section.groups.reduce((n, g) => n + g.pages.length, 0);
  idx.push(
    `- ${mdLink(`${section.slug}/README.md`, section.title)} — ${count} ${count === 1 ? 'entry' : 'entries'}${section.description ? ` *(${section.description})*` : ''}`
  );
  for (const group of section.groups) {
    if (!group.pages.length || group.direct) continue;
    idx.push(
      `  - ${mdLink(`${section.slug}/${group.slug}/README.md`, group.title)} (${group.pages.length})`
    );
  }
}
idx.push('');
idx.push('For the browsable web app, run `npm run dev` or `npm run build && npm run preview`.');
idx.push('');
await writeFile(path.join(MD_ROOT, 'index.md'), idx.join('\n'));

// README.md at repo root and inside book-of-truth
const totalPages = allPages.length + 1;
const counts = sections
  .map((s) => `${s.title}: ${s.groups.reduce((n, g) => n + g.pages.length, 0)}`)
  .join('; ');
await writeFile(
  path.join(MD_ROOT, 'README.md'),
  [
    '# Book of Truth — Local Copy',
    '',
    'An offline snapshot of the **Book of Truth Mission** website at <https://www.botmission.org/index.php>,',
    'created for personal, offline reading.',
    '',
    `- **Pages mirrored:** ${totalPages} (Introduction + all messages and prayers)`,
    `- **Sections:** ${counts}`,
    `- **Captured:** ${catalog.fetchedAt.slice(0, 10)}`,
    '- **Source:** <https://www.botmission.org/index.php>',
    '',
    '## Contents',
    '',
    '- [`index.md`](index.md) — full table of contents',
    '- [`introduction.md`](introduction.md) — Book of Truth: Introduction',
    '- One folder per section (volumes, crusade prayers, litanies), each with a `README.md` index and one Markdown file per message.',
    '',
    '## Notes',
    '',
    '- All content is reproduced from the source site; copyright and all rights remain with the original publisher.',
    '- This is an unofficial personal archive, provided as-is, and does not imply endorsement of the content.',
    '- Text is converted from the site HTML to Markdown; bold, italics and line breaks are preserved.',
    '- Some source pages appear under more than one category (for example, crusade prayers are also listed among the numbered messages); each page is kept as published on the site.',
    '',
  ].join('\n')
);
console.log(`Wrote Markdown mirror to book-of-truth/`);

// Build the Downloads / Resources section too when it has been crawled
if (resourcesData) {
  const { buildResources } = await import('./build-resources.mjs');
  await buildResources();
}
