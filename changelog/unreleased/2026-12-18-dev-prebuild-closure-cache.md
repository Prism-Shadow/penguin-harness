# Skip source-consumed packages and cache dev-prebuild inputs

- **Date:** 2026-12-18
- **Type:** fix
- **Scope:** `tooling`, `server`, `cli`
- **PR:** [#2295](https://github.com/Prism-Shadow/penguin-harness/pull/2295)
- **Issue:** [#2294](https://github.com/Prism-Shadow/penguin-harness/issues/2294)

[中文版](2026-12-18-dev-prebuild-closure-cache.zh.md)

`scripts/dev-prebuild.mjs` dropped source-consumed workspace packages and test harnesses from its build selection, replaced its 5-second skip window with input-hash and output checks, recorded post-install lockfile hashes, aborted waiting invocations after a failed prestep, and verified `@prismshadow/penguin-ui` workspace links before building.

## Details

- Updated `DEV_PREBUILD_FILTERS` in `scripts/dev-prebuild.mjs` to exclude packages consumed directly from TypeScript source (`@prismshadow/penguin-web-plugin`, `@prismshadow/penguin-hmr`, `@prismshadow/skills`, and non-CLI `library/*` packages) as well as `@penguinharness/penguin-testing-electron`, keeping `@prismshadow/penguin-library-cli` and the shipped/content `@penguinharness/*` plugins.
- Replaced the 5-second `SKIP_WINDOW_MS` rebuild trigger with `buildInputHash()` and `outputsReady()` stored in `BUILD_STAMP`, so unchanged restarts and frontend-only edits skip rebuilding, while any install run or missing artifact invalidates the cache.
- Updated `ensureInstalled()` in `scripts/dev-prebuild.mjs` to compute `lockfileHash()` after `pnpm install` finishes and to call `verifyUiWorkspaceLink()` across `@prismshadow/penguin-ui` workspace consumers so an injected copy fails immediately with a peer-alignment diagnostic.
- Recorded `"ok"` and `"fail"` states in `BUILD_STAMP` in `scripts/dev-prebuild.mjs` so a concurrent invocation waiting on the lock exits immediately when the leader prestep fails instead of starting a second build.
- Passed a single command string when spawning `pnpm` with `shell: true` on Windows in `scripts/dev-prebuild.mjs` and `scripts/ci-build.mjs`, avoiding Node 24's `DEP0190` warning.
