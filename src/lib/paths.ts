const SITE_ORIGIN = 'https://www.botmission.org';
const SITE_SOURCE = `${SITE_ORIGIN}/index.php`;

export function withBase(subpath: string, base = '/'): string {
  const cleanBase = base.endsWith('/') ? base : `${base}/`;
  const cleanPath = subpath.replace(/^\/+/, '');
  return `${cleanBase}${cleanPath}`;
}

export function resolveExternalUrl(href: string): string {
  const trimmed = href.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('index.php?')) return `${SITE_ORIGIN}/${trimmed}`;
  if (trimmed.startsWith('pages/')) return `${SITE_SOURCE}?${trimmed}`;
  if (trimmed.startsWith('/')) return `${SITE_ORIGIN}${trimmed}`;
  return trimmed;
}

export function localiseBodyHtml(html: string, base = '/'): string {
  return html.replace(/href\s*=\s*"([^"]*)"/gi, (_full, href: string) => {
    const match = href.match(
      /^(?:index\.php\?|https?:\/\/(?:www\.)?botmission\.org\/index\.php\?)?pages\/([^/"?#]+)\/?$/i
    );
    if (match) {
      return `href="${withBase(`pages/${match[1]}`, base)}"`;
    }
    return `href="${resolveExternalUrl(href)}"`;
  });
}
