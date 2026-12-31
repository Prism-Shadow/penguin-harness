# 刚发出的消息不再显示两次

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2518](https://github.com/Prism-Shadow/penguin-harness/pull/2518), [#2390](https://github.com/Prism-Shadow/penguin-harness/pull/2390)

[English](2026-12-23-message-drawn-once.md)

电脑繁忙时，新对话的第一条消息可能在对话里显示两次，重新加载页面后才恢复正常。Agent 只收到了一次。

## 细节

- 服务器先保存消息，再通知页面。如果页面恰好在这之间读取了对话，就会先从对话记录里显示这条消息，收到通知后又显示一次。现在页面会把收到的内容与已读取的记录逐条比对，无论通知以什么顺序到达。
- 运行中的回答里的其他内容（如工具调用）也是如此。
