import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    isolate: false,
    restoreMocks: true,
    include: ["test/**/*.test.ts"],
    // The suites run real git processes against real repositories.
    testTimeout: process.platform === "win32" ? 30_000 : 10_000,
    hookTimeout: process.platform === "win32" ? 30_000 : 10_000,
  },
});
