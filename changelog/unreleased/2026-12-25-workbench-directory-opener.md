# Directory-first Workbench runtime and precompiled Onboarding workbench

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `library/workbench`, `packages/server`, `plugins/onboarding`, `packages/core`
- **PR:** [#2509](https://github.com/Prism-Shadow/penguin-harness/pull/2509)

[中文版](2026-12-25-workbench-directory-opener.zh.md)

Separated a minimal directory-first `Workbench` runtime (`Workbench`, `WorkbenchPage`, `WorkbenchModule`) from the Agent-scoped `WorkbenchService` so minimal-core hosts can open precompiled ESM workbenches directly from disk with `ScopeIds`-backed `pageId` allocation, and migrated the M3 manifest installer's `@penguinharness/onboarding` plugin onto this runtime.

## Details

- Added `Workbench` (`describe(dir)` and `open(dir, { pageId?, createHost? })`), `WorkbenchPage`, `DirectoryWorkbench`, and `WorkbenchModule` in `library/workbench/src/page.ts`, requiring only `ScopeIds`, `WorkbenchPlatformTable`, `Clock`, and `Log`.
- Shared `readWorkbenchPackage`, `loadWorkbenchDefs`, `hostDecl`, and `webSlotsDecl` between `DirectoryWorkbench` and `WorkbenchService`, and extracted `workbenchUiEntryPath` / `workbenchApiRouter` in `library/workbench/src/routes.ts`.
- Exported `WorkbenchPlatformTable` from `RuntimeModule` in `packages/server/src/platform.ts` so both `CorePlatformModule` and full `PlatformModule` inject the host interface table through standard DI without reading `ifaces.json` off disk.
- Exported `readPluginIcon` and `workbenchesDir` from `packages/core/src/plugin/index.ts` so `library/workbench/src/store.ts` avoids pulling the full `@prismshadow/penguin-core` barrel into its plugin bundle.
- Converted `@penguinharness/onboarding` to a pure manifest declaration plus a precompiled ESM workbench (`workbenches/onboarding/dist/index.js`) mounted under `/api/workbenches/onboarding/{ui,api}` with relative `../api/` calls from `ui/index.html`.
- Replaced the hardcoded `coreOnly` app-plugin filter in `packages/server/src/hmr/platform.ts` with `AppPluginsRoot.coreSpecifiers` and atomic `reassemble({ write, undo })` promotion/rollback in `packages/server/src/install/run.ts`, with download cancellation on `close()`.
