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
  // The drawn ones mostly wait, so many go side by side: see AT_ONCE in test/looks.ts.
  // The limits end a test that hangs. A slow machine must not reach them.
  test: { maxConcurrency: 12, testTimeout: 60_000, hookTimeout: 60_000 },
});
