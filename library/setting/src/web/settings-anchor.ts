/**
 * Landing on a row: `/settings/<category>#<anchor>` scrolls the row or card named by `anchor`
 * (`data-settings-anchor`) to the middle of the page and lights it for a moment, then moves focus
 * to its control when it has one. A page whose rows arrive later (a read from the server) is
 * watched until the row is there, or given up on after a few seconds. Once landed, the row is held
 * where it landed while the page settles (a card above it that loads late, such as the proxy
 * probe's rows, would push it off screen): for a moment it is centred again whenever it moves,
 * until the reader scrolls, presses a key or touches the page. Each landing (a new history entry,
 * `key`) lands once; scrolling away afterwards is the reader's.
 */
import { useEffect, useRef } from "react";

/** How long a landed-on row stays lit, how long a page may take to draw it, and to settle. */
const LIT_MS = 1600;
const WAIT_MS = 4000;
const SETTLE_MS = 2000;

/**
 * Keeps `target` centred in its scroller while the page settles: each frame for `SETTLE_MS`, it is
 * centred again when it has moved, and the hold ends early on the reader's first scroll intent.
 */
function holdInView(target: HTMLElement): () => void {
  let frame = 0;
  let last = target.getBoundingClientRect().top;
  const until = performance.now() + SETTLE_MS;
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const type of INTENT) window.removeEventListener(type, stop, true);
  };
  const tick = () => {
    if (!target.isConnected || performance.now() > until) return stop();
    const top = target.getBoundingClientRect().top;
    if (Math.abs(top - last) > 1) {
      target.scrollIntoView({ block: "center" });
      last = target.getBoundingClientRect().top;
    }
    frame = requestAnimationFrame(tick);
  };
  for (const type of INTENT) window.addEventListener(type, stop, { capture: true, passive: true });
  frame = requestAnimationFrame(tick);
  return stop;
}

/** What says the reader has taken over the scroll. */
const INTENT = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

const FOCUSABLE =
  'input:not([disabled]):not([type="hidden"]), button:not([disabled]), [role=switch], [tabindex]:not([tabindex="-1"]), a[href]';

export function useSettingsAnchor(anchor: string, key: string) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const scroller = root.current;
    if (anchor === "" || scroller === null) return;
    let lit: HTMLElement | null = null;
    let unlit = 0;
    let release: (() => void) | null = null;
    const land = (): boolean => {
      const target = scroller.querySelector<HTMLElement>(
        `[data-settings-anchor="${CSS.escape(anchor)}"]`,
      );
      if (target === null) return false;
      target.scrollIntoView({ block: "center" });
      release = holdInView(target);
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
        release?.();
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
      release?.();
      observer.disconnect();
      clearTimeout(giveUp);
      clearTimeout(unlit);
      lit?.removeAttribute("data-highlight");
    };
  }, [anchor, key]);
  return root;
}
