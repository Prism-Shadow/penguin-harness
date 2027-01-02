# 单元测试 Harness 最小 Mock 清理

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/session`, `library/trace`, `library/workbench`, `library/agent`, `library/setting`, `library/model`, `library/messaging`, `library/platform`, `packages/server`, `packages/desktop`
- **PR:** [#2654](https://github.com/Prism-Shadow/penguin-harness/pull/2654)

[English](2027-01-02-test-unit-harness-cleanup.md)

## 细节

- 在 `library/session/test/testing.ts` 中导出标准的 `uniqueSessionId`、`makeTestSessionRow` 和 `sessionRow`，并让 `library/trace`、`library/messaging`、`library/platform`、`packages/server` 的测试 helper 统一复用它们。
- 将独立路由和领域测试 harness 中的内存副本替换为真实的 `:memory:` SQLite repository 与运行时组件：`library/trace/test/route-app.ts`（`SessionsRepo`、`ScopeNodesRepo`、`ProjectsRepo`、`MembersRepo`、`ProjectAccess`、`ChannelHub`）、`library/trace/test/helpers.ts`（`SessionSources`）、`library/workbench/test/route-app.ts`（`ScopeNodesRepo`、`ProjectsRepo`、`MembersRepo`、`AgentsRepo`、`ProjectAccess`、`ChannelHub`；删除 `StubProjects`、`StubMembers`、`StubAgentIndex`、`StubAccess`），以及 `library/agent/test/helpers.ts`（`AgentsRepo`、`SessionSources`、基于 SQLite 的 `TestAccess`；删除 `MemoryAgentIndex`）。
- 将 `library/trace`、`library/workbench`、`library/agent`、`library/setting`、`library/model` 中的 `userRow`/`uniqueUser`/`testUser` 统一委托给 `library/principal/test/testing.ts` 的 `makeTestUserRow`。
- 让 `packages/server/test/setup/temp-roots.ts` 直接从 `@prismshadow/penguin-testing` 导入 `removeTempRoots`，避免纯单元测试提前加载 `src/app.ts`、`HmrHost` 和插件图，并将 `packages/server/test/helpers.ts` 与 `library/platform/test/helpers.ts` 中重复的 `makeTraceHarness`、`writeTraceFile`、`waitFor` 改为直接 re-export。
- 将 `packages/desktop/test/helpers/windows-artifacts.ts` 切换为 `@prismshadow/penguin-testing` 的 `makeTempRoot`。
- 保持所有现有测试文件、`package.json` 和 `pnpm-lock.yaml` 完全不变。
