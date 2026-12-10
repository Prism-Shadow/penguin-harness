#!/usr/bin/env node
/** Backward-compatible alias for `penguin-kit build` (`pek build`). */
process.argv.splice(2, 0, "build");
await import("./penguin-kit.mjs");
