# The plugin library's package exports match its build

- **Date:** 2026-12-04
- **Type:** fix
- **Scope:** `library`
- **PR:** [#2047](https://github.com/Prism-Shadow/penguin-harness/pull/2047)

[中文版](2026-12-04-library-plugin-exports.zh.md)

`@prismshadow/penguin-library-plugin` now builds an entry for each subpath it exports: `vet`, `asset-verify` and `feature-resolve` had an `exports` entry and no build output, and `web-compile` had neither. `./web/lib/plugin-source-assist`, which the Web App imports, is exported too. `scripts/check-library-exports.mjs` runs in the npm packaging job after the build and fails when a built `library/*` package's `exports` names a missing file, or when a source under `packages/*` or `library/*` imports a subpath a library package does not export.
