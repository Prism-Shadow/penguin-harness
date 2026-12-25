import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Every test here is a fraction of a second of work and waits for nothing. On a busy machine that
    // work took from 5 to 11 s by the clock, so vitest's own 5 s say more about the other programs.
    // What must not grow without end is counted in its test, not timed.
    testTimeout: 60_000,
  },
});
