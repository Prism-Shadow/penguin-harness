/**
 * The kit's motion tokens (DESIGN.md §Motion), read from the live theme for Web Animations:
 * what the transcript animates on nodes whose className React owns, so a re-render mid-motion
 * cannot strip a class.
 */

// The tokens are read once and kept: `getComputedStyle` in a commit forces a style recalc of the
// whole document, which on a send (a new message, a reordered list) held the main thread for
// most of a frame budget per read and stalled the glides that had just started. The kept values
// are dropped whenever they could have changed: the root's attributes (theme pack, colour mode),
// the stylesheets in the head, or the reduced-motion preference.
const kept = new Map<string, string>();
let watching = false;

function hasStyleSheetMutation(records: MutationRecord[]): boolean {
  for (const r of records) {
    for (const node of r.addedNodes) {
      if (node instanceof HTMLStyleElement || (node instanceof HTMLLinkElement && node.rel === "stylesheet")) {
        return true;
      }
    }
    for (const node of r.removedNodes) {
      if (node instanceof HTMLStyleElement || (node instanceof HTMLLinkElement && node.rel === "stylesheet")) {
        return true;
      }
    }
  }
  return false;
}

function watch(): void {
  if (watching || typeof MutationObserver === "undefined") return;
  watching = true;
  const drop = () => kept.clear();
  const rootObserver = new MutationObserver(drop);
  rootObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "class", "style"],
  });
  const headObserver = new MutationObserver((records) => {
    if (hasStyleSheetMutation(records)) drop();
  });
  headObserver.observe(document.head, { childList: true });
  window.matchMedia?.("(prefers-reduced-motion: reduce)").addEventListener?.("change", drop);
}

/** A token's value on the root, as written (`315ms`, `linear(…)`); "" when unset. */
export function readToken(name: string): string {
  if (typeof document === "undefined") return "";
  watch();
  let value = kept.get(name);
  if (value === undefined) {
    value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    if (watching) kept.set(name, value);
  }
  return value;
}

/** A duration token in ms (`--duration-spring-effects-slow: 328ms`); 0 when unset. */
export function tokenMs(name: string): number {
  const raw = readToken(name);
  const value = parseFloat(raw);
  if (!Number.isFinite(value)) return 0;
  return raw.endsWith("ms") ? value : raw.endsWith("s") ? value * 1000 : value;
}

/** An easing token (`--ease-spring-spatial-default: linear(…)`); `ease-out` when unset. */
export function tokenEase(name: string): string {
  return readToken(name) || "ease-out";
}

/** Whether the reader asked for less motion. */
export function reducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/**
 * A message added at the end of a painted conversation rises 8px and fades in on the spatial
 * default spring, as the kit's MessageScrollerItem does. Nothing under reduced motion.
 */
export function riseIn(el: HTMLElement): Animation | undefined {
  if (typeof el.animate !== "function" || reducedMotion()) return undefined;
  const duration = tokenMs("--duration-spring-spatial-default");
  if (duration === 0) return undefined;
  return el.animate(
    [
      { transform: "translateY(8px)", opacity: 0 },
      { transform: "none", opacity: 1 },
    ],
    { duration, easing: tokenEase("--ease-spring-spatial-default") },
  );
}
