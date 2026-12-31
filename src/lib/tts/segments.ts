import { normalizeSpeechText } from './text.ts';
import { MAX_UTTERANCE_CHARS, type SpeechSegment } from './types.ts';

const SENTENCE_ENDINGS = new Set(['.', '?', '!', ';', ':']);

// Tokens that end with a period without ending a sentence, so chunks do not
// break after "St." or "Gen." and ruin the prosody.
const ABBREVIATION_TOKENS = new Set([
  'Apoc',
  'Bar',
  'Col',
  'Cor',
  'Dan',
  'Deut',
  'Dr',
  'Eccl',
  'Eph',
  'Ex',
  'Ezek',
  'Fr',
  'Gal',
  'Gen',
  'Hab',
  'Hag',
  'Heb',
  'Hos',
  'Is',
  'Jer',
  'Jn',
  'Joel',
  'Jonah',
  'Josh',
  'Judg',
  'Lam',
  'Lev',
  'Lk',
  'Mal',
  'Matt',
  'Mic',
  'Mk',
  'Mr',
  'Mrs',
  'Ms',
  'Mt',
  'Nah',
  'Num',
  'Obad',
  'Pet',
  'Phil',
  'Philem',
  'Prov',
  'Ps',
  'Rev',
  'Rom',
  'Sr',
  'Thess',
  'Tim',
  'Tit',
  'Zech',
  'Zeph',
  'cf',
  'e.g',
  'etc',
  'i.e',
  'ver',
  'v',
  'vv',
]);

function isAbbreviationBeforeDot(text: string, index: number): boolean {
  const before = text.slice(Math.max(0, index - 16), index);
  const match = /([A-Za-z0-9]+)$/.exec(before);
  const token = match?.[1];
  if (!token) return false;
  if (token.length === 1 && /[A-Z]/.test(token)) return true;
  if (ABBREVIATION_TOKENS.has(token)) return true;
  const after = text.slice(index + 1).match(/^\s*(\S)/);
  return token.length <= 6 && /^[A-Z]/.test(token) && after !== null && /^\d/.test(after[1] ?? '');
}

function splitSentences(text: string): string[] {
  const sentences: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (!char || !SENTENCE_ENDINGS.has(char)) continue;
    const next = text[i + 1];
    if (next !== undefined && !/\s/.test(next)) continue;
    if (char === '.' && isAbbreviationBeforeDot(text, i)) continue;
    const sentence = text.slice(start, i + 1).trim();
    if (sentence) sentences.push(sentence);
    start = i + 1;
  }
  const tail = text.slice(start).trim();
  if (tail) sentences.push(tail);
  return sentences;
}

function splitCommaGroups(sentence: string): string[] {
  const groups: string[] = [];
  let start = 0;
  for (let i = 0; i < sentence.length; i += 1) {
    if (sentence[i] !== ',') continue;
    const next = sentence[i + 1];
    if (next !== undefined && !/\s/.test(next)) continue;
    const group = sentence.slice(start, i + 1).trim();
    if (group) groups.push(group);
    start = i + 1;
  }
  const tail = sentence.slice(start).trim();
  if (tail) groups.push(tail);
  return groups;
}

function packPieces(pieces: readonly string[], maxChars: number): string[] {
  const packed: string[] = [];
  let current = '';
  for (const piece of pieces) {
    if (!piece) continue;
    if (!current) {
      current = piece;
    } else if (current.length + 1 + piece.length <= maxChars) {
      current = `${current} ${piece}`;
    } else {
      packed.push(current);
      current = piece;
    }
  }
  if (current) packed.push(current);
  return packed;
}

function splitByWords(text: string, maxChars: number): string[] {
  return packPieces(text.split(' '), maxChars);
}

function splitLongSentence(sentence: string, maxChars: number): string[] {
  const groups = splitCommaGroups(sentence);
  const chunks: string[] = [];
  for (const group of packPieces(groups, maxChars)) {
    if (group.length <= maxChars) {
      chunks.push(group);
    } else {
      chunks.push(...splitByWords(group, maxChars));
    }
  }
  return chunks;
}

/**
 * Splits text into utterances small enough to dodge Chrome's ~15 second
 * per-utterance cutoff. Joining the result with spaces reproduces the
 * normalised text.
 */
export function splitIntoUtterances(
  text: string,
  maxChars: number = MAX_UTTERANCE_CHARS
): string[] {
  const normalized = normalizeSpeechText(text);
  if (!normalized) return [];
  const limit = Math.max(1, Math.floor(maxChars));
  const pieces: string[] = [];
  for (const sentence of splitSentences(normalized)) {
    if (sentence.length <= limit) {
      pieces.push(sentence);
    } else {
      pieces.push(...splitLongSentence(sentence, limit));
    }
  }
  return packPieces(pieces, limit);
}

export interface SpeechBlockLike {
  text: string;
  lead?: string;
}

/**
 * Splits a block into utterances. A block's `lead` (the page title) is kept in
 * the same first utterance as the opening text of the block, cutting the body
 * at a word boundary when needed, so the title never plays as its own audio.
 */
function splitBlockText(block: SpeechBlockLike, maxChars: number): string[] {
  const lead = normalizeSpeechText(block.lead ?? '');
  const text = normalizeSpeechText(block.text);
  if (!lead) return splitIntoUtterances(text, maxChars);
  if (!text) return splitIntoUtterances(lead, maxChars);
  const limit = Math.max(1, Math.floor(maxChars));
  const budget = limit - lead.length - 1;
  // The title alone fills the limit: fall back to normal splitting.
  if (budget < 1) return splitIntoUtterances(`${lead} ${text}`, maxChars);
  if (text.length <= budget) return [`${lead} ${text}`];
  let cut = text.lastIndexOf(' ', budget);
  if (cut <= 0) {
    const next = text.indexOf(' ');
    cut = next === -1 ? text.length : next;
  }
  const head = text.slice(0, cut).trimEnd();
  const tail = text.slice(cut).trimStart();
  const chunks = [`${lead} ${head}`];
  if (tail) chunks.push(...splitIntoUtterances(tail, maxChars));
  return chunks;
}

export interface BlockSegmentOptions {
  /**
   * Merge consecutive blocks into one utterance while the joined text stays
   * within `maxChars`. Used for network engines, where every utterance is a
   * round trip; without it each block starts its own utterances.
   */
  packBlocks?: boolean;
  /** Block index that must begin a new segment (for example "read from paragraph N"). */
  startBlockIndex?: number;
}

interface OpenSegment {
  text: string;
  blockIndex: number;
  blockEndIndex: number;
}

export function buildBlockSegments(
  blocks: readonly SpeechBlockLike[],
  maxChars: number = MAX_UTTERANCE_CHARS,
  options: BlockSegmentOptions = {}
): SpeechSegment[] {
  const { packBlocks = false, startBlockIndex } = options;
  const limit = Math.max(1, Math.floor(maxChars));
  const segments: SpeechSegment[] = [];
  let open: OpenSegment | null = null;

  const flush = (): void => {
    if (!open) return;
    segments.push({
      kind: 'block',
      blockIndex: open.blockIndex,
      blockEndIndex: open.blockEndIndex,
      text: open.text,
      isStart: true,
    });
    open = null;
  };

  blocks.forEach((block, blockIndex) => {
    const lead = normalizeSpeechText(block.lead ?? '');
    const text = normalizeSpeechText(block.text);
    const whole = lead && text ? `${lead} ${text}` : lead || text;
    if (!whole) return;
    if (blockIndex === startBlockIndex) flush();
    if (whole.length <= limit) {
      if (packBlocks && open && open.text.length + 1 + whole.length <= limit) {
        open.text = `${open.text} ${whole}`;
        open.blockEndIndex = blockIndex;
      } else {
        flush();
        open = { text: whole, blockIndex, blockEndIndex: blockIndex };
      }
      return;
    }
    // A block longer than the limit is split on its own and never merged.
    flush();
    splitBlockText(block, limit).forEach((chunk, index) => {
      segments.push({
        kind: 'block',
        blockIndex,
        blockEndIndex: blockIndex,
        text: chunk,
        isStart: index === 0,
      });
    });
  });
  flush();
  return segments;
}
