# 新对话刚打开就发送的消息不再无声地停住

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `library/session`, `web`
- **PR:** [#2518](https://github.com/Prism-Shadow/penguin-harness/pull/2518)

[English](2026-12-25-new-chat-send-never-silent.md)

在新对话里，Project 的 Agent 或模型还没读完时，点“发送”或按 Enter 没有任何反应。现在消息会先等着，输入框上方写明在等什么，读到后立即发出。如果读不到，文字留在输入框里，页面会说明并提供“重试”按钮；如果其中没有默认模型，页面也会提示。
