/**
 * Vitest config: Node environment, no DOM — the web app's convention. Components are exercised
 * through `react-dom/server` static markup (src/testing/render.ts) and source scans; interaction
 * logic lives in pure modules that are called directly.
 */
import { defineConfig } from "vitest/config";
import { EnvGroupedSequencer } from "./test/setup/env-sequencer";

export default defineConfig({
  test: {
    environment: "node",
    sequence: { sequencer: EnvGroupedSequencer },
    isolate: false,
    restoreMocks: true,
    include: ["test/**/*.test.ts"],
    // The guards scan every source file of the package, the web app and the gallery; on the
    // hosted Windows and macOS runners one scan can take several seconds.
    testTimeout: 30_000,
  },
});
