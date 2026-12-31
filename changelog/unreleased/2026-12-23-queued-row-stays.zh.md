# 等待发送的消息在进入对话之前一直可见

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `session`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2450](https://github.com/Prism-Shadow/penguin-harness/pull/2450)

[English](2026-12-23-queued-row-stays.md)

等待中的消息发出时（点了**打断**，或上一条回复结束），会先从输入框上方的列表里消失，之后才出现在对话中。中间最长有半秒哪里都看不到它，工具服务器正在连接时更久。现在这一行会留到消息进入对话为止。

## 细节

- 消息已经在发出时，这一行还在，但不能再撤回。
- 打断回复的插话从「排队中」变成「正在打断」只有一步。
