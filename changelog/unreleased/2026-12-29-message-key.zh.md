# 以同一个键重发的消息只接收一次

- **Date:** 2026-12-29
- **Type:** feature
- **Scope:** `session`, `platform`, `server`, `docs`

[English](2026-12-29-message-key.md)

连接在服务器响应之前断开时，发送者无从得知消息是否送达。现在消息可以带一个键：以同一个键重发时不会再启动任何东西，返回的是第一次的响应。

## 细节

- `messageKey` 写在 `POST /api/sessions/:sessionId/tasks`、`/steer` 与 `/subagents/:childSessionId/message` 的请求体中。在 `POST /api/projects/:projectId/agents/:agentId/sessions` 中，它为第一条消息命名：再次发送同一请求，会返回第一次创建的 Session。
- `GET /api/sessions/:sessionId/sent/:messageKey` 说明某条消息是否已被接收；仍在接收中的会等到有结果。
- 被拒绝的消息会释放它的键。键保存在内存中。服务器重启后，仍能认出尚未被任何运行记录的消息。
