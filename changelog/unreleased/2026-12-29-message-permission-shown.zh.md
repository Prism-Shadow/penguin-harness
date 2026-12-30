# 消息可以说明发送者看到的权限

- **Date:** 2026-12-29
- **Type:** feature
- **Scope:** `session`, `server`, `docs`

[English](2026-12-29-message-permission-shown.md)

创建 Session 或发送消息的请求现在可以带上 `noLooserThan`，即发送者的页面当时显示的权限。新 Session 以它或更严格的权限启动；发往已有 Session 的消息，要等该 Session 至少同样严格之后才会进入运行。

## 细节

- 它涵盖审批模式、文件访问与网络。始终取两者中更严格的一个，因此不会放宽 Session。
- 可用于 `POST /api/projects/:projectId/agents/:agentId/sessions`，以及 `POST /api/sessions/:sessionId/tasks`、`/steer` 与 `/subagents/:childSessionId/message`。发给子 Agent 的消息以父 Session 的权限为准。
- 本服务器无法实施的档位会被拒绝，返回 `400` `sandbox_unsupported`，消息不会发往任何地方。
- 创建 Session 时仍可使用 `shownApprovalMode`，它是 `noLooserThan.approvalMode` 的旧名。
