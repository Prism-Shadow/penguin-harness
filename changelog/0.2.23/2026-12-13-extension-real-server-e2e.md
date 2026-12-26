# The extension's real-server e2e loads the browser-automation plugin again

- **Date:** 2026-12-13
- **Type:** process
- **Scope:** `browser-extension`
- **PR:** [#2188](https://github.com/Prism-Shadow/penguin-harness/pull/2188)

[中文版](2026-12-13-extension-real-server-e2e.zh.md)

Tests only; no behaviour changes. `pnpm --filter @prismshadow/penguin-browser-extension e2e` (`packages/browser-extension/e2e/run.sh`) had failed since browser automation moved into the preinstalled `browser-automation` plugin: the throwaway server never loaded the plugin's server module, so every `/api/builtin-browser` route answered 404 and the run stopped at minting a pairing code.

- `run.sh` now stages the builtin plugin prefix beside the server's entry (`scripts/stage-dev-plugins.mjs`), as an installed server ships it, before the real run. The throwaway root's Projects then list the preinstalled plugins when they are created, as on a real install. When a plugin it stages is not built, `run.sh` builds the plugins first; `SKIP_BUILD=1` stops there instead.
- `run.mjs` checks that `/api/builtin-browser` answers before it goes on, and otherwise fails with a message that names the unloaded plugin and the staging step.
