// The web half's tests run in the web app's suite (packages/web/vitest.config.ts includes
// library/*/src/web/test and owns the app's test aliases); this package's own run covers the
// tests in test/ and skips the web half.
//
// The two aliases below keep the package.json free of edges these tests must not add. The
// title-usage suite walks the server's ChannelHub and TitleGenerator — the title pipeline is
// still the server's, and a library package cannot depend on the server that imports it, so
// the alias points those imports at the server's TypeScript sources instead. The SessionsRepo
// alias resolves a test-only import to the session package's sources without a dependency
// entry, the way the db package's vitest.config.ts serves its db-upgrade suite.
import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      {
        find: "@prismshadow/penguin-server/src",
        replacement: fileURLToPath(new URL("../../packages/server/src", import.meta.url)),
      },
      {
        find: "@prismshadow/penguin-library-session",
        replacement: fileURLToPath(new URL("../session/src", import.meta.url)),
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
