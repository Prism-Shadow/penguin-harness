/**
 * The compositions are compiled by the server's own compiler, from its sources and those of the
 * libraries it takes: the plugin depends on none of them.
 */
import { defineConfig } from "vitest/config";
import { libraryAlias, workspaceAlias } from "../../vitest.shared.js";

export default defineConfig({
  resolve: {
    alias: [
      libraryAlias("http", "declaration-files"),
      libraryAlias("http", "iface-check"),
      libraryAlias("ui-rules"),
      workspaceAlias("@prismshadow/penguin-core/kernel", "packages/core/src/kernel/index.ts"),
    ],
  },
  // Each of the drawn ones is a browser of its own.
  test: { maxConcurrency: 3 },
});
