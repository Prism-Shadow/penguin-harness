# 将对话记录的归并逻辑移至会话库

- **Date:** 2026-12-30
- **Type:** refactor
- **Scope:** `library/session`, `packages/web`
- **PR:** [#2599](https://github.com/Prism-Shadow/penguin-harness/pull/2599), [#2613](https://github.com/Prism-Shadow/penguin-harness/pull/2613)

[English](2026-12-30-shared-transcript-reducer.md)

把对话记录整理成聊天中的消息、工具调用和统计信息的代码，连同其测试，从 Web App 移至 `library/session/src/transcript`。该包以 `@prismshadow/penguin-library-session/transcript/…` 导出这部分代码。聊天的行为不变。
