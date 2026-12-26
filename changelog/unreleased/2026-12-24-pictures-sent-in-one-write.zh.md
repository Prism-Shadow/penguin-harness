# 带大图片的消息更快被接收

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `session`, `platform`

[English](2026-12-24-pictures-sent-in-one-write.md)

服务器会先把消息写入磁盘，再告知已收到。立即开始运行的消息以前会连同图片写入两次，现在只写一次。
