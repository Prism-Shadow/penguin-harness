/** True when `fn` is a browser-native function rather than a jsdom or vitest stub. */
export function isNativeFn(fn: unknown): boolean {
  return typeof fn === "function" && String(fn).includes("[native code]");
}

/** True when running in a real browser with native ResizeObserver. */
export function hasNativeRO(): boolean {
  return typeof ResizeObserver !== "undefined" && isNativeFn(ResizeObserver);
}

/** True when running in a real browser with native requestAnimationFrame. */
export function hasNativeRAF(): boolean {
  return typeof requestAnimationFrame === "function" && isNativeFn(requestAnimationFrame);
}
