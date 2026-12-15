import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

// The web half's tests run in the web app's suite (packages/web/vitest.config.ts includes
// library/*/src/web/test and owns the app's test aliases); this package's own run skips the
// web half. The CLI face's modules resolve to its TypeScript sources — this package carries
// no dependency edge for them, so there is no workspace link for vitest to walk (the same
// rule as library/db's aliases: only the siblings without a declared edge are aliased;
// declared ones resolve through their built dist). The agent/ids alias is the same rule one
// edge removed: the project domain's semantic-id module imports it, and project declares no
// agent edge of its own, so the walk from project's sources finds no link.
export default defineConfig({
  resolve: {
    alias: [
      {
        find: "@prismshadow/penguin-library-cli",
        replacement: fileURLToPath(new URL("../cli/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-agent/ids",
        replacement: fileURLToPath(new URL("../agent/src/ids.ts", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-scope",
        replacement: fileURLToPath(new URL("../scope/src/index.ts", import.meta.url)),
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
