# 新对话的第一条消息会等待 Agent

- **Date:** 2027-01-01
- **Type:** fix
- **Scope:** `session`, `web`
- **PR:** [#2631](https://github.com/Prism-Shadow/penguin-harness/pull/2631)

[English](2027-01-01-first-message-waits-for-agent.md)

在新对话页，Agent 列表还没加载完时发送的消息会被悄悄丢掉：文字留在输入框里，对话没有开始，之后也不会再发送。现在这条消息会先保留，等 Agent 确定后自动发出。

## 细节

- 页面显示的提示与等待 Project 新对话默认值时相同。
- 编辑这条消息，或去另选 Agent 或文件夹，会取消发送。
