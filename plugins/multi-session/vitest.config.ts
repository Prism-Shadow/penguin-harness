/**
 * The plugin's own suites: where a worker stands, the question and the hook scripts. The commands and routes run on the real platform in packages/server/test.
 *
 * The server half reaches the host through `@prismshadow/penguin-server/plugin`, resolved to the
 * server's sources the way tsconfig.json resolves it: the plugin does not depend on the server
 * package, which depends on it.
 */
import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@prismshadow/penguin-server/plugin": fileURLToPath(
        new URL("../../packages/server/src/plugin/index.ts", import.meta.url),
      ),
    },
  },
  test: {
    environment: "node",
    // The web half's suites are in test/web/ and run under packages/web.
    exclude: [...configDefaults.exclude, "test/web/**"],
    testTimeout: process.platform === "win32" ? 30_000 : 5_000,
    hookTimeout: process.platform === "win32" ? 30_000 : 10_000,
    retry: process.platform === "win32" ? 2 : process.platform === "darwin" ? 1 : 0,
  },
});
