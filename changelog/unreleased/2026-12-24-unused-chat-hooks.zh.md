# Web App：删除对话页九个已无引用的源文件

- **Date:** 2026-12-24
- **Type:** refactor
- **Scope:** `session`

[English](2026-12-24-unused-chat-hooks.md)

删除 `library/session/src/web/chat/session/` 下九个已无任何引用、或只互相引用的文件：`stream-context.ts`、`use-agent-config.ts`、`use-model-switches.ts`、`use-panel-requests.ts`、`use-project-models.ts`、`use-session-processes.ts`、`use-chat-inputs.ts`、`use-routed-session.ts` 与 `use-session-lifecycle.ts`。应用行为没有任何变化。
