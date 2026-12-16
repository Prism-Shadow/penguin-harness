# 输入图片存放在 Session scratchpad，Trace 只记引用

- **Date:** 2026-12-10
- **Type:** feature
- **Scope:** `core`, `amsp`, `trace`, `server`, `web`, `cli`, `docs`
- **PR:** [#2134](https://github.com/Prism-Shadow/penguin-harness/pull/2134)
- **Issue:** [#2104](https://github.com/Prism-Shadow/penguin-harness/issues/2104)

[English](2026-12-10-trace-image-paths.md)

随消息发送的每张图片，不论模型是否支持图片输入，都写入 Session scratchpad（`upload-<8hex>.<ext>`），并在用户文本末尾以 `[attached image: <路径>]` 行注明。此前只有不支持图片输入的模型这样处理。Agent 现在可以按路径找到图片：用 `read_file` 再看一次、裁剪，或交给子 Agent。

支持图片的模型另外保留图片记录，紧跟在注明它的文本之后。记录的 `image_url` 改为 `penguin-file:<文件名>`，指本 Session scratchpad 中的文件，不再是 base64 `data:` URL。`GenerativeModel` 在组装请求时读取并编码该文件（新增 `GenerativeModelConfig.scratchpadDir`），结果按文件（路径、mtime 与大小）缓存，因此发出图片的那一轮、此后每一轮以及恢复后的 Session 发出的字节完全相同。文件已被删除时，请求中换成一行说明图片不可用，运行继续。一张截图在 Trace 中的记录由数 MB 变为几十个字节。

读取方：

- `GET …/sessions/:id/trace-image` 从该 Session 的 scratchpad 读取被引用的图片，仅当文件确在该目录内（不允许路径穿越，不允许经软链接越出）且字节为 PNG、JPEG、GIF 或 WebP 时应答，否则返回 404 `trace_image_not_found`。分窗历史页像对内联图片一样引用这些记录；Web App 自己的全量读取原样携带引用。
- `penguin-file:` 引用不会离开 Agent API：其全量历史读取、`live` 以及流上的每一帧（run 流、Session 流，以及 cookie 入口的 `GET /api/sessions/:id/amsp`）都改为携带所在入口前缀下的 `…/sessions/:id/trace-image?name=<文件名>`。路由的这一新形式按文件名返回图片，校验规则不变。AMSP 的 `SessionReader` 与 Web App 的流模型把字节、引用与路由地址视为同一张图片。
- 对话页按路径行画出图片，即使图片记录随后跟着，也只画一次。Trace 面板从 Session 的 scratchpad 加载被引用的图片。
- 机器上的会话：中心服务端的 Trace 副本只有引用，被引用的图片转发到该机器读取。
- CLI 以路径行显示这类图片，与附件文件的显示方式一致；`[image]` 只用于没有路径行注明的图片，例如旧 Trace 中的图片。

图片的字节与文件一起计入单条消息的附件合计上限，任务的 `input` 与插话消息都是如此。单张图片 20MB 的上限不变。

旧 Trace 中的内联图片照常显示、照常发送，见[向后兼容](2026-12-10-backward-compatibility.zh.md)。
