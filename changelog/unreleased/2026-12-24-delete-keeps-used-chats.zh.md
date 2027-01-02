# 删除对话时，保留期间又用过的对话

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `plugins`, `server`, `session`, `web`, `docs`
- **PR:** [#2522](https://github.com/Prism-Shadow/penguin-harness/pull/2522), [#2480](https://github.com/Prism-Shadow/penguin-harness/pull/2480)

[English](2026-12-24-delete-keeps-used-chats.md)

「设置 › 存储空间」的**清理旧对话**和**管理对话**，以及**已归档对话**，不再删除页面读取之后又用过、归档或取消归档过的对话。这些对话会保留，提示会说明保留了几个。此前这样的对话会被中止并永久删除。原本就在运行任务的对话仍可删除，确认时会说明这些任务会先被停止。一次删除很多对话时，也不会再在 20 或 30 秒后报错，而删除其实还在继续。

## 细节

- `POST /api/me/archived-sessions/delete` 可以在 `sessionIds` 旁带上 `until`：此后又用过、归档或取消归档过的会话会保留，也不计入 `done`。过滤条件可以带 `limit`；回答里的 `more: true` 表示还有未删除的。不带它们时与以前相同。
- 从接受一条消息起会话就算用过。给子 Agent 发消息算作其所属对话的活动。
- `GET /api/me/storage/sessions` 的回答带有 `asOf`，即读取列表的时间。
