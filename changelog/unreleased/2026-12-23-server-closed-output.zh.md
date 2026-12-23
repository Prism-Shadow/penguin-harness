# 输出的读取方关闭后，服务器不再卡死

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `server`
- **PR:** [#2437](https://github.com/Prism-Shadow/penguin-harness/pull/2437)

[English](2026-12-23-server-closed-output.md)

读取服务器输出的管道或终端关闭后，服务器会继续响应请求，也能正常停止。此前它会占满一个 CPU 核心，不再响应任何请求，也不理会正常的停止信号。
