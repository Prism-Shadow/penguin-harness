# Web App：删除五个已无引用的对话源文件

- **Date:** 2026-12-14
- **Type:** refactor
- **Scope:** `session`
- **PR:** [#2246](https://github.com/Prism-Shadow/penguin-harness/pull/2246)

[English](2026-12-14-remove-dead-chat-files.md)

删除 `library/session/src/web/chat/` 下五个已无任何引用的文件：`body/chat-body.tsx`、`body/session-composer.tsx`、`session/use-chat-session.ts`、`session/use-session-controls.ts` 与 `session/use-session-sends.ts`。它们是主对话控制器与输入区接线的旧形态，已由 `session/use-chat-controller.ts` 及其 `main-chat-*` 分片取代，却仍参与编译与类型检查，输入区每次改属性都得让它们继续通过。应用行为没有任何变化。
