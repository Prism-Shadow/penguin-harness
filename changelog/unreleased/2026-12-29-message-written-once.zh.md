# 带大图的消息更快被接收

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `session`, `platform`

[English](2026-12-29-message-written-once.md)

服务器确认收到消息之前，消息已写入磁盘。立即启动运行的消息过去会写两次，图片也包括在内。现在只写一次。

## 细节

- 磁盘已满时 Agent 收到的插话，在服务器结束后不再回到输入框。
