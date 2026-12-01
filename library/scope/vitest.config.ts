/**
 * Vitest config for the scope package's tests.
 *
 * The ProjectScopeProvider integration test (project-scope-provider.test.ts) exercises the real
 * provider from @prismshadow/penguin-library-project, but the scope package must stay strictly
 * L1a: its package.json carries no dependency on any other library. Like library/db does for its
 * two siblings, the aliases resolve the packages to their TypeScript sources, so vitest compiles
 * them directly and the workspace graph stays one-way (scope depends on core alone). The scope
 * package's own name is aliased too, because the project provider's source imports the scope
 * contracts by package name — without the alias that import would resolve through the workspace
 * link to dist/, coupling the test run to a prior build.
 */
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      {
        find: "@prismshadow/penguin-library-project",
        replacement: fileURLToPath(new URL("../project/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-scope",
        replacement: fileURLToPath(new URL("./src", import.meta.url)),
      },
    ],
  },
  test: {
    environment: "node",
  },
});
