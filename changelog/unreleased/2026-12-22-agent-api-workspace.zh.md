# Agent API 支持为每个新会话指定工作区

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `server`, `amsp`, `library/agent-api`, `docs`
- **PR:** [#2332](https://github.com/Prism-Shadow/penguin-harness/pull/2332)
- **Issue:** [#2314](https://github.com/Prism-Shadow/penguin-harness/issues/2314)

[English](2026-12-22-agent-api-workspace.md)

`POST /agents/:projectId/:agentId/runs` 和 `@prismshadow/amsp` 的 `client.run()`、`client.stream()` 新增了可选参数 `workspace`。同一个 Agent 的两个会话现在可以分别在不同的 Git 工作树中运行。

## 细节

- 服务器按 API 标签页的工作区规则校验绝对路径，将解析后的目录记录在 `session_meta` 中。省略该字段时沿用默认工作区，未设置默认值时创建临时目录。
- 会话创建后，工作区保持不变。同时传入 `workspace` 和 `session_id`，或向 `POST /sessions/:sessionId/tasks` 传入 `workspace`，服务器都会在运行前返回 HTTP 400。
