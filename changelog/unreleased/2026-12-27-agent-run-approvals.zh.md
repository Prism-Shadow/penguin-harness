# Agent 启动的命令把审批留给用户

- **Date:** 2026-12-27
- **Type:** fix
- **Scope:** `library/session`, `packages/cli`, `packages/docs`
- **PR:** [#2566](https://github.com/Prism-Shadow/penguin-harness/pull/2566)

[English](2026-12-27-agent-run-approvals.md)

## 改动内容

- `penguin run` 与 `penguin session input` 在会话需要审批时会在终端里询问。由 Agent 启动时不再询问：审批留在应用里等用户决定，命令等待用户在那里给出的答复。此前命令停在一个没有人看到的提问上，而且 Agent 可以替用户回答。
- 在自己的终端里使用时一切不变。
