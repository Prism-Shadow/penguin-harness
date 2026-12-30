# 对话历史会说明所提到的文件是否存在

- **Date:** 2026-12-29
- **Type:** feature
- **Scope:** `trace`, `machine`, `server`

[English](2026-12-29-history-names-files.md)

一页历史现在会附带回复中提到的文件哪些存在于 Workspace 中。客户端可以把文件卡片与消息一起画出，无需再次请求。已连接机器上的对话也一样。

## 细节

- `namedFiles` 把文件分别列在 `existing` 与 `missing` 中，写法与回复一致。消息不会为此久等：查看太慢的文件不在任何一个列表里。
