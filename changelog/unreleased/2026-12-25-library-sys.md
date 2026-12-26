# Extract wall-clock primitives into library/sys and unify Clock usage

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `library/sys`, `library`, `server`, `plugins/browser-automation`
- **PR:** [#2503](https://github.com/Prism-Shadow/penguin-harness/pull/2503)

[中文版](2026-12-25-library-sys.zh.md)

Extracted the injectable wall-clock contract (`Clock`), default component (`SystemClock`), shared stateless instance (`systemClock`), and module wrapper (`SysModule`) into a dedicated L1 package `@prismshadow/penguin-library-sys`, and replaced duplicate per-domain clock ports, custom clock types, and ad-hoc `now` callbacks across the workspace libraries with `@prismshadow/penguin-library-sys`.

## Details

- Added `library/sys` exporting `Clock`, `SystemClock`, `systemClock`, and `SysModule`, with production dependencies restricted to `@prismshadow/penguin-core`, and wired `tsconfig.workspace.json`, `packages/server/tsconfig.json`, `packages/server/tsup.config.ts`, and `packages/server/vitest.config.ts`.
- Removed duplicate abstract clock ports (`Clock` and `PluginClock` from `library/http`, `SnapshotClock` from `library/agent`, `AuthClock` from `library/auth`, `MessagingClock` from `library/messaging`, `UsageClock` from `library/observability`, `HarnessHistoryClock` from `library/trace`) and the duplicate `SystemClock` class in `packages/server/src/hmr/capabilities.ts`, re-exporting `Clock` and `SystemClock` from `@prismshadow/penguin-library-sys`.
- Removed `export type Clock = () => number` in `library/plugin/src/registry.ts`, updated `SyncClock` (`library/machine`), `PrefixOps` (`library/plugin`), and `PaceClock` (`plugins/browser-automation/src/server/paced.ts`) to extend or compose `Clock` (while backing `SeedWait`'s default wait in `library/auth` with `systemClock`), unified injectable `now` callbacks onto `Clock` across `agent`, `http`, `machine`, `messaging`, `model`, `organization`, `platform`, `plugin`, `project`, `session`, `setting`, `terminal`, `trace`, `workbench`, and `workspace`, and wired `scheduleRoutes` / `projectScheduleRoutes` (`library/session`, `packages/server`) onto the injected `Clock` so schedule validation, status, and `nextFireAt` agree with `Scheduler`.
