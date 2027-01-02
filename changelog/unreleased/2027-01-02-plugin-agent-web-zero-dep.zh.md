# 消除 plugin 与 agent 前端之间的互相依赖

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/plugin`, `library/agent`, `packages/server`, `packages/web`
- **PR:** [#2643](https://github.com/Prism-Shadow/penguin-harness/pull/2643)

[English](2027-01-02-plugin-agent-web-zero-dep.md)

`library/plugin` 与 `library/agent` 的前端代码不再直接互相导入。`AgentCreateRequest` 已从 `library/plugin/src/types.ts` 归还至 `library/agent/src/types.ts`（并移除重复的 `AgentAuthor` 定义），`IconRef` 改为直接从 `@prismshadow/penguin-library-http/types` 引入，跨领域线协议类型统一从 `@prismshadow/penguin-server/api` 读取（不引入新槽位、不改动 `ifaces.json`），跨领域单测 `plugin-repair` 与 `system-agent` 已迁至 `packages/web/test/`。
