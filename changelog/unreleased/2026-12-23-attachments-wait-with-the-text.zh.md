# 切换到其他对话时，未发送的附件不再丢失

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `library/session`
- **PR:** [#2518](https://github.com/Prism-Shadow/penguin-harness/pull/2518), [#2386](https://github.com/Prism-Shadow/penguin-harness/pull/2386)

[English](2026-12-23-attachments-wait-with-the-text.md)

以前在一个对话里添加文件，切到另一个对话再切回来，输入框里的文字还在，文件却不声不响地没了。现在附件会和未发送的文字一起保留：文件、图片和音频片段都在，还在上传的会继续传，上传失败的仍可重试。

## 细节

- 一个对话中仍在进行的上传，不会耽误其他对话的上传。
- 等待满一天的附件会在打开该对话或发送消息时重新上传，因为服务端会在一天后清理未使用的上传。
- 在本窗口或其他窗口删除对话时，其中待发送的附件会一并清除。
