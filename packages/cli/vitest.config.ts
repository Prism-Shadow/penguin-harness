/**
 * Vitest config for `packages/cli`: shares one worker module registry (`isolate: false`,
 * `restoreMocks: true`) across all CLI tests.
 */
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    isolate: false,
    restoreMocks: true,
    setupFiles: ["test/setup/no-fsync.ts"],
  },
});
