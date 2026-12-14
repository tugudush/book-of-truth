// Convert raw HTML in raw/ into:
//   data/messages.json   structured archive (all pages + content)
//   book-of-truth/       Markdown mirror (README, index, one file per message)
//   site/                self-contained offline HTML site with client-side search
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { THEME_HEAD_SCRIPT, THEME_SWITCH_HTML } from './theme.mjs';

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
const cleanText = (s) => decodeEntities(stripTags(s.replace(/<br\s*\/?>/gi, ' '))).replace(/\s+/g, ' ').trim();
const escHtml = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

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
  s = s.split('\n').map((l) => l.replace(/^[ \t]+/, '')).join('\n');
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
  const desc = cleanText((html.match(/<p id="pageDescription"[^>]*>([\s\S]*?)<\/p>/) || [])[1] || '');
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
const resourcesData = existsSync(resourcesPath) ? JSON.parse(readFileSync(resourcesPath, 'utf8')) : null;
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
  lines.push(`**Section:** ${page.sectionTitle}${page.groupTitle && !page.groupDirect ? ` › ${page.groupTitle}` : ''}  `);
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
idx.push(`Offline copy of <${SITE_SOURCE}> (Book of Truth Mission), saved ${catalog.fetchedAt.slice(0, 10)}.`, '');
idx.push(`- ${mdLink('introduction.md', 'Book of Truth: Introduction')}`);
for (const section of sections) {
  const count = section.groups.reduce((n, g) => n + g.pages.length, 0);
  idx.push(
    `- ${mdLink(`${section.slug}/README.md`, section.title)} — ${count} ${count === 1 ? 'entry' : 'entries'}${section.description ? ` *(${section.description})*` : ''}`
  );
  for (const group of section.groups) {
    if (!group.pages.length || group.direct) continue;
    idx.push(`  - ${mdLink(`${section.slug}/${group.slug}/README.md`, group.title)} (${group.pages.length})`);
  }
}
idx.push('');
idx.push('For a browsable version open `site/index.html` in a browser.');
idx.push('');
await writeFile(path.join(MD_ROOT, 'index.md'), idx.join('\n'));

// README.md at repo root and inside book-of-truth
const totalPages = allPages.length + 1;
const counts = sections.map((s) => `${s.title}: ${s.groups.reduce((n, g) => n + g.pages.length, 0)}`).join('; ');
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

// ---------- Offline HTML site ----------
const SITE_ROOT = path.join(ROOT, 'site');
await rm(SITE_ROOT, { recursive: true, force: true });
await mkdir(path.join(SITE_ROOT, 'pages'), { recursive: true });

const CSS = `:root {
  color-scheme: light;
  --bg: #fbf8f1; --panel: #fffdf8; --ink: #2a2620; --muted: #6f675c;
  --accent: #7a2e1d; --accent-soft: #f0e2d8; --rule: #e2d8c8; --mark: #ffe9a8;
}
:root[data-theme="dark"] {
  color-scheme: dark;
  --bg: #191714; --panel: #211e1a; --ink: #e8e2d6; --muted: #a69c8c;
  --accent: #e0a080; --accent-soft: #33261f; --rule: #3a342c; --mark: #6b5a1e;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    --bg: #191714; --panel: #211e1a; --ink: #e8e2d6; --muted: #a69c8c;
    --accent: #e0a080; --accent-soft: #33261f; --rule: #3a342c; --mark: #6b5a1e;
  }
}
* { box-sizing: border-box; }
html { font-size: 18px; }
body { margin: 0; background: var(--bg); color: var(--ink);
  font-family: Georgia, 'Iowan Old Style', 'Times New Roman', serif; line-height: 1.65; }
.wrap { max-width: 780px; margin: 0 auto; padding: 1.25rem 1.25rem 4rem; }
header.site { border-bottom: 1px solid var(--rule); margin-bottom: 1.5rem; padding-bottom: .9rem; }
header.site a { color: var(--accent); text-decoration: none; font-weight: 700; letter-spacing: .02em; }
header.site nav { display: flex; gap: 1.1rem; flex-wrap: wrap; font-family: system-ui, sans-serif;
  font-size: .82rem; margin-top: .35rem; }
header.site nav a { color: var(--muted); font-weight: 500; }
.theme-switch { display: inline-flex; margin-left: auto; gap: .15rem; padding: .15rem;
  border: 1px solid var(--rule); border-radius: 999px; background: var(--panel); align-self: center; }
.theme-switch button { display: inline-flex; align-items: center; justify-content: center;
  width: 1.8rem; height: 1.8rem; padding: 0; border: 0; border-radius: 999px;
  background: transparent; color: var(--muted); cursor: pointer; }
.theme-switch button:hover { color: var(--ink); }
.theme-switch button.active { background: var(--accent-soft); color: var(--accent); }
.theme-switch button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.theme-switch svg { width: 1rem; height: 1rem; display: block; }
h1 { font-size: 1.65rem; line-height: 1.25; margin: .3rem 0 .5rem; }
h2 { font-size: 1.2rem; margin: 1.8rem 0 .5rem; border-bottom: 1px solid var(--rule); padding-bottom: .25rem; }
a { color: var(--accent); }
.crumbs { font-family: system-ui, sans-serif; font-size: .8rem; color: var(--muted); margin-bottom: .4rem; }
.crumbs a { color: var(--muted); }
.meta { font-family: system-ui, sans-serif; font-size: .82rem; color: var(--muted); margin-bottom: 1.1rem; }
.lede { color: var(--muted); font-style: italic; }
article { background: var(--panel); border: 1px solid var(--rule); border-radius: 10px;
  padding: 1.35rem 1.5rem; }
article p { margin: 0 0 1em; }
article b, article strong { font-weight: 700; }
article font { color: inherit; }
ul.toc { list-style: none; padding: 0; margin: .5rem 0 0; }
ul.toc li { border-bottom: 1px solid var(--rule); padding: .5rem 0; display: grid;
  grid-template-columns: 3.1rem 1fr auto; gap: .7rem; align-items: baseline; }
ul.toc .num { font-family: system-ui, sans-serif; font-size: .75rem; color: var(--muted); }
ul.toc .date { font-family: system-ui, sans-serif; font-size: .74rem; color: var(--muted);
  white-space: nowrap; }
@media (max-width: 600px) {
  ul.toc li { grid-template-columns: 3.1rem 1fr; }
  ul.toc .date { grid-column: 2; }
}
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: .9rem; margin: 1rem 0; }
.card { display: block; background: var(--panel); border: 1px solid var(--rule); border-radius: 10px;
  padding: 1rem 1.1rem; text-decoration: none; color: inherit; }
.card:hover { border-color: var(--accent); }
.card h3 { margin: 0 0 .25rem; color: var(--accent); font-size: 1.05rem; }
.card p { margin: 0; color: var(--muted); font-size: .82rem; font-family: system-ui, sans-serif; }
.pager { display: flex; justify-content: space-between; gap: 1rem; margin-top: 1.5rem;
  font-family: system-ui, sans-serif; font-size: .85rem; }
.pager a { text-decoration: none; max-width: 48%; }
.pager .next { text-align: right; margin-left: auto; }
footer.site { margin-top: 2.5rem; padding-top: 1rem; border-top: 1px solid var(--rule);
  font-family: system-ui, sans-serif; font-size: .78rem; color: var(--muted); }
.searchbox { width: 100%; font: inherit; font-size: 1rem; padding: .65rem .8rem; margin: .6rem 0 1rem;
  border: 1px solid var(--rule); border-radius: 8px; background: var(--panel); color: var(--ink); }
.result { background: var(--panel); border: 1px solid var(--rule); border-radius: 8px;
  padding: .8rem 1rem; margin-bottom: .7rem; }
.result h3 { margin: 0 0 .2rem; font-size: 1.02rem; }
.result .meta { margin: 0 0 .35rem; }
.result p { margin: 0; font-size: .9rem; }
mark { background: var(--mark); color: inherit; }
.status { color: var(--muted); font-family: system-ui, sans-serif; font-size: .85rem; }
`;

await writeFile(path.join(SITE_ROOT, 'style.css'), CSS);

// Colour-mode preference (light / dark / system), persisted in localStorage.
// The head script and the icon-based switch markup come from ./theme.mjs.
const THEME_JS = `(function () {
  var KEY = 'bot-theme';
  var root = document.documentElement;
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function getPref() {
    try {
      var v = localStorage.getItem(KEY);
      if (v === 'light' || v === 'dark') return v;
    } catch (e) {}
    return 'system';
  }

  function apply(pref) {
    if (pref === 'light' || pref === 'dark') root.setAttribute('data-theme', pref);
    else root.removeAttribute('data-theme');
    var buttons = document.querySelectorAll('[data-theme-set]');
    for (var i = 0; i < buttons.length; i++) {
      var on = buttons[i].getAttribute('data-theme-set') === pref;
      buttons[i].classList.toggle('active', on);
      buttons[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function setPref(pref) {
    try {
      if (pref === 'system') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, pref);
    } catch (e) {}
    apply(pref);
  }

  apply(getPref());

  document.addEventListener('click', function (e) {
    var el = e.target;
    while (el && el !== document) {
      if (el.getAttribute && el.getAttribute('data-theme-set')) {
        setPref(el.getAttribute('data-theme-set'));
        return;
      }
      el = el.parentNode;
    }
  });

  if (mq) {
    var onChange = function () {
      if (getPref() === 'system') apply('system');
    };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
  }
})();
`;
await writeFile(path.join(SITE_ROOT, 'theme.js'), THEME_JS);

function htmlPage({ title, body, prefix = '', navSearch = true }) {
  return `<!DOCTYPE html>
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
    ${navSearch ? `<a href="${prefix}search.html">Search</a>` : ''}
    <a href="${prefix}resources.html">Resources</a>
    <a href="${prefix}pages/${introSlug}.html">Introduction</a>
    ${THEME_SWITCH_HTML}
  </nav>
</header>
${body}
<footer class="site">
  Local offline copy of <a href="${SITE_SOURCE}">botmission.org</a>, captured ${catalog.fetchedAt.slice(0, 10)}.
  All content belongs to the original publisher. Unofficial personal archive; no endorsement implied.
</footer>
</div>
<script src="${prefix}theme.js"></script>
</body>
</html>
`;
}

// Site index
{
  const cards = [];
  cards.push(`<a class="card" href="pages/${introSlug}.html"><h3>Book of Truth: Introduction</h3><p>Start here</p></a>`);
  for (const section of sections) {
    const count = section.groups.reduce((n, g) => n + g.pages.length, 0);
    cards.push(
      `<a class="card" href="${section.slug}.html"><h3>${escHtml(section.title)}</h3><p>${count} ${
        count === 1 ? 'entry' : 'entries'
      }${section.description ? ` · ${escHtml(section.description)}` : ''}</p></a>`
    );
  }
  if (resourcesData) {
    cards.push(
      `<a class="card" href="resources.html"><h3>Downloads &amp; Resources</h3><p>${resourcesData.count} PDFs converted to Markdown · Seal of the Living God, prayers, excerpts, booklets</p></a>`
    );
  }
  const body = `
<h1>Book of Truth</h1>
<p class="lede">A complete offline copy of the Book of Truth Mission website (botmission.org): ${totalPages} pages, captured ${catalog.fetchedAt.slice(0, 10)}.</p>
<p><a href="search.html">Search all pages →</a></p>
<div class="cards">
${cards.join('\n')}
</div>
`;
  await writeFile(path.join(SITE_ROOT, 'index.html'), htmlPage({ title: 'Home', body }));
}

// Section pages
for (const section of sections) {
  const parts = [];
  parts.push(`<div class="crumbs"><a href="index.html">Contents</a></div>`);
  parts.push(`<h1>${escHtml(section.title)}</h1>`);
  if (section.description) parts.push(`<p class="lede">${escHtml(section.description)}</p>`);
  for (const group of section.groups) {
    parts.push(`<h2>${escHtml(group.title)}</h2>`);
    if (!group.pages.length) {
      parts.push(`<p class="status">This category is empty on the source site.</p>`);
      continue;
    }
    parts.push(`<ul class="toc">`);
    for (const p of group.pages) {
      parts.push(
        `<li><span class="num">${p.number ?? ''}</span><a href="pages/${p.slug}.html">${escHtml(p.title)}</a>${
          p.date ? `<span class="date">${escHtml(p.date)}</span>` : ''
        }</li>`
      );
    }
    parts.push(`</ul>`);
  }
  await writeFile(
    path.join(SITE_ROOT, `${section.slug}.html`),
    htmlPage({ title: section.title, body: parts.join('\n') })
  );
}

// Ordered list for prev/next navigation (intro first)
const ordered = [intro, ...allPages];
const neighbours = new Map();
ordered.forEach((p, i) => {
  neighbours.set(p.slug, { prev: ordered[i - 1] || null, next: ordered[i + 1] || null });
});

// Rewrite links inside source article HTML to local page files where possible
function localiseBodyHtml(html) {
  return html.replace(/href\s*=\s*"([^"]*)"/gi, (full, href) => {
    let m = href.match(/^(?:index\.php\?|https?:\/\/(?:www\.)?botmission\.org\/index\.php\?)?pages\/([^/"?#]+)\/?$/i);
    if (m) return `href="${m[1]}.html"`;
    return `href="${resolveUrl(href)}"`;
  });
}

// Individual pages
for (const p of ordered) {
  const nb = neighbours.get(p.slug);
  const isIntro = p.slug === introSlug;
  const crumbs = isIntro
    ? `<div class="crumbs"><a href="../index.html">Contents</a></div>`
    : `<div class="crumbs"><a href="../index.html">Contents</a> › <a href="../${p.sectionSlug}.html">${escHtml(
        p.sectionTitle
      )}</a>${
        p.groupDirect ? '' : ` › ${escHtml(p.groupTitle)}`
      }</div>`;
  const heading = p.number ? `${p.number} ${p.title}` : p.title;
  const meta = [
    p.date ? escHtml(p.date) : null,
    !isIntro
      ? `<a href="${p.url}">Original page</a>`
      : `<a href="${p.url}">Original page</a>`,
  ]
    .filter(Boolean)
    .join(' · ');
  const pager = `<nav class="pager">
${nb.prev ? `<a class="prev" href="${nb.prev.slug}.html">← ${escHtml(nb.prev.title)}</a>` : '<span></span>'}
${nb.next ? `<a class="next" href="${nb.next.slug}.html">${escHtml(nb.next.title)} →</a>` : '<span></span>'}
</nav>`;
  const body = `${crumbs}
<h1>${escHtml(heading)}</h1>
<p class="meta">${meta}</p>
<article>${localiseBodyHtml(p.bodyHtml)}</article>
${pager}`;
  await writeFile(
    path.join(SITE_ROOT, 'pages', `${p.slug}.html`),
    htmlPage({ title: p.title, body, prefix: '../' })
  );
}

// Search index + page
const searchEntries = ordered.map((p) => ({
  slug: p.slug,
  href: `pages/${p.slug}.html`,
  title: p.number ? `${p.number} ${p.title}` : p.title,
  date: p.date || '',
  section: p.sectionTitle || (p.kind === 'intro' ? 'Introduction' : ''),
  text: p.bodyText,
}));
await writeFile(
  path.join(SITE_ROOT, 'search-index.js'),
  `window.BOT_SEARCH_INDEX = ${JSON.stringify(searchEntries)};\n`
);

const searchJs = `(function () {
  var input = document.getElementById('q');
  var results = document.getElementById('results');
  var status = document.getElementById('status');
  var data = window.BOT_SEARCH_INDEX || [];
  function esc(s) {
    return s.replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function highlight(text, terms) {
    var out = esc(text);
    terms.forEach(function (t) {
      if (!t) return;
      var re = new RegExp('(' + t.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&') + ')', 'gi');
      out = out.replace(re, '<mark>$1</mark>');
    });
    return out;
  }
  function run() {
    var q = input.value.trim().toLowerCase();
    results.innerHTML = '';
    if (!q) { status.textContent = data.length + ' pages indexed.'; return; }
    var terms = q.split(/\\s+/).filter(Boolean);
    var hits = [];
    for (var i = 0; i < data.length; i++) {
      var e = data[i];
      var hay = (e.title + ' ' + e.date + ' ' + e.section + ' ' + e.text).toLowerCase();
      var ok = terms.every(function (t) { return hay.indexOf(t) !== -1; });
      if (!ok) continue;
      var score = 0;
      terms.forEach(function (t) {
        if (e.title.toLowerCase().indexOf(t) !== -1) score += 10;
      });
      hits.push({ e: e, score: score });
    }
    hits.sort(function (a, b) { return b.score - a.score; });
    status.textContent = hits.length + (hits.length === 1 ? ' result' : ' results');
    hits.slice(0, 100).forEach(function (h) {
      var e = h.e;
      var lower = e.text.toLowerCase();
      var pos = lower.indexOf(terms[0]);
      var start = Math.max(0, pos - 90);
      var snippet = (start > 0 ? '…' : '') + e.text.slice(start, start + 260) + (start + 260 < e.text.length ? '…' : '');
      var div = document.createElement('div');
      div.className = 'result';
      div.innerHTML =
        '<h3><a href="' + (e.href || ('pages/' + e.slug + '.html')) + '">' + highlight(e.title, terms) + '</a></h3>' +
        '<p class="meta">' + esc(e.section) + (e.date ? ' · ' + esc(e.date) : '') + '</p>' +
        '<p>' + (pos >= 0 ? highlight(snippet, terms) : esc(snippet)) + '</p>';
      results.appendChild(div);
    });
  }
  input.addEventListener('input', run);
  run();
})();
`;
await writeFile(path.join(SITE_ROOT, 'search.js'), searchJs);

const searchBody = `
<h1>Search</h1>
<input class="searchbox" id="q" type="search" placeholder="Search titles and text, e.g. “Crusade Prayer”, “Warning”, “Rosary”" autofocus>
<p class="status" id="status"></p>
<div id="results"></div>
<script src="search-index.js"></script>
<script src="search.js"></script>
`;
await writeFile(
  path.join(SITE_ROOT, 'search.html'),
  htmlPage({ title: 'Search', body: searchBody, navSearch: false })
);

// Root README
await writeFile(
  path.join(ROOT, 'README.md'),
  [
    '# Book of Truth — local copy',
    '',
    'A complete offline snapshot of the **Book of Truth Mission** website at <https://www.botmission.org/index.php>.',
    '',
    `Captured ${catalog.fetchedAt.slice(0, 10)}: ${totalPages} pages (Introduction, Volumes I–V, Crusade Prayers, Litanies).`,
    '',
    '## Where to read',
    '',
    '- **Browsable offline site:** open [`site/index.html`](site/index.html) in any browser (works from `file://`, includes full-text search, the Downloads section, and a Light / Dark / System colour-mode switch in the header).',
    '- **Markdown mirror:** [`book-of-truth/index.md`](book-of-truth/index.md) — one Markdown file per message, organised by volume and category, plus [`book-of-truth/resources/`](book-of-truth/resources/README.md) for the downloaded PDFs converted to Markdown.',
    '- **Structured data:** [`data/messages.json`](data/messages.json) and [`data/resources.json`](data/resources.json) — all pages/resources with titles, dates, categories, HTML and text.',
    '- **Original files:** [`raw/`](raw/) — raw source HTML for every page and category listing, plus the original PDFs in `raw/resources/files/`.',
    '',
    '## Layout',
    '',
    '- `scripts/crawl-listings.mjs` — downloads the index and category listings, builds `data/catalog.json`.',
    '- `scripts/crawl-pages.mjs` — downloads every page to `raw/pages/<slug>.html` (resumable).',
    '- `scripts/crawl-resources.mjs` — downloads the Downloads/Resources section (`raw/resources/`, `data/resources.json`; resumable).',
    '- `scripts/build.mjs` — parses raw pages and generates `book-of-truth/`, `site/`, and `data/messages.json`; then runs the resources build if `data/resources.json` exists.',
    '- `scripts/build-resources.mjs` — converts the resource PDFs (already converted with the PDF-to-Markdown skill) into `book-of-truth/resources/`, `site/resources/`, and updates search.',
    '',
    '## Notes',
    '',
    '- All content is reproduced from the source site; copyright and all rights remain with the original publisher.',
    '- This is an unofficial personal archive, provided as-is, and does not imply endorsement of the content.',
    '- The source site\'s "Other Book of Truth Prayers" category is empty; it is included for completeness.',
    '- The source site notes on resource downloads: "The file may be downloaded for your personal use. Modifications in any form are not permitted." The converted Markdown/HTML is a format conversion for personal offline reading only.',
    '',
  ].join('\n')
);

console.log(`Wrote offline site to site/ (${ordered.length} pages, search index ${(
  JSON.stringify(searchEntries).length / 1024 / 1024
).toFixed(1)} MB)`);

// Build the Downloads / Resources section too when it has been crawled
if (resourcesData) {
  const { buildResources } = await import('./build-resources.mjs');
  await buildResources();
}
