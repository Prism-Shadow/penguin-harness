# 在 Agent 刚结束时发送的消息不再一直等待

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `library/platform`
- **PR:** [#2381](https://github.com/Prism-Shadow/penguin-harness/pull/2381)

[English](2026-12-22-queued-message-race.md)

Agent 工作期间，打开输入框开关（例如计划模式）发送的消息，要等该开关的钩子作答之后才进入队列。如果运行恰好在这段时间结束，消息会一直留在空闲对话的队列里，后台任务的完成通知也排在它后面等待。现在这条消息会立即开始；用打断方式发送的消息同样如此。
