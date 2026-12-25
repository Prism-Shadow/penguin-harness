import { useLayoutEffect, useRef } from "react";
import type { FocusEvent, RefObject } from "react";

/** What the cover hands focus to: its first control. */
const FOCUSABLE_SELECTOR =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Focus across a cover's coming and going. Focus in the covered content when a cover comes moves
 * to the cover's first control (or the cover itself, when it offers none): the content is no
 * longer drawn, and a hidden control drops focus to the page. While the cover holds focus, a
 * control removed as the words change hands focus to the cover's first one. Focus in the cover
 * when it goes returns to `restore()` — or, without one, to what had it in the content when the
 * cover came, while that is still there. Focus anywhere else is never taken.
 */
export function useCoverFocus(
  covered: boolean,
  contentRef: RefObject<HTMLElement | null>,
  coverRef: RefObject<HTMLElement | null>,
  restore?: () => HTMLElement | null | undefined,
) {
  const was = useRef(covered);
  /** What in the cover has focus — or had it when it was removed, which is the cover's to mend. */
  const held = useRef<Element | null>(null);
  /** What had focus in the content when the cover came. */
  const left = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const cover = coverRef.current;
    const content = contentRef.current;
    const active = document.activeElement;
    const lost = active === null || active === document.body || active === cover;
    const first = () =>
      cover?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ?? (covered ? cover : null);
    if (covered && !was.current) {
      if (content !== null && active !== null && content.contains(active)) {
        left.current = active instanceof HTMLElement ? active : null;
        first()?.focus();
      }
    } else if (covered) {
      if (held.current !== null && !held.current.isConnected && lost) first()?.focus();
    } else if (was.current && held.current !== null && lost) {
      const before = left.current;
      const back =
        restore?.() ??
        (before !== null && before.isConnected && content?.contains(before) === true
          ? before
          : null);
      back?.focus();
    }
    if (!covered) {
      held.current = null;
      left.current = null;
    }
    was.current = covered;
  });
  return {
    onFocus: (event: FocusEvent<HTMLElement>) => {
      held.current = event.target;
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      const leaving = event.target;
      // Settled after the commit that may be removing it: a control removed while it held focus
      // stays held for the commit to mend; focus the reader moved elsewhere is let go.
      queueMicrotask(() => {
        if (held.current !== leaving || !leaving.isConnected) return;
        if (coverRef.current?.contains(document.activeElement) !== true) held.current = null;
      });
    },
  };
}
