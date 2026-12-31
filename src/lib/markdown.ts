import { withBase } from './paths.ts';

export function escHtml(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function extractResourceBodyMarkdown(fullMd: string): string {
  const normalised = fullMd.replace(/\r\n/g, '\n');
  const sep = normalised.indexOf('\n---\n');
  if (sep !== -1) {
    return normalised.slice(sep + '\n---\n'.length).trim();
  }
  return normalised.trim();
}

function inlineMd(text: string, base: string): string {
  let s = escHtml(text);
  s = s.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt: string, src: string) => {
    const cleanSrc = src.trim();
    const resolved = cleanSrc.startsWith('img/')
      ? withBase(`resources/${cleanSrc}`, base)
      : cleanSrc;
    return `<img src="${escHtml(resolved)}" alt="${escHtml(alt)}" loading="lazy">`;
  });
  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label: string, href: string) => {
    return `<a href="${escHtml(href)}">${label}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  return s;
}

export function renderResourceMarkdown(md: string, base = '/'): string {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;

  const isSpecial = (l: string): boolean =>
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
      const level = Math.min(hm[1].length + 1, 6);
      out.push(`<h${level}>${inlineMd(hm[2], base)}</h${level}>`);
      i++;
      continue;
    }

    if (/^!\[[^\]]*\]\([^)]+\)\s*$/.test(line)) {
      out.push(`<figure class="res-img">${inlineMd(line.trim(), base)}</figure>`);
      i++;
      continue;
    }

    if (/^\s*\|/.test(line)) {
      const rows: string[] = [];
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
            .map((c) => `<th>${inlineMd(c, base)}</th>`)
            .join('')}</tr></thead><tbody>${body
            .map((r) => `<tr>${r.map((c) => `<td>${inlineMd(c, base)}</td>`).join('')}</tr>`)
            .join('')}</tbody></table></div>`
        );
      }
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
        i++;
      }
      out.push(`<ul>${items.map((t) => `<li>${inlineMd(t, base)}</li>`).join('')}</ul>`);
      continue;
    }

    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !isSpecial(lines[i])) {
      para.push(lines[i]);
      i++;
    }
    if (para.length) {
      let html = inlineMd(para[0].trim(), base);
      for (let k = 1; k < para.length; k++) {
        const prev = para[k - 1].trim();
        const hardBreak = prev.length < 80 && /[.!?:;”"'’)\]]$/.test(prev);
        html += (hardBreak ? '<br>' : ' ') + inlineMd(para[k].trim(), base);
      }
      out.push(`<p>${html}</p>`);
    }
  }

  return out.join('\n');
}

export function markdownToPlainText(md: string): string {
  return md
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
