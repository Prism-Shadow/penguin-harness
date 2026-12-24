# 切换对话时保留未发送的附件

- **Date:** 2026-12-16
- **Type:** fix
- **Scope:** `web`, `library/session`
- **PR:** [#2278](https://github.com/Prism-Shadow/penguin-harness/pull/2278)
- **Issue:** [#2145](https://github.com/Prism-Shadow/penguin-harness/issues/2145)

[English](2026-12-16-session-attachments.md)

修复了切换对话或全屏打开工作台时，输入框中未发送的文件和图片会丢失的问题。对话隐藏后，正在上传的附件会继续上传。
