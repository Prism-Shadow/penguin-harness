import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

// The web half's tests run in the web app's suite (packages/web/vitest.config.ts includes
// library/*/src/web/test and owns the app's test aliases); this package's own run covers the
// tests in test/ and skips the web half.
//
// Siblings without a declared dependency edge resolve to their TypeScript sources through
// these aliases (the same rule as library/db's aliases: declared deps resolve through their
// built dist); commander and smol-toml come from the CLI package's own copies.
export default defineConfig({
  resolve: {
    alias: [
      {
        find: "@prismshadow/penguin-library-agent",
        replacement: fileURLToPath(new URL("../agent/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-cli",
        replacement: fileURLToPath(new URL("../cli/src", import.meta.url)),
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
        find: "@prismshadow/penguin-library-setting",
        replacement: fileURLToPath(new URL("../setting/src", import.meta.url)),
      },
      {
        find: "commander",
        replacement: fileURLToPath(
          new URL("../../packages/cli/node_modules/commander/esm.mjs", import.meta.url),
        ),
      },
      {
        find: "smol-toml",
        replacement: fileURLToPath(
          new URL("../../packages/cli/node_modules/smol-toml/dist/index.js", import.meta.url),
        ),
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
