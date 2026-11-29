#!/usr/bin/env node
/**
 * Thin CLI entrypoint for `penguin-gen-ifaces`.
 * The implementation lives in TypeScript under `src/gen-ifaces/` and is bundled to
 * `dist/gen-ifaces/cli.js` by `@prismshadow/penguin-core`'s `tsup` build.
 */
import "../dist/gen-ifaces/cli.js";
