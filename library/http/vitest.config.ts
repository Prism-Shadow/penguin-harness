import { defineConfig } from "vitest/config";

// Plain Node tests over this package's own sources: no sibling aliases are needed — the
// tests import this package's modules and hono, both resolvable without mapping.
export default defineConfig({
  test: {
    environment: "node",
    testTimeout: process.platform === "win32" ? 30_000 : 5_000,
    hookTimeout: process.platform === "win32" ? 30_000 : 10_000,
  },
});
