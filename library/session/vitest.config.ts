import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

// The web half's tests run in the web app's suite (packages/web/vitest.config.ts includes
// library/*/src/web/test and owns the app's test aliases); this package's own run covers the
// tests in test/ and skips the web half. The CLI face's modules resolve to its TypeScript
// sources — this package carries no dependency edge for them, so there is no workspace link
// for vitest to walk (the same rule as library/db's aliases: only the siblings without a
// declared edge are aliased; declared ones resolve through their built dist).
export default defineConfig({
  resolve: {
    alias: [
      {
        find: "@prismshadow/penguin-library-cli",
        replacement: fileURLToPath(new URL("../cli/src", import.meta.url)),
      },
    ],
  },
  test: {
    environment: "node",
    testTimeout: process.platform === "win32" ? 30_000 : 5_000,
    hookTimeout: process.platform === "win32" ? 30_000 : 10_000,
    exclude: [...configDefaults.exclude, "src/web/**"],
  },
});
