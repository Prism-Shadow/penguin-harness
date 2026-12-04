#!/usr/bin/env node
/** Backward-compatible alias for `pec build`. */
process.argv.splice(2, 0, "build");
await import("./pec.mjs");
