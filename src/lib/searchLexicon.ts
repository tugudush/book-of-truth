export const SPELLING_EQUIVALENT_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['savior', 'saviour'],
  ['honor', 'honour'],
  ['favor', 'favour'],
  ['neighbor', 'neighbour'],
  ['labor', 'labour'],
  ['color', 'colour'],
  ['armor', 'armour'],
  ['behavior', 'behaviour'],
  ['judgment', 'judgement'],
  ['realize', 'realise'],
  ['recognize', 'recognise'],
  ['practicing', 'practising'],
  ['center', 'centre'],
  ['plow', 'plough'],
  ['sepulcher', 'sepulchre'],
  ['fulfill', 'fulfil'],
];

const SPELLING_LOOKUP: ReadonlyMap<string, readonly string[]> = (() => {
  const map = new Map<string, string[]>();
  for (const [a, b] of SPELLING_EQUIVALENT_PAIRS) {
    map.set(a, [...(map.get(a) ?? []), b]);
    map.set(b, [...(map.get(b) ?? []), a]);
  }
  return map;
})();

export function expandSpellingWord(word: string): string[] {
  const lower = word.toLowerCase();
  const equivalents = SPELLING_LOOKUP.get(lower);
  return equivalents ? [lower, ...equivalents] : [lower];
}

export function foldDiacritics(text: string): string {
  const lower = text.toLowerCase();
  if (/^[\u0020-\u007e]*$/.test(lower)) return lower;
  return lower
    .replace(/æ/g, 'ae')
    .replace(/œ/g, 'oe')
    .replace(/[’‘ʼ]/g, "'")
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

const NON_DECOMPOSING_BASES: Record<string, string> = { ø: 'o', ł: 'l', đ: 'd', å: 'a' };

function baseLetter(ch: string): string {
  const lower = ch.toLowerCase();
  if (lower in NON_DECOMPOSING_BASES) return NON_DECOMPOSING_BASES[lower];
  const stripped = lower.normalize('NFD').replace(/[̀-ͯ]/g, '');
  return /^[a-z]$/.test(stripped) ? stripped : lower;
}

const EXTRA_ACCENTED = 'àáâãäåāăąçćčďèéêëēĕęěìíîïĩįñņňòóôõöōŏőøùúûüūŭůűųýÿłđðŕŗřśŝşšţťžźżø';

const CHAR_CLASS_MAP = (() => {
  const members = new Map<string, Set<string>>();
  for (const ch of EXTRA_ACCENTED) {
    const base = baseLetter(ch);
    const set = members.get(base) ?? new Set<string>([base]);
    set.add(ch);
    if (ch === 'ø') set.add('ø');
    members.set(base, set);
  }
  // Direct map lookup avoids repeated scanning per letter.
  const direct = new Map<string, string>();
  for (const set of members.values()) {
    const escaped = Array.from(set)
      .map((c) => (c === '\\' || c === ']' ? `\\${c}` : c))
      .join('');
    const cls = `[${escaped}]`;
    for (const c of set) direct.set(c, cls);
  }
  return direct;
})();

function escapeRegExpChar(ch: string): string {
  return /[.*+?^${}()|[\]\\-]/.test(ch) ? `\\${ch}` : ch;
}

export function charToAccentPattern(ch: string): string {
  const lower = ch.toLowerCase();
  if (ch === "'" || ch === '’' || ch === '‘' || ch === 'ʼ') {
    return "['’‘ʼ]";
  }
  if (ch === '-') {
    return '[-\\u2010\\u2011\\u2012\\u2013]';
  }
  if (lower === 'æ') return '(?:ae|æ)';
  if (lower === 'œ') return '(?:oe|œ)';
  return CHAR_CLASS_MAP.get(lower) ?? escapeRegExpChar(ch);
}
