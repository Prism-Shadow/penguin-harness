/**
 * Landing on a row: `/settings/<category>#<anchor>` scrolls the row or card named by `anchor`
 * (`data-settings-anchor`) to the middle of the page, or shows it from its top when it is taller
 * than the page, and lights it for a moment, then moves focus to its control when it has one. A
 * page whose rows arrive later (a read from the server) is watched until the row is there, or
 * given up on after a few seconds; a card that is there first and draws its controls later
 * (Storage, while it measures) is watched the same way for its first control, until the reader
 * takes over. Once landed, the row is held in place while the page settles (a card above it that
 * loads late, such as the proxy probe's rows, would push it off screen, and the card itself may
 * grow): for a moment it is placed again whenever it moves or changes height, until the reader
 * scrolls, presses a key or touches the page. Each landing (a new history entry, `key`) lands
 * once; scrolling away afterwards is the reader's.
 */
import { useEffect, useRef } from "react";

/** How long a landed-on row stays lit, how long a page may take to draw it, and to settle. */
const LIT_MS = 1600;
const WAIT_MS = 4000;
const SETTLE_MS = 2000;
/** The longest a row is held in place on a page that is still loading. */
const HOLD_MS = 15000;
/** By when a fold opened for a row is at its height; after that it moves by hand as always. */
const OPENED_MS = 300;

/** The page's height less what lies over its edges (its `scroll-padding`: a pinned head, a fade). */
function roomIn(scroller: HTMLElement): number {
  const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(scroller);
  const covered = [scrollPaddingTop, scrollPaddingBottom].map(
    (edge) => Number.parseFloat(edge) || 0,
  );
  return covered.reduce((room, edge) => room - edge, scroller.clientHeight);
}

/**
 * Centres `target` in the page. One taller than its room is shown from its top, or from its card's
 * title when it is the first row of the card.
 */
function place(target: HTMLElement, scroller: HTMLElement): void {
  if (target.offsetHeight <= roomIn(scroller)) {
    target.scrollIntoView({ block: "center" });
    return;
  }
  const group = target.closest<HTMLElement>('[data-slot="inset-group"]');
  const first = group?.querySelector("[data-settings-anchor]") ?? null;
  const later = first !== null && first !== target && !first.contains(target);
  (later ? target : (group ?? target)).scrollIntoView({ block: "start" });
}

/**
 * Keeps `target` placed while the page settles: until `SETTLE_MS` after its last change, and not
 * while it still waits for an answer (a skeleton stands on it), it is placed again when it has moved
 * or changed height, or the page has: a row in a fold that opens stays where it was while the page
 * grows to reach it. The hold ends early on the reader's first scroll intent.
 */
function holdInView(target: HTMLElement, scroller: HTMLElement): () => void {
  let frame = 0;
  let last = target.getBoundingClientRect();
  let tall = scroller.scrollHeight;
  const start = performance.now();
  let until = start + SETTLE_MS;
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const type of READER_INTENT) window.removeEventListener(type, stop, true);
  };
  const tick = () => {
    if (!target.isConnected) return stop();
    const now = target.getBoundingClientRect();
    const grown = scroller.scrollHeight !== tall;
    if (grown || Math.abs(now.top - last.top) > 1 || Math.abs(now.height - last.height) > 1) {
      tall = scroller.scrollHeight;
      place(target, scroller);
      last = target.getBoundingClientRect();
      until = Math.min(performance.now(), start + HOLD_MS) + SETTLE_MS;
    }
    // Checked last: one frame longer than the whole wait is still put right.
    const time = performance.now();
    if (time > until) {
      const loading = scroller.querySelector('[data-slot="skeleton"]') !== null;
      if (!loading || time > start + HOLD_MS) return stop();
      until = time + SETTLE_MS;
    }
    frame = requestAnimationFrame(tick);
  };
  for (const type of READER_INTENT)
    window.addEventListener(type, stop, { capture: true, passive: true });
  frame = requestAnimationFrame(tick);
  return stop;
}

/** What says the reader has taken over the scroll. */
export const READER_INTENT = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

/** What is chosen in a group: the keyboard's place in it, also before the group has said so. */
const CHOSEN = "[role=radio][aria-checked=true]";
/** A row's controls; the marks that explain it (a "?", a hint's icon) are not among them. */
const FOCUSABLE =
  `${CHOSEN}, ` +
  'input:not([disabled]):not([type="hidden"]), button:not([disabled]):not([data-slot="info-popover-trigger"]), [role=switch], [tabindex]:not([tabindex="-1"]):not([data-slot="info-popover-trigger"], [data-slot="tooltip-trigger"]), a[href]';

/**
 * Moves focus to the row, when it is itself a link or a button, or to its first control the
 * keyboard can reach: not one in an inert part (a card's closed Save row is there before its
 * fields), nor one out of the tab order (a number's step buttons). False when none has taken it
 * yet. Focus that is somewhere else by now (the search field beside the page, a dialog) is left
 * alone. Focus still on the page this one replaces, inert already or about to be, is not anywhere
 * else: the browser drops it with that page.
 */
export function focusControl(target: HTMLElement, scroller: HTMLElement): boolean {
  const active = document.activeElement;
  const main = scroller.closest("main");
  const own = scroller.closest("[data-settings-page]") ?? scroller;
  const leaving =
    active?.closest("[inert]") != null ||
    (main?.contains(active) === true && !own.contains(active) && active !== main);
  if (active !== null && active !== document.body && !leaving && !scroller.contains(active)) {
    return true;
  }
  const controls = target.querySelectorAll<HTMLElement>(FOCUSABLE);
  for (const control of target.matches(FOCUSABLE) ? [target, ...controls] : controls) {
    if (control.tabIndex < 0 && !control.matches(CHOSEN)) continue;
    if (control.closest("[inert]") !== null) continue;
    control.focus({ preventScroll: true });
    // One that is not on screen (hidden) takes none.
    if (document.activeElement === control) return true;
  }
  return false;
}

/**
 * Waits for `target`'s first control, drawn, shown or enabled, to focus it: for `WAIT_MS`, or until the
 * reader takes over.
 */
function focusWhenDrawn(target: HTMLElement, scroller: HTMLElement): () => void {
  const observer = new MutationObserver(() => {
    if (focusControl(target, scroller)) stop();
  });
  const giveUp = window.setTimeout(() => stop(), WAIT_MS);
  const stop = () => {
    observer.disconnect();
    clearTimeout(giveUp);
    for (const type of READER_INTENT) window.removeEventListener(type, stop, true);
  };
  for (const type of READER_INTENT)
    window.addEventListener(type, stop, { capture: true, passive: true });
  observer.observe(target, {
    childList: true,
    subtree: true,
    attributes: true,
    // `class`: a picker is invisible while its choices are on their way. `style`: a slider's
    // handle is, until the slider is measured.
    attributeFilter: ["disabled", "inert", "hidden", "class", "style"],
  });
  // In a fold that is only now opening, it is the fold's content that stops being hidden.
  for (let up = target.closest("[hidden]"); up; up = up.parentElement?.closest("[hidden]") ?? null)
    observer.observe(up, { attributes: true, attributeFilter: ["hidden"] });
  return stop;
}

/**
 * Opens the folds a row is in, the outermost first: folded, it is in the page but not on screen.
 * They open at once, without the kit's movement, so that the page goes to the row a single time,
 * with everything at its final height.
 */
function openFold(target: HTMLElement): void {
  const fold = target.closest<HTMLElement>('[data-slot="fold"]');
  if (fold === null) return;
  if (fold.parentElement !== null) openFold(fold.parentElement);
  // The fold's own toggle is the first in it; one of a fold inside comes later.
  const toggle = fold.querySelector<HTMLElement>('[data-slot="fold-trigger"]');
  if (toggle?.getAttribute("aria-expanded") !== "false") return;
  const content = fold.querySelector<HTMLElement>('[data-slot="fold-content"]');
  content?.style.setProperty("transition-duration", "0s");
  window.setTimeout(() => content?.style.removeProperty("transition-duration"), OPENED_MS);
  toggle.click();
}

export function useSettingsAnchor(anchor: string, key: string) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const scroller = root.current;
    if (anchor === "" || scroller === null) return;
    let lit: HTMLElement | null = null;
    let unlit = 0;
    let release: (() => void) | null = null;
    let unwatch: (() => void) | null = null;
    const land = (): boolean => {
      const target = scroller.querySelector<HTMLElement>(
        `[data-settings-anchor="${CSS.escape(anchor)}"]`,
      );
      // In a part that is in the page and not shown yet, it would be placed and lit unseen.
      if (target === null || target.closest("[data-arriving]") !== null) return false;
      openFold(target);
      place(target, scroller);
      release = holdInView(target, scroller);
      target.setAttribute("data-highlight", "");
      lit = target;
      unlit = window.setTimeout(() => target.removeAttribute("data-highlight"), LIT_MS);
      if (!focusControl(target, scroller)) unwatch = focusWhenDrawn(target, scroller);
      return true;
    };
    if (land()) {
      return () => {
        release?.();
        unwatch?.();
        clearTimeout(unlit);
        lit?.removeAttribute("data-highlight");
      };
    }
    const observer = new MutationObserver(() => {
      if (land()) observer.disconnect();
    });
    observer.observe(scroller, {
      childList: true,
      subtree: true,
      attributeFilter: ["data-arriving"],
    });
    const giveUp = window.setTimeout(() => observer.disconnect(), WAIT_MS);
    return () => {
      release?.();
      unwatch?.();
      observer.disconnect();
      clearTimeout(giveUp);
      clearTimeout(unlit);
      lit?.removeAttribute("data-highlight");
    };
  }, [anchor, key]);
  return root;
}
