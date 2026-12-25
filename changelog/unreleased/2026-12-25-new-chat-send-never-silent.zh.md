# 新对话刚打开就发送的消息不再无声地停住

- **Date:** 2026-12-25
- **Type:** fix
- **Scope:** `library/session`, `web`
- **PR:** [#2518](https://github.com/Prism-Shadow/penguin-harness/pull/2518)

[English](2026-12-25-new-chat-send-never-silent.md)

在新对话里，Project 的 Agent 或模型还没读完时，点“发送”或按 Enter 没有任何反应：文字留在输入框里，页面也不说原因。现在消息会先等着，输入框上方写明在等什么，读到后立即发出。修改消息，或改选 Agent 或文件夹，仍会取消这次发送。

## 细节

- 如果读不到 Agent 或模型，文字留在输入框里，页面会说明，并提供“重试”按钮。再次发送也会重新读取。
- 如果模型读到了，但其中没有默认模型，页面会提示缺少默认模型。
