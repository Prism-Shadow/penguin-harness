# 目录优先的 Workbench 运行时与预编译 Onboarding 工作台

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `library/workbench`, `packages/server`, `plugins/onboarding`, `packages/core`
- **PR:** [#2509](https://github.com/Prism-Shadow/penguin-harness/pull/2509)

[English](2026-12-25-workbench-directory-opener.md)

从面向 Agent 的完整 `WorkbenchService` 中分离出目录优先的最小 `Workbench` 运行时（`Workbench`、`WorkbenchPage`、`WorkbenchModule`），使最小核心宿主可直接从磁盘打开预编译 ESM 工作台并由 `ScopeIds` 分配 `pageId`，同时将 M3 清单安装器的 `@penguinharness/onboarding` 插件迁移到该运行时之上。

## Details

- 在 `library/workbench/src/page.ts` 新增 `Workbench`（`describe(dir)` 与 `open(dir, { pageId?, createHost? })`）、`WorkbenchPage`、`DirectoryWorkbench` 与 `WorkbenchModule`，仅依赖 `ScopeIds`、`WorkbenchPlatformTable`、`Clock` 与 `Log`。
- 在 `DirectoryWorkbench` 与 `WorkbenchService` 之间共享 `readWorkbenchPackage`、`loadWorkbenchDefs`、`hostDecl` 与 `webSlotsDecl`，并在 `library/workbench/src/routes.ts` 抽出 `workbenchUiEntryPath` / `workbenchApiRouter`。
- 在 `packages/server/src/platform.ts` 将 `WorkbenchPlatformTable` 提升至 `RuntimeModule` 导出，使 `CorePlatformModule` 与完整 `PlatformModule` 通过标准 DI 注入宿主接口表，不再私自读盘 `ifaces.json`。
- 在 `packages/core/src/plugin/index.ts` 导出 `readPluginIcon` 与 `workbenchesDir`，避免 `library/workbench/src/store.ts` 通过 `@prismshadow/penguin-core` barrel 引入重型传递依赖。
- 将 `@penguinharness/onboarding` 改为纯声明插件并预编译工作台入口（`workbenches/onboarding/dist/index.js`），挂载在 `/api/workbenches/onboarding/{ui,api}` 下，`ui/index.html` 通过相对路径 `../api/` 访问接口。
- 移除 `packages/server/src/hmr/platform.ts` 中 `coreOnly` 模式的硬编码包名白名单，改为 `AppPluginsRoot.coreSpecifiers` 与 `packages/server/src/install/run.ts` 的 `reassemble({ write, undo })` 原子切换/回滚，并在 `close()` 时取消在途下载。
