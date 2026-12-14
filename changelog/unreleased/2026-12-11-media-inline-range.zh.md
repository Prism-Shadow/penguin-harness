# Workspace 文件：音视频内联时按字节范围流式返回

- **Date:** 2026-12-11
- **Type:** feature
- **Scope:** `workspace`, `server`
- **PR:** [#2186](https://github.com/Prism-Shadow/penguin-harness/pull/2186)

[English](2026-12-11-media-inline-range.md)

文件内容端点对音视频文件的内联应答（不带 `download=1`）现在与下载走同一条路径：从打开的文件句柄流式读出、不设大小上限，带真实媒体类型、`Content-Length` 与 `Accept-Ranges: bytes`，单段 `Range` 答 `206`，因此预览里的播放器能在长录屏里拖动进度条，经代理访问的机器上也一样。其余内联读取不变：仍整读、上限 50 MB、不认 Range。
