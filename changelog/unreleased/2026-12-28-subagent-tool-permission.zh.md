# 按子 Agent 自己的权限等级审批它的工具调用

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `packages/core`, `library/session`, `packages/docs`
- **PR:** [#2570](https://github.com/Prism-Shadow/penguin-harness/pull/2570)

[English](2026-12-28-subagent-tool-permission.md)

只读审批模式下，子 Agent 的工具调用此前按父 Agent 的同名工具判断。现在按子 Agent 自己的工具判断：即使父 Agent 的同名 Server 标为只读，子 Agent 的读写 MCP 工具也会请求批准。

## 细节

- `ApprovalContext` 新增 `permission`；MCP 调用另有 `target`，包含 Server 名和工具名。Web App 的服务端和 CLI 都按 `permission` 决定。
- `EnvironmentInterface` 新增可选的 `callFacts`。
