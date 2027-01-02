# 将 harness history 迁入 setting 并清理 trace 边界

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `trace`, `setting`, `session`, `machine`, `server`
- **PR:** [#2651](https://github.com/Prism-Shadow/penguin-harness/pull/2651)

[English](2027-01-02-trace-boundary-cleanup.md)

将 `HarnessHistoryStore` 及其端口从 `@prismshadow/penguin-library-trace` 迁至 `@prismshadow/penguin-library-setting`，移除了 `library/trace` 中的迁移转发垫片与未引用导入，消除 `library/session` 中 `SessionCategory` 的环回重导出，并将 `library/trace/src/web` 中的类型导入从 `@prismshadow/penguin-server/api` 切回领域纯类型子路径。

## 细节

- 将 `library/trace/src/harness-history.ts` 以及 4 个 `HarnessHistory*` 端口和 `HarnessTable` 迁入 `library/setting/src/harness-history.ts`（`@prismshadow/penguin-library-setting/harness-history`），保留 `HarnessHistoryStoreImpl` 组件名与 `HarnessHistoryIface` 契约不变。更新 `library/setting/src/version-routes.ts`、`packages/server/src/platform.ts` 与 `packages/server/src/services/harness-history.ts` 指向新子路径，将 `@prismshadow/penguin-library-log` 依赖从 `library/trace` 移至 `library/setting`，并在 `library/trace/src/index.ts` 中收紧为显式导出 `TracePaths` 与 `TracePricing`。
- 删除转发垫片 `library/trace/src/listing.ts`、`library/trace/src/session-id.ts`、`library/trace/src/titles.ts` 及对应子路径导出，将 `library/machine`、`library/platform`、`library/trace` 中的调用方改为直接导入 `@prismshadow/penguin-library-session`。`library/session/src/listing.ts` 与 `library/session/src/archived-sessions-service.ts` 改为直接从 `./contract.js` 导入 `SessionCategory`。
- 将 `library/trace/src/web/traces` 与 `library/trace/src/web/test` 中全部 `@prismshadow/penguin-server/api` 类型导入切换为 `@prismshadow/penguin-library-trace/types` 与 `@prismshadow/penguin-library-session/contract`。
- 清理 `library/trace/src` 中的未引用值导入（`finalizeScan`、`TraceIndexService`、`TraceIndexRepo`、`TraceDockPanel`），并删除孤儿文件 `library/trace/src/web/traces/trace-dock-panel.tsx`。
