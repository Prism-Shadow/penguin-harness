/**
 * Vitest config kept separate from vite.config.ts (vitest's embedded vite types conflict with
 * this package's vite 7 plugin types). A node environment suffices: the tests cover the
 * gallery's pure modules and the demo store, which never touches the DOM. The network swap
 * plugin is applied here too, so a test can import the Web App's endpoint wrappers and drive
 * them against the mock — that is how the coverage test walks every endpoint. The browser checks
 * under e2e/ are Playwright's (`test:e2e`), not vitest's.
 */
import { defineConfig } from "vitest/config";
import { libraryWebAliases } from "../web/vite.config";
import { mockWebNetwork } from "./src/app/mock/vite-plugin";
import { RSI_WORKBENCH_SEEDS, rsiWorkbenchSeedsDir } from "./src/app/mock/rsi-workbench-seeds";

export default defineConfig({
  esbuild: { jsx: "automatic" },
  plugins: [mockWebNetwork()],
  resolve: {
    alias: [
      ...libraryWebAliases,
      { find: RSI_WORKBENCH_SEEDS, replacement: rsiWorkbenchSeedsDir() },
    ],
  },
  test: { environment: "node", isolate: false, restoreMocks: true, include: ["test/**/*.test.ts"] },
});
