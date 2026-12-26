# 拆分各领域库纯 wire-DTO 子路径并收口 server API 门面

- **Date:** 2026-12-27
- **Type:** refactor
- **Scope:** `server`, `library`
- **PR:** [#2547](https://github.com/Prism-Shadow/penguin-harness/pull/2547)

[English](2026-12-27-api-types-facade-slim.md)

为全部 16 个领域库拆分或净化了浏览器安全的 wire-DTO 子路径，并将 `packages/server/src/api/types.ts`（`@prismshadow/penguin-server/api`）从 1,317 行收口至 275 行，同时完整保留原有全部类型与运行时导出符号。

## 细节

- 为 `library/agent-api`、`library/auth`、`library/http`、`library/machine`、`library/model`、`library/observability`、`library/project` 与 `library/trace` 新增 `./types` 子路径（纯 wire DTO、事件联合类型与共享常量），并在原有源文件中保留向后兼容重导出。
- 将 Node 专用或服务端内部类型从既有纯 wire-DTO 子路径中剥离：将 `AgentConfigView`、`AgentListItem`、`ModuleActor`、`AgentCreation` 从 `library/agent/src/types.ts` 移至 `library/agent/src/contract.ts`；将 `WebFiles` 从 `library/setting/src/types.ts` 移至 `library/setting/src/theme-store.ts`；将 `WorkspaceFileContent`、`WorkspaceFileStream`、`WorkspaceFileReadOptions`、`WorkspaceFileStat` 从 `library/workspace/src/types.ts` 移至 `library/workspace/src/contract.ts`。
- 将其余分散在路由与服务文件中的 wire DTO、流事件联合类型及常量收口到 `library/organization/src/types.ts`、`library/plugin/src/types.ts`、`library/session/src/contract.ts`、`library/setting/src/types.ts`、`library/workbench/src/api-types.ts`、`library/workspace/src/drafts.ts` 与 `library/workspace/src/types.ts`。
- 将 `packages/server/src/api/types.ts` 收口为跨领域聚合类型（`UiPrefs` / `PrefsResponse`、`ServerEvent` / `MachineEvent` / `ScheduleServerEvent`）、16 个领域库共 17 个纯 wire-DTO 子路径的 `export type *` 转发（其中 `library/workspace` 提供 `./drafts` 与 `./types` 两个子路径）、结构重复符号的显式消歧导出，以及 17 个运行时常量与辅助函数导出。
