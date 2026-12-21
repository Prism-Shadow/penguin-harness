/**
 * Landing on a row: `/settings/<category>#<anchor>` scrolls the row or card named by `anchor`
 * (`data-settings-anchor`) to the middle of the page and lights it for a moment, then moves focus
 * to its control when it has one. A page whose rows arrive later (a read from the server) is
 * watched until the row is there, or given up on after a few seconds. Each landing (a new history
 * entry, `key`) lands once; scrolling away afterwards is the reader's.
 */
import { useEffect, useRef } from "react";

/** How long a landed-on row stays lit, and how long a page may take to draw it. */
const LIT_MS = 1600;
const WAIT_MS = 4000;

const FOCUSABLE =
  'input:not([disabled]):not([type="hidden"]), button:not([disabled]), [role=switch], [tabindex]:not([tabindex="-1"]), a[href]';

export function useSettingsAnchor(anchor: string, key: string) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const scroller = root.current;
    if (anchor === "" || scroller === null) return;
    let lit: HTMLElement | null = null;
    let unlit = 0;
    const land = (): boolean => {
      const target = scroller.querySelector<HTMLElement>(
        `[data-settings-anchor="${CSS.escape(anchor)}"]`,
      );
      if (target === null) return false;
      target.scrollIntoView({ block: "center" });
      target.setAttribute("data-highlight", "");
      lit = target;
      unlit = window.setTimeout(() => target.removeAttribute("data-highlight"), LIT_MS);
      // The row itself is a link or a button; else its control. Never steals focus from a field.
      const active = document.activeElement;
      if (active === null || active === document.body || scroller.contains(active)) {
        const control = target.matches(FOCUSABLE)
          ? target
          : target.querySelector<HTMLElement>(FOCUSABLE);
        control?.focus({ preventScroll: true });
      }
      return true;
    };
    if (land()) {
      return () => {
        clearTimeout(unlit);
        lit?.removeAttribute("data-highlight");
      };
    }
    const observer = new MutationObserver(() => {
      if (land()) observer.disconnect();
    });
    observer.observe(scroller, { childList: true, subtree: true });
    const giveUp = window.setTimeout(() => observer.disconnect(), WAIT_MS);
    return () => {
      observer.disconnect();
      clearTimeout(giveUp);
      clearTimeout(unlit);
      lit?.removeAttribute("data-highlight");
    };
  }, [anchor, key]);
  return root;
}
