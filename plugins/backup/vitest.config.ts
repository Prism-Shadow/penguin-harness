/**
 * The plugin's own suites: a backup written from a data root built on disk, checked and restored
 * through the restore the CLI runs (`@prismshadow/penguin-server/restore`), and the `penguin
 * backup` command. The suites that boot the whole App with this plugin loaded live in the host
 * (packages/server/test/backup/), and the web half's in test/web/ (run under packages/web).
 *
 * The host is reached through its sources, the way tsconfig.json resolves them: the plugin does
 * not depend on the server package, which depends on it.
 */
import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

const server = (file: string) =>
  fileURLToPath(new URL(`../../packages/server/src/${file}`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@prismshadow/penguin-server/plugin": server("plugin/index.ts"),
      "@prismshadow/penguin-server/api": server("api/types.ts"),
      "@prismshadow/penguin-server/restore": server("restore/index.ts"),
    },
  },
  test: {
    environment: "node",
    // Web-half suites live in test/web/ and run under packages/web (which owns jsdom and the plugin-host test seam).
    exclude: [...configDefaults.exclude, "test/web/**"],
    testTimeout: process.platform === "win32" ? 30_000 : 5_000,
    hookTimeout: process.platform === "win32" ? 30_000 : 10_000,
    retry: process.platform === "win32" ? 2 : process.platform === "darwin" ? 1 : 0,
  },
});
