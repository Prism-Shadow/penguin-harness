# 将 CLI 聊天的会话与界面分开

- **Date:** 2026-12-30
- **Type:** refactor
- **Scope:** `packages/cli`
- **PR:** [#2613](https://github.com/Prism-Shadow/penguin-harness/pull/2613)

[English](2026-12-30-chat-session-apart.md)

`penguin chat` 的对话部分从命令文件移至 `packages/cli/src/chat-session.ts`，包括 Session、各条命令和发往服务器的请求。命令文件保留按键、草稿和显示。聊天的行为不变。
