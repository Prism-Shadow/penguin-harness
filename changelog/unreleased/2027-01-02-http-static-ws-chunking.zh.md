# 统一 HTTP 静态文件服务、新增 WebSocket 响应分片并加固插件准入校验

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/http`, `library/plugin`, `library/session`, `packages/server`, `packages/web`
- **PR:** [#2093](https://github.com/Prism-Shadow/penguin-harness/pull/2093)

[English](2027-01-02-http-static-ws-chunking.md)

将静态文件响应统一收敛至 `@prismshadow/penguin-library-http/static-files`（基于 `@hono/node-server/serve-static` 与 `hono/utils/mime` 提供 `serveFile`、`mimeTypeFor`、`diskFileEtag`、`bufferEtag`），改用 `hono/compress` 替代自研 JSON 与静态压缩，并为支持字节范围下载的 Workspace 文件流标记 `no-transform`。

在 API WebSocket 传输边界新增单层响应分片（`x-chunk: 1`、16 KiB `ResponseChunkFrame`），支持发送队列背压、停滞超时（`504`）、流中断错误帧（`502`）与二进制响应预检拒收（`415`）。

将 `user:*` 用户广播频道的回放环形缓冲收紧至 64 条 / 64 KiB，并在插件目录检查与 zip 上传解析阶段拒绝符号链接与特殊文件。
