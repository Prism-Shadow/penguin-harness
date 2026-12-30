# Backward compatibility

- **Date:** 2026-12-17
- **Type:** refactor
- **Scope:** `server`, `library/db`, `library/project`, `library/workbench`, `core`, `amsp`
- **PR:** [#2238](https://github.com/Prism-Shadow/penguin-harness/pull/2238), [#2005](https://github.com/Prism-Shadow/penguin-harness/pull/2005), [#2241](https://github.com/Prism-Shadow/penguin-harness/pull/2241), [#2243](https://github.com/Prism-Shadow/penguin-harness/pull/2243), [#2506](https://github.com/Prism-Shadow/penguin-harness/pull/2506)

[Chinese](2026-12-17-backward-compatibility.zh.md)

Time-limited 0.2.x compatibility bridges carried toward 0.3.0. Per-machine plugin preference selection (`machine_id` passed to `loadPluginHost`) stays permanent unless a replacement is confirmed.

## Legacy server-lock probe and helpers

`packages/server/src/lock.ts` (`@prismshadow/penguin-server/lock`) separated single-owner OS locking on `<root>/server.owner` from `<root>/server.lock` discovery metadata for CLI and desktop clients. After taking `<root>/server.owner`, `acquireRootOwner()` still ran the pre-0.3.0 loopback probe (`liveServerLock`) as a best-effort check for older running servers without OS locks. `acquireServerLock()` and `releaseServerLock()` stayed exported as `COMPAT(0.3.0)` and remain active internal helpers (`owner.publish()` and `owner.release()` call them to write and clear `<root>/server.lock`), so neither the discovery file nor these helpers can simply be deleted. Server maintainers (`packages/server`) review removing the legacy loopback probe and retiring the `COMPAT(0.3.0)` helper exports at 0.3.0 once older servers and dependent call sites have upgraded.

## Pre-Scope 0.2.x `projects` table backfill

`ProjectsRepo.setup()` (`library/project/src/repos/projects.ts`, `COMPAT(0.3.0)`) backfilled missing Scope bindings for pre-Scope `projects` rows at startup. It skipped backfill if `/projects` was ever detached (even if recreated), bound only rows with no live entry or tombstone under `/projects`, ignored tombstones under other parents, and never resurrected deleted projects. No user action needed. At 0.3.0, L1 and Scope maintainers (`packages/server`, `library/project`, `library/scope`) remove only the legacy backfill loop and guard (keeping permanent `/projects` registration and live create/delete bindings via one-way `ScopeNodes.unlink`), once supported 0.2.x installs run a binding release and direct pre-Scope upgrades are dropped.

## Legacy `WorkbenchHost` and `WorkbenchMain` interface keys

`library/workbench/src/workbench-compat.ts` translated only `@prismshadow/penguin-server#WorkbenchHost` and `@prismshadow/penguin-server#WorkbenchMain` to `penguin#WorkbenchHost` and `penguin#WorkbenchMain` in memory for manifests and cached `.harness/` tables, called from two sites in `library/workbench/src/service.ts`. Installed files were not rewritten and no generic alias was added; rebuild other manifests still naming `@prismshadow/penguin-server#...` keys. Workbench maintainers (`library/workbench`) remove the sibling file and both `service.ts` calls at 0.3.0 once `@penguinharness/rsi-workbench@0.2.1` is replaced and supported workbenches migrate.

## Deprecated `formatPageId` export

Live pages moved to PRFC-0029 `ScopeIds` IDs (`page-YYYY-MM-DD-<14-char Base58>`) with no fallback, while `formatPageId()` (`packages/core/src/internal/session-support.ts`, re-exported by `packages/core/src/index.ts`) stayed exported as `@deprecated` (`COMPAT(0.3.0)`). External callers should stop importing it before 0.3.0. L1 and Scope / Workbench maintainers (`packages/core`, `library/workbench`, `library/scope`) review removal at 0.3.0 rather than deleting automatically, once no callers remain and breaking-API review approves.

## Legacy `PageSource` trace reads

`isPageSource()` (`packages/amsp/src/records/page-id.ts`, `COMPAT(0.3.0)`) kept accepting PRFC-0029 and legacy `page-YYYY-MM-DD-HH-mm-ss-<8 hex>` sources so historical Traces stay readable without rewriting files; no user action needed. Not scheduled for automatic deletion at 0.3.0: L1 and Scope / Workbench maintainers (`packages/amsp`, `packages/core`, `library/scope`) hold a separate 0.3.0 policy review before optional narrowing so retained Traces are not silently misclassified.

## Pre-0.3.0 SQLite upgrade and cleanup bridges

`packages/server/src/hmr/compat.ts` (`COMPAT(0.3.0)`) consolidates the remaining 0.2.x SQLite upgrade bridges that do not fit declarative `DbModule.schemas` expand-only DDL, called from two sites in `packages/server/src/hmr/platform.ts`: `runPreBootDbCompat()` adds and backfills `sessions.last_active_at` once from `usage_records` (else `created_at`) before `DbModule.setup()` runs domain and plugin schemas so plugin indexes on `sessions(last_active_at)` succeed on first open of 0.2.2 databases, and `runPostBootDbCompat()` runs the two remaining obsolete-table drops (`2026-09-02-drop-goal-state`, deferred on HMR swaps, and `2026-09-16-company-mode-channels` for `org_chat_state` / `org_chat_reads`) through the forward-only `schema_migrations` ledger. No user action needed. At 0.3.0, once direct upgrades from 0.2.x databases are retired, DB and server maintainers (`packages/server`, `library/db`) delete `packages/server/src/hmr/compat.ts`, `packages/server/test/db/db-compat.test.ts`, and the two calls in `packages/server/src/hmr/platform.ts` (no public API changes in `library/db` are required).
