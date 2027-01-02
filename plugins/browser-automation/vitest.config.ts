/**
 * The plugin's own suites: the server half's units (driver, page scripts, tabs, history, import,
 * the route groups on a bare Hono app) and the Skill files. The suites that boot the whole App
 * with this plugin loaded live in the host (packages/server/test/builtin-browser/).
 *
 * The server half reaches the host through `@prismshadow/penguin-server/plugin` (and the API's
 * types through `/api`), resolved to the server's sources the way tsconfig.json resolves them:
 * the plugin does not depend on the server package, which depends on it.
 */
import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

const server = (file: string) =>
  fileURLToPath(new URL(`../../packages/server/src/${file}`, import.meta.url));

const library = (file: string) => fileURLToPath(new URL(`../../library/${file}`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@prismshadow/penguin-server/plugin": server("plugin/index.ts"),
      "@prismshadow/penguin-server/api": server("api/types.ts"),
      // The server-half suites borrow the App's error handler through host.ts, which imports
      // the library subpath the way the host does; the plugin does not depend on that
      // package (it reaches it only through the host), so the subpath points at its source.
      "@prismshadow/penguin-library-http/errors": library("http/src/errors.ts"),
    },
  },
  // The server's margins, which these suites had there (packages/server/vitest.config.ts): the
  // driver, link and route suites run on timers and real sockets, and a loaded Windows or macOS
  // runner needs the room and the retry.
  test: {
    environment: "node",
    isolate: false,
    restoreMocks: true,
    // Web-half suites live in test/web/ and run under packages/web (which owns jsdom and the plugin-host test seam).
    exclude: [...configDefaults.exclude, "test/web/**"],
    testTimeout: process.platform === "win32" ? 30_000 : 5_000,
    hookTimeout: process.platform === "win32" ? 30_000 : 10_000,
    retry: process.platform === "win32" ? 2 : process.platform === "darwin" ? 1 : 0,
  },
});
