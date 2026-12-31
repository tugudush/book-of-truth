const PRESERVED_UPPERCASE = new Set(['i', 'usa', 'xvi']);

/**
 * Converts ALL-CAPS message titles to Title Case for display while leaving
 * titles that already contain lowercase letters unchanged.
 */
export function formatMessageTitle(title: string): string {
  if (!/[A-Za-z]/.test(title) || title !== title.toUpperCase()) return title;
  return title.toLowerCase().replace(/[\p{L}\p{N}][\p{L}\p{N}’']*/gu, (token) => {
    if (/^\p{N}/u.test(token)) return token;
    if (PRESERVED_UPPERCASE.has(token)) return token.toUpperCase();
    return token[0].toUpperCase() + token.slice(1);
  });
}
