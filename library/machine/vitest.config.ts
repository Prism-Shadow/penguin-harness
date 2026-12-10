import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

// The web half's tests run in the web app's suite (packages/web/vitest.config.ts includes
// library/*/src/web/test and owns the app's test aliases); this package's own run covers the
// tests in test/ and skips the web half.
//
// Aliasing library-http and library-trace to their TypeScript sources keeps HttpError on one
// module graph across library/machine and library/trace (otherwise pnpm's injected file: copies
// evaluate two HttpError classes and trace's sendError fails `instanceof HttpError`).
export default defineConfig({
  resolve: {
    alias: {
      "@prismshadow/penguin-library-http": fileURLToPath(new URL("../http/src", import.meta.url)),
      "@prismshadow/penguin-library-trace": fileURLToPath(new URL("../trace/src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    testTimeout: process.platform === "win32" ? 60_000 : 5_000,
    retry: process.platform === "win32" ? 1 : 0,
    hookTimeout: process.platform === "win32" ? 30_000 : 10_000,
    exclude: [...configDefaults.exclude, "src/web/**"],
  },
});
