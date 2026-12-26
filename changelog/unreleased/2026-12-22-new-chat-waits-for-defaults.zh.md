# 新对话会等待 Project 的默认值

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `session`, `web`, `docs`
- **PR:** [#2333](https://github.com/Prism-Shadow/penguin-harness/pull/2333)

[English](2026-12-22-new-chat-waits-for-defaults.md)

读取新对话默认值太慢或失败时，新对话页曾当作 Project 没有默认值。即使 Project 要求每次工具调用前询问、并设了默认 Workspace，第一条消息也会以 `allow-all` 在临时 Workspace 里运行。现在页面会等默认值读到后再发送。

## 细节

- 默认值读到之前发送的消息留在输入框里，读到后自动发出。编辑这条消息，或去另选 Agent 或文件夹，会取消发送。
- 读取失败会再试最多三次；仍然失败时，页面会说明并提供重试。
- 在默认值到达之前离开页面，下次打开时不再沿用临时 Workspace。
