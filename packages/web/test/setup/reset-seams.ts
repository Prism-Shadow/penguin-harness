/**
 * Resets shared minimal web test seams with zero static app imports, so `isolate: false` keeps
 * `setup` near 0ms while guaranteeing no seam override or file-scoped state leaks across files.
 */
import { afterAll, afterEach, vi } from "vitest";

const TEST_RESETS_KEY = Symbol.for("web-test-resets");
const FILE_HOOKS_KEY = Symbol.for("web-test-file-hooks");

async function runHooksAsync(key: symbol, clear: boolean): Promise<void> {
  const hooks = (globalThis as Record<symbol, Set<() => void | Promise<void>> | undefined>)[key];
  if (hooks !== undefined) {
    for (const hook of hooks) await hook();
    if (clear) hooks.clear();
  }
}

function runHooksSync(key: symbol, clear: boolean): void {
  const hooks = (globalThis as Record<symbol, Set<() => void | Promise<void>> | undefined>)[key];
  if (hooks !== undefined) {
    for (const hook of hooks) void hook();
    if (clear) hooks.clear();
  }
}

afterEach(() => {
  runHooksSync(TEST_RESETS_KEY, true);
  vi.unstubAllGlobals();
  if (typeof document !== "undefined" && document.body) {
    document.body.innerHTML = "";
  }
});

afterAll(async () => {
  vi.useRealTimers();
  await runHooksAsync(FILE_HOOKS_KEY, false);
  vi.unstubAllGlobals();
  try {
    if (typeof localStorage !== "undefined" && typeof localStorage.clear === "function") {
      localStorage.clear();
    }
  } catch {
    // Storage unavailable or blocked in this environment.
  }
  try {
    if (typeof sessionStorage !== "undefined" && typeof sessionStorage.clear === "function") {
      sessionStorage.clear();
    }
  } catch {
    // Storage unavailable or blocked in this environment.
  }
});
