# 未发送消息的附件在刷新后恢复

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2518](https://github.com/Prism-Shadow/penguin-harness/pull/2518), [#2338](https://github.com/Prism-Shadow/penguin-harness/pull/2338)

[English](2026-12-22-unsent-attachments-come-back.md)

刷新页面或重启应用后，未发送消息的文字还在，图片和文件却会不声不响地消失。现在它们会随文字一起恢复，已有的对话、新对话和暂存的草稿都一样。

## 细节

- 文件保存在当前浏览器里，不随账户同步，因此其他设备上没有。最多保存 30 天，总共不超过 512 MB，超出时先删除最早的文件。
- 无法恢复的文件会以原名留在消息里，并提示重新添加。
- 消息发送后、移除附件后、删除草稿或对话后，以及退出登录后，这些文件会被删除。
