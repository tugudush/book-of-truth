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
}

export function buildBlockSegments(
  blocks: readonly SpeechBlockLike[],
  maxChars: number = MAX_UTTERANCE_CHARS
): SpeechSegment[] {
  const segments: SpeechSegment[] = [];
  blocks.forEach((block, blockIndex) => {
    const chunks = splitIntoUtterances(block.text, maxChars);
    chunks.forEach((text, index) => {
      segments.push({
        kind: 'block',
        blockIndex,
        text,
        isStart: index === 0,
      });
    });
  });
  return segments;
}
