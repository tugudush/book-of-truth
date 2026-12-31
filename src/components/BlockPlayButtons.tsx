import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { SpeechBlock } from '../lib/tts/extract.ts';
import { blockElement } from '../lib/tts/highlight.ts';

const BLOCK_BUTTON_TAGS = new Set([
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
]);

interface BlockTarget {
  blockIndex: number;
  container: HTMLElement;
  inline: boolean;
}

function computeTargets(blocks: SpeechBlock[]): {
  targets: BlockTarget[];
  cleanups: Array<() => void>;
} {
  // A single element (for example the one <p> that holds a whole message
  // separated by <br><br>) can back several blocks; only use it as the
  // button's home when it belongs to exactly one block.
  const elementCounts = new Map<Element, number>();
  for (const block of blocks) {
    const element = blockElement(block);
    if (element) elementCounts.set(element, (elementCounts.get(element) ?? 0) + 1);
  }

  const targets: BlockTarget[] = [];
  const cleanups: Array<() => void> = [];
  for (const block of blocks) {
    const element = blockElement(block);
    const soleBlock = element !== null && elementCounts.get(element) === 1;
    if (element && soleBlock && BLOCK_BUTTON_TAGS.has(element.tagName)) {
      targets.push({ blockIndex: block.index, container: element as HTMLElement, inline: false });
      continue;
    }
    if (element && soleBlock && element.tagName === 'TR') {
      const cell = element.lastElementChild;
      if (cell) {
        targets.push({ blockIndex: block.index, container: cell as HTMLElement, inline: false });
        continue;
      }
    }
    const last = block.ranges[block.ranges.length - 1];
    const node = last?.node as unknown as Node | undefined;
    if (node?.parentNode) {
      const anchor = document.createElement('span');
      anchor.className = 'speech-block-btn-anchor';
      node.parentNode.insertBefore(anchor, node.nextSibling);
      cleanups.push(() => anchor.remove());
      targets.push({ blockIndex: block.index, container: anchor, inline: true });
    }
  }
  return { targets, cleanups };
}

interface BlockPlayButtonsProps {
  blocks: SpeechBlock[];
  onPlay: (index: number) => void;
}

export function BlockPlayButtons({ blocks, onPlay }: BlockPlayButtonsProps) {
  const [targets, setTargets] = useState<BlockTarget[]>([]);

  useEffect(() => {
    if (blocks.length === 0) {
      setTargets([]);
      return;
    }
    const { targets: next, cleanups } = computeTargets(blocks);
    setTargets(next);
    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [blocks]);

  return (
    <>
      {targets.map((target) =>
        createPortal(
          <button
            type="button"
            className={
              target.inline ? 'speech-block-btn speech-block-btn-inline' : 'speech-block-btn'
            }
            data-block-index={String(target.blockIndex)}
            aria-label={`Read from paragraph ${target.blockIndex + 1}`}
            onClick={(event) => {
              event.preventDefault();
              onPlay(target.blockIndex);
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M8 5v14l11-7z" />
            </svg>
          </button>,
          target.container,
          `block-btn-${target.blockIndex}`
        )
      )}
    </>
  );
}
