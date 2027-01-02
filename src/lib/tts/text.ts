/**
 * Normalises text for speech synthesis: collapses whitespace and replaces the
 * typographic characters that engines read badly. A leading `Prayer:` label and
 * unfilled name-blank placeholders (such as `Saint(s) ______________,`) are
 * skipped when speaking so recitations start directly with the prayer text.
 */
export function normalizeSpeechText(text: string): string {
  return text
    .replace(/\u00a0/g, ' ')
    .replace(/\u2019/g, "'")
    .replace(/\u2018/g, "'")
    .replace(/\u201c/g, '"')
    .replace(/\u201d/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\s*\u2014\s*/g, ', ')
    .replace(/(?<=\d)\s*\u2013\s*(?=\d)/g, ' to ')
    .replace(/^\s*Prayer:\s+/i, '')
    .replace(/:\s*Saint\(s\)\s*_+,?\s*(\p{L})/gu, (_, ch: string) => `: ${ch.toUpperCase()}`)
    .replace(/\bSaint\(s\)\s*_+,?\s*(\p{L})/giu, (_, ch: string) => ch.toUpperCase())
    .replace(/\bSaint\(s\)\s*_+,?\s*/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const ENTITY_RE = /&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[0-9a-fA-F]+);/g;

function decodeEntity(match: string, name: string): string {
  switch (name) {
    case 'amp':
      return '&';
    case 'lt':
      return '<';
    case 'gt':
      return '>';
    case 'quot':
      return '"';
    case 'apos':
      return "'";
    case 'nbsp':
      return ' ';
    default:
      break;
  }
  const hex = name.startsWith('#x');
  const code = hex ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return match;
  try {
    return String.fromCodePoint(code);
  } catch {
    return match;
  }
}

export function decodeEntities(text: string): string {
  return text.replace(ENTITY_RE, decodeEntity);
}

/**
 * Turns a fragment of sanitised HTML into plain text suitable for speech.
 * The archive's resource pages render a small Markdown subset; message pages
 * are extracted from the live DOM instead (see `extract.ts`).
 */
export function htmlToSpeechText(html: string): string {
  return normalizeSpeechText(
    decodeEntities(
      html
        .replace(/<br\s*\/?>/gi, ' ')
        .replace(/<\/?(?:p|div|li|h[1-6]|tr|td|th|blockquote)[^>]*>/gi, ' ')
        .replace(/<[^>]+>/g, '')
    )
  );
}
