# 一次删除大量已归档对话时不再误报出错

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `setting`, `session`, `server`, `docs`

[English](2026-12-24-archived-chats-small-batches.md)

「设置 › 存储与备份 › 已归档对话」以前把选中的全部对话或整个分组放在一个删除请求里。超过 20 秒时，页面会报错，而服务端还在继续删除。现在页面每次只请求删除十个；对话框会显示进度，并有**停止**按钮。没轮到的仍为选中；删除中途失败时，会说明已处理几个、还剩几个。为此，`POST /api/me/archived-sessions/delete` 的 `filter` 新增了 `limit`，还有剩余时返回 `more: true`。
