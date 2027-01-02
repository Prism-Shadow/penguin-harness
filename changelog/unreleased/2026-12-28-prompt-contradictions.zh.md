# 默认提示词删去一条自相矛盾的规则和两条框架偏好

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2578](https://github.com/Prism-Shadow/penguin-harness/pull/2578)

[English](2026-12-28-prompt-contradictions.md)

默认系统提示词不再禁止用户自己要求的操作，也不再替用户选择 Web 框架。

## 细节

- 删去 "Destructive operations are forbidden."（禁止破坏性操作）：它与删除构建目录这类明确的请求相矛盾。对难以撤销或越出本机的操作，Agent 须先取得用户同意，这条规则不变；不结束并非自己启动的进程，这条规则也不变。
- 删去 "Use established frameworks and their scaffolding CLIs instead of building your own."（使用成熟框架及其脚手架）和 "Prefer React for web frontends"（Web 前端优先 React）。Agent 交付前仍会启动 Web 前端并取回一个页面。
- 现有 Agent 经设置里的内核更新获得新的提示词。
