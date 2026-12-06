import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

const here = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));

// The web half's tests run in the web app's suite (packages/web/vitest.config.ts includes
// library/*/src/web/test and owns the app's test aliases); this package's own run covers the
// unit tests in test/ and skips the web half.
//
// Siblings without a declared dependency edge resolve to their TypeScript sources through
// these aliases (the same rule as library/db's and library/machine's aliases: declared deps
// resolve through their built dist). The service tests reach the workbench package's
// agent-level folders (with the agent package's workbench dirs behind it) and the session
// package's sandbox vocabulary, neither of which this package may depend on without cycling.
export default defineConfig({
  resolve: {
    alias: {
      "@prismshadow/penguin-library-agent/workbench-dirs": here("../agent/src/workbench-dirs.ts"),
      "@prismshadow/penguin-library-workbench/data-dirs": here("../workbench/src/data-dirs.ts"),
      "@prismshadow/penguin-library-db": here("../db/src"),
      "@prismshadow/penguin-library-http": here("../http/src"),
      "@prismshadow/penguin-library-session": here("../session/src"),
      "@prismshadow/penguin-library-sandbox": here("./src"),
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
