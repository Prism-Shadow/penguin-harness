# 重启之后，子 Agent 的活动仍然算作其所属对话的活动

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `platform`, `docs`

[English](2026-12-29-subagent-counts-as-its-chat.md)

发给子 Agent 的消息算作其所属对话的活动：对话会在列表中上移，按更早时间发起的删除也会保留它。过去服务器重启之后，要等再次打开该对话才会恢复这种归属。API 文档现在也说明了 `POST /api/me/archived-sessions/delete` 的 `failed`，以及过滤条件的 `limit`。
