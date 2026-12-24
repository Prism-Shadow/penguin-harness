# 在别处新建的会话立即出现在侧边栏

- **日期：** 2026-12-25
- **类型：** perf
- **范围：** `server`、`web`、`library/session`、`docs`

[English](2026-12-25-new-conversation-at-once.md)

在 CLI、另一个窗口或已连接的机器上新建的会话，会随创建通知一起出现在侧边栏。此前，Web App 收到通知后要重新读取整个列表，新的一行要等列表返回才显示。

## 详情

- 用户自己新建会话时（`source` 为 `user`），`session_created` 会在 `session` 中附带新 Session。旧版本的机器不发送该字段，收到它的通知后仍会重新读取列表。
- 事件丢失后，仍会重新读取整个列表。
