# 带编号的发送请求重试时只入队一次

- **Date:** 2026-12-27
- **Type:** fix
- **Scope:** `server`, `library/plugin`
- **PR:** [#2556](https://github.com/Prism-Shadow/penguin-harness/pull/2556)

[English](2026-12-27-task-request-receipts.md)

服务端已将消息放进队列，浏览器收到响应之前连接断开，浏览器重发请求就会让同一条消息排队两次。这次为任务请求增加了可选的 `clientRequestId`，重试时可凭原编号取回第一次发送的结果。

## 细节

- 同一请求的并发副本共用一份结果。即使上传文件已经用过，或跟进消息已经撤回，重试也只返回原回执。
- 接受任务的服务进程保留回执两分钟。换用新编号或省略编号，可以再发一条。
