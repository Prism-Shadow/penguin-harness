# 瘦身 server API 类型门面并保持导出零漂移

- **Date:** 2026-12-27
- **Type:** refactor
- **Scope:** `server`
- **PR:** [#2547](https://github.com/Prism-Shadow/penguin-harness/pull/2547)

[English](2026-12-27-api-types-facade-slim.md)

将 `packages/server/src/api/types.ts`（`@prismshadow/penguin-server/api`）从 1,317 行瘦身至 753 行，同时保持全部 663 个对外导出符号（17 个运行时导出与 646 个类型导出）完全不变。

## 细节

- 删除全部无用导入以及重复的 `import type` + `export type` 转发对，仅保留 `UiPrefs` 与 `ServerEvent` / `MachineEvent` 联合类型实际引用的 18 个局部 `import type`。
- 按包合并分散的重导出块，并对 5 个纯 wire-DTO 子路径（`@prismshadow/penguin-library-messaging/vocabulary`、`@prismshadow/penguin-library-organization/types`、`@prismshadow/penguin-library-plugin/types`、`@prismshadow/penguin-library-session/contract` 与 `@prismshadow/penguin-library-workbench/api-types`）改用 `export type *`。
- 移除 `@prismshadow/penguin-library-trace` 中与 `@prismshadow/penguin-library-session/contract` 重复的 6 个类型转发；仍混杂内部类型或 Node 类型的子路径维持显式 `export type { ... }` 列表。
