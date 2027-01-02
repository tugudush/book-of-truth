import { normalizeSpeechText } from './text.ts';

/**
 * Minimal structural view of a DOM node. Real browser nodes satisfy it
 * structurally; unit tests can build small hand-made trees without jsdom.
 */
export interface NodeLike {
  nodeType: number;
  nodeName: string;
  childNodes?: ArrayLike<NodeLike>;
  data?: string;
}

export interface SpeechTextRange {
  node: NodeLike;
  start: number;
  end: number;
}

export interface SpeechBlock {
  /** Position in the returned block list. */
  index: number;
  /** Normalised, speakable text of the block. */
  text: string;
  /** Text-node slices the block was built from, in document order. */
  ranges: SpeechTextRange[];
  /**
   * Text spoken immediately before `text` in the block's first utterance (the
   * page title), so it never becomes a separate audio clip of its own.
   */
  lead?: string;
}

function punctuateTitle(title: string): string {
  const trimmed = normalizeSpeechText(title);
  if (!trimmed) return '';
  const core = trimmed.replace(/["'”’)\]]+$/, '');
  return /[.!?;:,]$/.test(core) ? trimmed : `${trimmed}.`;
}

/**
 * Attaches the page title to the first block as a lead-in. The title is read
 * with the opening text in the same utterance rather than as its own block or
 * audio segment.
 */
export function withLeadingTitle(
  blocks: readonly SpeechBlock[],
  title: string | null | undefined
): SpeechBlock[] {
  const lead = punctuateTitle(title ?? '');
  if (!lead) return blocks.map((block, index) => ({ ...block, index }));
  if (blocks.length === 0) {
    return [{ index: 0, text: '', ranges: [], lead }];
  }
  const [first, ...rest] = blocks;
  return [{ ...first, lead }, ...rest].map((block, index) => ({ ...block, index }));
}

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

const SKIPPED_ELEMENTS = new Set([
  'IMG',
  'FIGURE',
  'SVG',
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'TEMPLATE',
  'HEAD',
  'IFRAME',
  'AUDIO',
  'VIDEO',
  'PICTURE',
  'CANVAS',
  'FORM',
  'SELECT',
  'INPUT',
  'TEXTAREA',
  'BUTTON',
  'NAV',
]);

const BLOCK_ELEMENTS = new Set([
  'P',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'LI',
  'BLOCKQUOTE',
  'FIGCAPTION',
  'PRE',
  'DIV',
  'SECTION',
  'ARTICLE',
  'UL',
  'OL',
  'TABLE',
  'THEAD',
  'TBODY',
  'TFOOT',
  'DL',
  'DT',
  'DD',
  'MAIN',
  'HEADER',
  'FOOTER',
  'ASIDE',
]);

interface Accumulator {
  parts: string[];
  ranges: SpeechTextRange[];
  brCount: number;
}

function createAccumulator(): Accumulator {
  return { parts: [], ranges: [], brCount: 0 };
}

function appendText(acc: Accumulator, node: NodeLike): void {
  const data = node.data ?? '';
  if (data.length === 0) return;
  acc.parts.push(data);
  acc.ranges.push({ node, start: 0, end: data.length });
  if (data.trim().length > 0) acc.brCount = 0;
}

function appendBreak(acc: Accumulator): void {
  acc.parts.push(' ');
  acc.brCount += 1;
}

/**
 * Collects the text of a table cell (inline content only) into a throwaway
 * accumulator.
 */
function collectInline(node: NodeLike, acc: Accumulator): void {
  if (node.nodeType === TEXT_NODE) {
    appendText(acc, node);
    return;
  }
  if (node.nodeType !== ELEMENT_NODE) return;
  const name = node.nodeName.toUpperCase();
  if (SKIPPED_ELEMENTS.has(name)) return;
  if (name === 'BR') {
    appendBreak(acc);
    return;
  }
  for (const child of Array.from(node.childNodes ?? [])) {
    collectInline(child, acc);
  }
}

function cellText(acc: Accumulator): string {
  return normalizeSpeechText(acc.parts.join(''));
}

function collectRow(row: NodeLike, blocks: SpeechBlock[]): void {
  const cells: string[] = [];
  const ranges: SpeechTextRange[] = [];
  for (const child of Array.from(row.childNodes ?? [])) {
    if (child.nodeType !== ELEMENT_NODE) continue;
    const name = child.nodeName.toUpperCase();
    if (name !== 'TD' && name !== 'TH') continue;
    const cell = createAccumulator();
    collectInline(child, cell);
    const text = cellText(cell);
    if (!text) continue;
    cells.push(text);
    ranges.push(...cell.ranges);
  }
  if (cells.length === 0) return;
  blocks.push({ index: 0, text: cells.join(', '), ranges });
}

/**
 * Walks the tree and emits one block per paragraph, heading, list item, table
 * row, or run of inline content between double `<br>`s. Blocks with no
 * speakable text are dropped.
 */
export function extractBlocks(root: NodeLike | readonly NodeLike[]): SpeechBlock[] {
  const blocks: SpeechBlock[] = [];
  const roots = Array.isArray(root) ? root : [root];

  const acc = createAccumulator();

  const flushAcc = (): void => {
    const text = normalizeSpeechText(acc.parts.join(''));
    const ranges = acc.ranges;
    acc.parts = [];
    acc.ranges = [];
    acc.brCount = 0;
    if (!text || /^Sign of the Cross\.?$/i.test(text)) return;
    blocks.push({ index: 0, text, ranges });
  };

  const visit = (node: NodeLike): void => {
    if (node.nodeType === TEXT_NODE) {
      appendText(acc, node);
      return;
    }
    if (node.nodeType !== ELEMENT_NODE) return;
    const name = node.nodeName.toUpperCase();
    if (SKIPPED_ELEMENTS.has(name)) return;
    if (name === 'BR') {
      appendBreak(acc);
      if (acc.brCount >= 2) flushAcc();
      return;
    }
    if (name === 'TR') {
      flushAcc();
      collectRow(node, blocks);
      return;
    }
    if (BLOCK_ELEMENTS.has(name)) {
      flushAcc();
      for (const child of Array.from(node.childNodes ?? [])) visit(child);
      flushAcc();
      return;
    }
    for (const child of Array.from(node.childNodes ?? [])) visit(child);
  };

  for (const node of roots) {
    visit(node);
    flushAcc();
  }

  return blocks.map((block, index) => ({ ...block, index }));
}
