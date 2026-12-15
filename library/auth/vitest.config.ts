import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

// The web half's tests run in the web app's suite (packages/web/vitest.config.ts includes
// library/*/src/web/test and owns the app's test aliases); this package's own run covers the
// tests in test/ and skips the web half.
//
// Siblings without a declared dependency edge resolve to their TypeScript sources through
// these aliases (the same rule as library/db's and library/project's aliases: declared deps
// resolve through their built dist). agent/ids is one: the moved admin service names its
// username rule, and the auth package cannot depend on the agent package (the agent package
// depends on this one through library-http). Aliasing http keeps HttpError on one module
// graph, as library/machine's config does.
export default defineConfig({
  resolve: {
    alias: [
      {
        find: "@prismshadow/penguin-library-agent/ids",
        replacement: fileURLToPath(new URL("../agent/src/ids.ts", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-agent/types",
        replacement: fileURLToPath(new URL("../agent/src/types.ts", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-http",
        replacement: fileURLToPath(new URL("../http/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-project",
        replacement: fileURLToPath(new URL("../project/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-scope",
        replacement: fileURLToPath(new URL("../scope/src/index.ts", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-setting",
        replacement: fileURLToPath(new URL("../setting/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-workspace",
        replacement: fileURLToPath(new URL("../workspace/src", import.meta.url)),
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
