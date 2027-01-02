/**
 * Resets shared minimal web test seams after each test with zero static app imports, so
 * `isolate: false` keeps `setup` near 0ms while guaranteeing no seam override leaks across files.
 */
import { afterEach } from "vitest";

const RESETS_KEY = Symbol.for("penguin.web.testResets");

afterEach(() => {
  const resets = (globalThis as Record<symbol, Set<() => void> | undefined>)[RESETS_KEY];
  if (resets !== undefined) {
    for (const reset of resets) reset();
    resets.clear();
  }
  if (typeof document !== "undefined" && document.body) {
    document.body.innerHTML = "";
  }
});
