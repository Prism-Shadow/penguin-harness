# 实时流以链接下发对话中的图片

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `server`, `session`, `trace`, `web`, `docs`
- **PR:** [#2230](https://github.com/Prism-Shadow/penguin-harness/pull/2230)
- **Issue:** [#2198](https://github.com/Prism-Shadow/penguin-harness/issues/2198)

[English](2026-12-14-stream-image-links.md)

在已打开的对话里，服务端把用户发出的每张照片按原尺寸从同一条连接回传，回复连同这次发送本身的应答都排在这些帧之后。在 1 Mbps 链路上，发出 1、3、9 张照片后，回复分别在 8.7、27、80 秒后才出现，发送还可能超时。现在 Web App 的 Session 流把每张图片写成链接，页面像加载对话中其他图片一样加载它。

## 细节

- **`GET /api/sessions/:sessionId/stream` 上的图片改为链接。** 用户 `image_url` 中、以及工具输出（流式或完整）`images` 中的 PNG、JPEG、GIF 或 WebP `data:` URL，写作 `/api/sessions/<sessionId>/stream-image/<sha256>`，即该 data URL 的 SHA-256（十六进制）。HTTP 与 API socket 一样。通道缓冲、Trace、`/amsp` 流、Agent API 和进程内的读取方仍拿到图片字节。历史读取不变。
- **由 `GET /api/sessions/:sessionId/stream-image/:digest` 返回图片。** 访问权限与 `/stream` 相同。应答带图片类型、`nosniff` 与不可变的私有缓存。每个 Session 的通道在内存中保留至多 16 MiB 链接过的图片，最早存入的先放掉。对已放掉的图片，路由按记录的时间戳从该记录的 Trace 读取，子 Agent 的图片读子 Agent 自己的 Trace。其余情况返回 404 `stream_image_not_found`，例如不支持图片的模型存放在 scratchpad 中的输入图片。链接随通道失效，从那之前续接流的页面会被告知重新同步，并从历史重建。
- **Web App 每张图只画一次。** 发出的照片和工具截图都从 Session 所在的机器读取，与历史引用一样。重叠去重把流上的链接、历史页的引用和内联字节视为同一张图。
- **CLI。** `penguin session log -f --json` 跟随的是同一条流，实时记录因此带链接。终端照旧只为图片打印占位。
- 服务端 API 文档描述了链接与新路由，CLI 文档说明了 `session log -f --json` 为图片打印什么。
