/**
 * The kit's motion tokens (DESIGN.md §Motion) for Web Animations on nodes whose className React
 * owns, where a re-render mid-motion would strip a class.
 */
import { prefersReducedMotion, timingOf } from "@prismshadow/penguin-kit";

const spring = (name: string): KeyframeAnimationOptions | null =>
  typeof document === "undefined"
    ? null
    : timingOf(document.documentElement, name.replace(/^--(duration|ease)-spring-/, ""));

/** A spring duration token in ms (`--duration-spring-effects-slow`); 0 when unset. */
export const tokenMs = (name: string): number => Number(spring(name)?.duration) || 0;

/** A spring easing token (`--ease-spring-spatial-default: linear(…)`); `ease-out` when unset. */
export const tokenEase = (name: string): string => spring(name)?.easing || "ease-out";

/**
 * A message added at the end of a painted conversation rises 8px and fades in on the spatial
 * default spring, as the kit's MessageScrollerItem does. Nothing under reduced motion.
 */
export function riseIn(el: HTMLElement): Animation | undefined {
  if (typeof el.animate !== "function" || prefersReducedMotion(el)) return undefined;
  const timing = timingOf(el, "spatial-default");
  if (!timing.duration) return undefined;
  return el.animate(
    [
      { transform: "translateY(8px)", opacity: 0 },
      { transform: "none", opacity: 1 },
    ],
    timing,
  );
}
