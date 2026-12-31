# 刚发出的消息不再显示两次

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2518](https://github.com/Prism-Shadow/penguin-harness/pull/2518), [#2390](https://github.com/Prism-Shadow/penguin-harness/pull/2390)

[English](2026-12-23-message-drawn-once.md)

电脑繁忙时，新对话的第一条消息可能在对话里显示两次，重新加载页面后才恢复正常。Agent 只收到了一次。现在服务器通知页面时，页面会认出已经读取过的内容，工具调用和回答也一样。
