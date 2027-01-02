# 统一 HTTP 静态文件服务、新增 WebSocket 响应分片并加固插件准入校验

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/http`, `library/workspace`, `library/workbench`, `library/plugin`, `library/session`, `packages/server`, `packages/web`, `packages/docs`
- **PR:** [#2093](https://github.com/Prism-Shadow/penguin-harness/pull/2093)

[English](2027-01-02-http-static-ws-chunking.md)

将自研静态文件响应、ETag 生成、`If-None-Match` 解析与字节范围解析（删除 `library/workspace/src/byte-range.ts`）统一替换为 `@remix-run/response/file`、`@remix-run/headers` 与 `etag`，收敛到 `@prismshadow/penguin-library-http/static-files`（单句柄磁盘流防 TOCTOU、弱 ETag 与 `hono/compress` 对齐、支持 `If-Range` 与 `HEAD` 长度一致）；用 `hono/compress` 替代自研压缩并为 Workspace 字节范围流标记 `no-transform`，同时移除 Harness Map 的外部依赖硬上限，改为仅统计上报与追踪。

在 API WebSocket 传输边界新增有界单层响应分片（`x-chunk: 1`、16 KiB `ResponseChunkFrame`、16M 字符总上限），支持发送队列背压、停滞超时（`504`）、流中断错误帧（`502`）、超限拒收（`413`）与二进制响应预检拒收（`415`）。

将 `user:*` 用户广播频道回放缓冲收紧至 64 条 / 64 KiB 并在 `resync_required` 时同步失效 workbench/应用列表，同时在插件目录检查与 zip 上传解析阶段拒绝符号链接与特殊文件。
