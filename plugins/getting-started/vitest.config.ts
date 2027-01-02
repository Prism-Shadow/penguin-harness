/**
 * The plugin's own suites, for what needs no server. The suites that boot the whole App with this
 * plugin loaded live in the host (packages/server/test/getting-started/), and the web half's in
 * test/web/, which run under packages/web (it owns jsdom and the plugin-host test seam).
 */
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    passWithNoTests: true,
    exclude: [...configDefaults.exclude, "test/web/**"],
  },
});
