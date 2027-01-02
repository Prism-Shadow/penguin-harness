# 由 Workbench 模块装配 Agent 工作台路由

- **Date:** 2026-12-31
- **Type:** refactor
- **Scope:** `library/agent-state`, `library/workbench`, `packages/server`

[English](2026-12-31-workbench-module.md)

完整 Server 现在通过一个 Workbench 模块加载 Agent 工作台、应用中心路由和 RSI 迁移。Onboarding 仍可直接打开目录，无需加载 Agent 工作台服务。

Agent State 历史由独立插件管理。Workbench 仍决定哪些源码需要记录，恢复旧版本不会覆盖当前的 `state.json`。
