# The app builds without type declarations

- **Date:** 2026-12-22
- **Type:** process
- **Scope:** `scripts`, `packages`, `library`, `plugins`
- **PR:** [#2521](https://github.com/Prism-Shadow/penguin-harness/pull/2521), [#2379](https://github.com/Prism-Shadow/penguin-harness/pull/2379)

[中文版](2026-12-22-javascript-only-builds.zh.md)

`PENGUIN_BUILD_JS_ONLY=1` now holds for every package, not for the server alone: a build with it makes the JavaScript the app needs and no declaration files. On a quiet 4-core Linux machine, together with plugins and tables that are made once, the packages took 193 seconds instead of 325, and 493 seconds of processor time instead of 782. The interface tables and the plugin docs read other packages' types from their sources, so they need no declarations and never show those of an earlier build. A test keeps a new package from leaving the switch out.

Without the switch, a build writes the same files as before. After a build with it, `pnpm typecheck` needs a full `pnpm build` first.
