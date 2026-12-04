# 会话清理与并发创建

- **Date:** 2026-11-30
- **Type:** fix
- **Scope:** `server`, `web`
- **PR:** [#1996](https://github.com/Prism-Shadow/penguin-harness/pull/1996)

[English](2026-11-30-server-concurrency-and-session-lifecycle.md)

删除会话时会关闭其 Dock 终端。点击停止后，如果上一轮还在收尾，此时发送的消息会开启新一轮对话。

## API 错误

- 同时创建同 ID 的 Agent、组织或用户时，只有一个请求返回 `201`，其余请求返回 `409`。
- 同时删除同一个组织时，只有一个请求成功，其余请求返回 `404`，不再返回 `500`。
- 模型设置遇到不支持的客户端类型时返回 `400`，且不保存该类型。新建对话失败时，页面会显示错误并保留草稿。
