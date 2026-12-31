import type { SpeechBlock } from './extract.ts';

export interface Highlighter {
  show(block: SpeechBlock): void;
  clear(): void;
  dispose(): void;
}

const BLOCK_TAGS = new Set([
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
  'TR',
]);

interface HighlightRegistry {
  set(name: string, highlight: unknown): void;
  delete(name: string): void;
}

interface HighlightCtor {
  new (...ranges: Range[]): unknown;
}

function getHighlightCtor(): HighlightCtor | null {
  const g = globalThis as unknown as { Highlight?: HighlightCtor };
  const css = (globalThis as unknown as { CSS?: { highlights?: HighlightRegistry } }).CSS;
  if (typeof g.Highlight === 'function' && css?.highlights) return g.Highlight;
  return null;
}

function getRegistry(): HighlightRegistry | null {
  return (
    (globalThis as unknown as { CSS?: { highlights?: HighlightRegistry } }).CSS?.highlights ?? null
  );
}

function closestBlockElement(node: Node): Element | null {
  let el: Element | null = node.parentElement;
  while (el) {
    if (BLOCK_TAGS.has(el.tagName)) return el;
    el = el.parentElement;
  }
  return null;
}

/**
 * Highlights the block being spoken. Prefers the CSS Custom Highlight API
 * (no DOM mutation); falls back to wrapping the block's text nodes in
 * `<mark class="tts-active">` and removing the wrappers on clear.
 */
export function createDomHighlighter(doc: Document = document, name = 'read-aloud'): Highlighter {
  let marks: HTMLElement[] = [];
  let markedElement: Element | null = null;

  function clear(): void {
    const registry = getRegistry();
    if (registry) {
      try {
        registry.delete(name);
      } catch {
        // Highlight API unavailable or already cleared.
      }
    }
    for (const mark of marks) {
      const parent = mark.parentNode;
      if (!parent) continue;
      while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
      parent.removeChild(mark);
    }
    marks = [];
    if (markedElement) {
      markedElement.removeAttribute('data-speaking');
      markedElement = null;
    }
  }

  function show(block: SpeechBlock): void {
    clear();
    const first = block.ranges[0];
    const last = block.ranges[block.ranges.length - 1];
    if (!first || !last) return;
    const firstNode = first.node as unknown as Node;
    const lastNode = last.node as unknown as Node;

    const Highlight = getHighlightCtor();
    const registry = getRegistry();
    if (Highlight && registry) {
      try {
        const range = doc.createRange();
        range.setStart(firstNode, first.start);
        range.setEnd(lastNode, last.end);
        registry.set(name, new Highlight(range));
        return;
      } catch {
        // Fall through to the mark-based fallback.
      }
    }

    for (const piece of block.ranges) {
      const node = piece.node as unknown as Node;
      if (node.nodeType !== 3 || !node.parentNode) continue;
      const mark = doc.createElement('mark');
      mark.className = 'tts-active';
      node.parentNode.insertBefore(mark, node);
      mark.appendChild(node);
      marks.push(mark);
    }
    const el = closestBlockElement(firstNode);
    if (el) {
      el.setAttribute('data-speaking', 'true');
      markedElement = el;
    }
  }

  return {
    show,
    clear,
    dispose: clear,
  };
}

/** The nearest block-level element for a block, used for auto-scrolling. */
export function blockElement(block: SpeechBlock | null): Element | null {
  if (!block) return null;
  const first = block.ranges[0];
  if (!first) return null;
  return closestBlockElement(first.node as unknown as Node);
}
