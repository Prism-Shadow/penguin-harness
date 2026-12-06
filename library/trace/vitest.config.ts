import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

// The web half's tests run in the web app's suite (packages/web/vitest.config.ts includes
// library/*/src/web/test and owns the app's test aliases); this package's own run covers the
// tests in test/ and skips the web half.
//
// The usage suite reads the usage service and its repos from the observability package's
// TypeScript sources: observability imports this package's cost module, so a workspace
// dependency the other way would be a cycle pnpm cannot topologically order (it warns and
// falls back to serial builds). The alias resolves the sibling to its sources instead, so
// the package.json carries no dependency on it and the workspace graph stays one-way; vitest
// compiles the sources directly, as it does this package's own test files.
export default defineConfig({
  resolve: {
    alias: [
      {
        find: "@prismshadow/penguin-library-observability",
        replacement: fileURLToPath(new URL("../observability/src", import.meta.url)),
      },
    ],
  },
  test: {
    environment: "node",
    testTimeout: process.platform === "win32" ? 60_000 : 5_000,
    retry: process.platform === "win32" ? 1 : 0,
    hookTimeout: process.platform === "win32" ? 30_000 : 10_000,
    exclude: [...configDefaults.exclude, "src/web/**"],
  },
});
