import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

interface InertState {
  count: number;
  ariaHidden: string | null;
  hadInertAttribute: boolean;
  inertProperty: boolean;
}

const inertRegistry = new Map<HTMLElement, InertState>();

function acquireInert(elements: Set<HTMLElement>): void {
  for (const el of elements) {
    const current = inertRegistry.get(el);
    if (current) {
      current.count += 1;
      continue;
    }
    const state: InertState = {
      count: 1,
      ariaHidden: el.getAttribute('aria-hidden'),
      hadInertAttribute: el.hasAttribute('inert'),
      inertProperty: 'inert' in el ? el.inert : false,
    };
    inertRegistry.set(el, state);
    if ('inert' in el) el.inert = true;
    el.setAttribute('inert', '');
    el.setAttribute('aria-hidden', 'true');
  }
}

function releaseInert(elements: Set<HTMLElement>): void {
  for (const el of elements) {
    const current = inertRegistry.get(el);
    if (!current) continue;
    current.count -= 1;
    if (current.count > 0) continue;
    inertRegistry.delete(el);
    if (el.getAttribute('aria-hidden') === 'true') {
      if (current.ariaHidden === null) el.removeAttribute('aria-hidden');
      else el.setAttribute('aria-hidden', current.ariaHidden);
    }
    if (!current.hadInertAttribute) el.removeAttribute('inert');
    if ('inert' in el) el.inert = current.inertProperty;
  }
}

function collectInertSiblings(dialog: HTMLElement): Set<HTMLElement> {
  const inertTargets = new Set<HTMLElement>();
  let child: HTMLElement | null = dialog;
  while (child?.parentElement && child.parentElement !== document.body) {
    const parent: HTMLElement = child.parentElement;
    for (const sibling of Array.from(parent.children)) {
      if (sibling !== child && sibling instanceof HTMLElement) {
        inertTargets.add(sibling);
      }
    }
    child = parent;
  }
  return inertTargets;
}

export function getFocusableWithin(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) =>
      !el.hasAttribute('hidden') &&
      el.getAttribute('aria-hidden') !== 'true' &&
      el.closest('[hidden]') === null
  );
}

export interface UseModalDialogOptions {
  onClose: () => void;
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Return false to let an inner editor consume Escape instead of closing. */
  canCloseOnEscape?: (event: KeyboardEvent) => boolean;
}

/**
 * Modal behavior for an `aria-modal="true"` dialog: initial focus, Tab/Shift+Tab
 * containment, Escape to close, inert/aria-hidden background siblings, and
 * focus restoration to the invoking control on unmount.
 */
export function useModalDialog({
  onClose,
  initialFocusRef,
  canCloseOnEscape,
}: UseModalDialogOptions): RefObject<HTMLDivElement | null> {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const escapeRef = useRef(canCloseOnEscape);

  useEffect(() => {
    onCloseRef.current = onClose;
    escapeRef.current = canCloseOnEscape;
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const previous = document.activeElement;
    const opener = previous instanceof HTMLElement ? previous : null;
    const inertTargets = collectInertSiblings(dialog);
    acquireInert(inertTargets);

    const focusFirst = () => {
      const preferred = initialFocusRef?.current;
      const target = preferred ?? getFocusableWithin(dialog)[0] ?? dialog;
      target.focus({ preventScroll: true });
    };
    focusFirst();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;

      if (event.key === 'Escape') {
        if (escapeRef.current && !escapeRef.current(event)) return;
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (event.key !== 'Tab') return;
      const focusables = getFocusableWithin(dialog);
      if (focusables.length === 0) {
        event.preventDefault();
        dialog.focus({ preventScroll: true });
        return;
      }

      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement;
      const inside = active instanceof HTMLElement && dialog.contains(active);

      if (event.shiftKey) {
        if (!inside || active === first) {
          event.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else if (!inside || active === last) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    };

    let pullingFocusBack = false;
    const onFocusIn = (event: FocusEvent) => {
      if (pullingFocusBack) return;
      const target = event.target;
      if (!(target instanceof Node) || dialog.contains(target)) return;
      pullingFocusBack = true;
      try {
        focusFirst();
      } finally {
        pullingFocusBack = false;
      }
    };

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusin', onFocusIn);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusin', onFocusIn);
      releaseInert(inertTargets);
      if (opener && opener.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [initialFocusRef]);

  return dialogRef;
}
