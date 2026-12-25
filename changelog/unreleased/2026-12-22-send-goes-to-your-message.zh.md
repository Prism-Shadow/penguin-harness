# 发送后自动回到自己的消息

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2518](https://github.com/Prism-Shadow/penguin-harness/pull/2518), [#2339](https://github.com/Prism-Shadow/penguin-harness/pull/2339)

[English](2026-12-22-send-goes-to-your-message.md)

在对话里向上翻看时发送消息，页面以前停在原处，既看不到刚发的消息，也看不到回答。现在页面会一次滚动到这条消息，并跟随回答。

## 细节

- 随时可以向上滚动，不论是正在向下滚动还是回答正在输出，页面都会停在你滚到的位置。
- 引导、排队的消息和发给子 Agent 的消息也一样。
- 发送失败的消息、从其他窗口发送的消息和定时任务发送的消息不会移动页面。
