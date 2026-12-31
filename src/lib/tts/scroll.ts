import type { SpeechBlock } from './extract.ts';
import { blockElement } from './highlight.ts';

/**
 * Scrolls the spoken block into view only when it is off-screen. Uses the
 * block's text range when the browser can measure it, falling back to the
 * nearest block element.
 */
export function scrollBlockIntoView(block: SpeechBlock | null): void {
  if (!block || block.ranges.length === 0) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const behavior: ScrollBehavior = reduce ? 'auto' : 'smooth';
  const first = block.ranges[0];
  const last = block.ranges[block.ranges.length - 1];
  let rect: DOMRect | null = null;
  try {
    const range = document.createRange();
    range.setStart(first.node as unknown as Node, first.start);
    range.setEnd(last.node as unknown as Node, last.end);
    const candidate = range.getBoundingClientRect();
    if (candidate.height > 0 || candidate.width > 0) rect = candidate;
  } catch {
    // Fall back to the block element below.
  }
  if (rect) {
    if (rect.top >= 0 && rect.bottom <= window.innerHeight) return;
    window.scrollBy({ top: rect.top - window.innerHeight / 2, behavior });
    return;
  }
  const element = blockElement(block);
  if (!element) return;
  const elementRect = element.getBoundingClientRect();
  if (elementRect.top >= 0 && elementRect.bottom <= window.innerHeight) return;
  element.scrollIntoView({ block: 'center', behavior });
}
