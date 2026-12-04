import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

const here = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));

// The web half's tests run in the web app's suite (packages/web/vitest.config.ts includes
// library/*/src/web/test and owns the app's test aliases); this package's own run covers the
// unit tests in test/ and skips the web half.
export default defineConfig({
  resolve: {
    alias: {
      "@prismshadow/penguin-library-db": here("../db/src"),
      "@prismshadow/penguin-library-session": here("../session/src"),
      "@prismshadow/penguin-library-sandbox": here("./src"),
    },
  },
  test: {
    environment: "node",
    testTimeout: process.platform === "win32" ? 30_000 : 5_000,
    hookTimeout: process.platform === "win32" ? 30_000 : 10_000,
    exclude: [...configDefaults.exclude, "src/web/**"],
  },
});
