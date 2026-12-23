/**
 * The kit's motion tokens (DESIGN.md §Motion), read from the live theme for Web Animations:
 * what the transcript animates on nodes whose className React owns, so a re-render mid-motion
 * cannot strip a class. The reading is the kit's own (`timingOf`): the tokens are read once and
 * kept until the theme, the stylesheets or the reduced-motion preference change, so a commit never
 * forces a style recalc of the whole document to learn a duration.
 */
import { prefersReducedMotion, timingOf } from "@prismshadow/penguin-kit";

const SPRING_TOKEN = /^--(duration|ease)-spring-(.+)$/;

function spring(name: string): KeyframeAnimationOptions | null {
  const match = SPRING_TOKEN.exec(name);
  if (match === null || typeof document === "undefined") return null;
  return timingOf(document.documentElement, match[2]!);
}

/** A spring token's value (`315ms`, `linear(…)`); "" for any other name, or when unset. */
export function readToken(name: string): string {
  const timing = spring(name);
  if (timing === null) return "";
  if (name.startsWith("--duration")) return timing.duration ? `${String(timing.duration)}ms` : "";
  return typeof timing.easing === "string" ? timing.easing : "";
}

/** A spring duration token in ms (`--duration-spring-effects-slow`); 0 when unset. */
export function tokenMs(name: string): number {
  return Number(spring(name)?.duration) || 0;
}

/** A spring easing token (`--ease-spring-spatial-default: linear(…)`); `ease-out` when unset. */
export function tokenEase(name: string): string {
  return spring(name)?.easing || "ease-out";
}

/** Whether the reader asked for less motion. */
export function reducedMotion(): boolean {
  return typeof document !== "undefined" && prefersReducedMotion(document.documentElement);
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
