/**
 * The kit's motion tokens (DESIGN.md §Motion), read from the live theme for Web Animations:
 * what the transcript animates on nodes whose className React owns, so a re-render mid-motion
 * cannot strip a class.
 */

/** A duration token in ms (`--duration-spring-effects-slow: 328ms`); 0 when unset. */
export function tokenMs(name: string): number {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const value = parseFloat(raw);
  if (!Number.isFinite(value)) return 0;
  return raw.endsWith("ms") ? value : raw.endsWith("s") ? value * 1000 : value;
}

/** An easing token (`--ease-spring-spatial-default: linear(…)`); `ease-out` when unset. */
export function tokenEase(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "ease-out";
}

/** Whether the reader asked for less motion. */
export function reducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/**
 * A message added at the end of a painted conversation rises 8px and fades in on the spatial
 * default spring, as the kit's MessageScrollerItem does. Nothing under reduced motion.
 */
export function riseIn(el: HTMLElement): void {
  if (typeof el.animate !== "function" || reducedMotion()) return;
  const duration = tokenMs("--duration-spring-spatial-default");
  if (duration === 0) return;
  el.animate(
    [
      { transform: "translateY(8px)", opacity: 0 },
      { transform: "none", opacity: 1 },
    ],
    { duration, easing: tokenEase("--ease-spring-spatial-default") },
  );
}
