import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

// The web half's tests run in the web app's suite (packages/web/vitest.config.ts includes
// library/*/src/web/test and owns the app's test aliases); this package's own run covers the
// tests in test/ and skips the web half.
//
// Siblings without a declared dependency edge resolve to their TypeScript sources through
// these aliases (the same rule as library/db's, library/machine's and library/auth's
// aliases: declared deps resolve through their built dist). The moved route groups reach
// across domains without declaring edges that would cycle: the plugin package's loader,
// tables and system-app-modules and the workbench package's data-dirs (with the agent
// package's workbench-dirs behind it) all depend on this one, and auth, model, project,
// trace and the hmr package are reached the same way so the graph stays as it is. Aliasing
// http keeps HttpError on one module graph, as library/auth's config does.
export default defineConfig({
  resolve: {
    alias: [
      {
        find: "@prismshadow/penguin-hmr",
        replacement: fileURLToPath(new URL("../../packages/hmr/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-agent",
        replacement: fileURLToPath(new URL("../agent/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-auth",
        replacement: fileURLToPath(new URL("../auth/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-http",
        replacement: fileURLToPath(new URL("../http/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-messaging",
        replacement: fileURLToPath(new URL("../messaging/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-model",
        replacement: fileURLToPath(new URL("../model/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-plugin",
        replacement: fileURLToPath(new URL("../plugin/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-project",
        replacement: fileURLToPath(new URL("../project/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-trace",
        replacement: fileURLToPath(new URL("../trace/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-workbench",
        replacement: fileURLToPath(new URL("../workbench/src", import.meta.url)),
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
