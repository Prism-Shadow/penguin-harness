# Backward compatibility

- **Date:** 2026-12-17
- **Type:** refactor
- **Scope:** `server`, `library/project`, `library/workbench`
- **PR:** [#2238](https://github.com/Prism-Shadow/penguin-harness/pull/2238), [#2005](https://github.com/Prism-Shadow/penguin-harness/pull/2005), [#2241](https://github.com/Prism-Shadow/penguin-harness/pull/2241)

[Chinese](2026-12-17-backward-compatibility.zh.md)

Time-limited 0.2.x compatibility bridges carried toward 0.3.0. Per-machine plugin preference selection (`machine_id` passed to `loadPluginHost`) stays permanent unless a replacement is confirmed.

## Legacy server-lock probe and helpers

`packages/server/src/lock.ts` (`@prismshadow/penguin-server/lock`) separated single-owner OS locking on `<root>/server.owner` from `<root>/server.lock` discovery metadata for CLI and desktop clients. After taking `<root>/server.owner`, `acquireRootOwner()` still ran the pre-0.3.0 loopback probe (`liveServerLock`) as a best-effort check for older running servers without OS locks. `acquireServerLock()` and `releaseServerLock()` stayed exported as `COMPAT(0.3.0)` and remain active internal helpers (`owner.publish()` and `owner.release()` call them to write and clear `<root>/server.lock`), so neither the discovery file nor these helpers can simply be deleted. Server maintainers (`packages/server`) review removing the legacy loopback probe and retiring the `COMPAT(0.3.0)` helper exports at 0.3.0 once older servers and dependent call sites have upgraded.

## Pre-Scope 0.2.x `projects` table backfill

`ProjectsRepo.setup()` (`library/project/src/repos/projects.ts`, `COMPAT(0.3.0)`) backfilled missing Scope bindings for pre-Scope `projects` rows at startup. It skipped backfill if `/projects` was ever detached (even if recreated), bound only rows with no live entry or tombstone under `/projects`, ignored tombstones under other parents, and never resurrected deleted projects. No user action needed. At 0.3.0, L1 and Scope maintainers (`packages/server`, `library/project`, `library/scope`) remove only the legacy backfill loop and guard (keeping permanent `/projects` registration and live create/delete bindings via one-way `ScopeNodes.unlink`), once supported 0.2.x installs run a binding release and direct pre-Scope upgrades are dropped.

## Legacy `WorkbenchHost` and `WorkbenchMain` interface keys

`library/workbench/src/workbench-compat.ts` translated only `@prismshadow/penguin-server#WorkbenchHost` and `@prismshadow/penguin-server#WorkbenchMain` to `penguin#WorkbenchHost` and `penguin#WorkbenchMain` in memory for manifests and cached `.harness/` tables, called from two sites in `library/workbench/src/service.ts`. Installed files were not rewritten and no generic alias was added; rebuild other manifests still naming `@prismshadow/penguin-server#...` keys. Workbench maintainers (`library/workbench`) remove the sibling file and both `service.ts` calls at 0.3.0 once `@penguinharness/rsi-workbench@0.2.1` is replaced and supported workbenches migrate.
