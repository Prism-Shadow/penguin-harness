# 抽出硬嵌入 library/rescue 并清理 trace 边界

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `rescue`, `trace`, `setting`, `server`, `web`
- **PR:** [#2651](https://github.com/Prism-Shadow/penguin-harness/pull/2651)

[English](2027-01-02-trace-boundary-cleanup.md)

新建非插件、直接硬嵌入服务端与前端的 `@prismshadow/penguin-library-rescue` 包以承接 `HarnessHistoryStore` 与 Web 逃生面板，移除 `library/trace` 中的迁移转发垫片与未引用导入，消除 `library/session` 中 `SessionCategory` 的环回重导出，并将 `library/trace/src/web` 的类型导入从 `@prismshadow/penguin-server/api` 切回领域纯类型子路径。

## 细节

- 新增非插件包 `library/rescue`（`@prismshadow/penguin-library-rescue`），直接编入 `packages/server` 与 `packages/web`。将 `library/trace/src/harness-history.ts` 及其 5 个 `HarnessHistory*` 端口和 `HarnessTable` 迁入 `library/rescue/src/harness-history.ts`，保留 `HarnessHistoryStoreImpl` 组件名与 `HarnessHistoryIface` 契约不变。更新 `library/setting/src/version-routes.ts`、`packages/server/src/platform.ts` 与 `packages/server/src/services/harness-history.ts` 指向 `@prismshadow/penguin-library-rescue`，将 `@prismshadow/penguin-library-log` 依赖从 `library/trace` 迁至 `library/rescue`，并在 `library/trace/src/index.ts` 中收紧为显式导出 `TracePaths` 与 `TracePricing`。
- 将 `packages/web/src/rescue` 全部 7 个文件（`error-boundary.tsx`、`safe-mode.ts`、`safe-mode-marker.tsx`、`module-tree-view.tsx`、`harness-history-overlay.tsx`、`rescue-panel.tsx`、`palette.tsx`）迁入 `library/rescue/src/web`，在 `library/rescue/src/types.ts` 中提供浏览器安全纯类型，并在 `packages/web` 与 `packages/ui-gallery` 中于插件树之外直接硬嵌入 `@prismshadow/penguin-library-rescue/web`。
- 删除转发垫片 `library/trace/src/listing.ts`、`library/trace/src/session-id.ts`、`library/trace/src/titles.ts` 及对应子路径导出，将 `library/machine`、`library/platform`、`library/trace` 中的调用方改为直接导入 `@prismshadow/penguin-library-session`。`library/session/src/listing.ts` 与 `library/session/src/archived-sessions-service.ts` 改为直接从 `./contract.js` 导入 `SessionCategory`。
- 将 `library/trace/src/web/traces` 与 `library/trace/src/web/test` 中全部 `@prismshadow/penguin-server/api` 类型导入切换为 `@prismshadow/penguin-library-trace/types` 与 `@prismshadow/penguin-library-session/contract`。
- 清理 `library/trace/src` 中的未引用值导入（`finalizeScan`、`TraceIndexService`、`TraceIndexRepo`、`TraceDockPanel`），并删除孤儿文件 `library/trace/src/web/traces/trace-dock-panel.tsx`。
