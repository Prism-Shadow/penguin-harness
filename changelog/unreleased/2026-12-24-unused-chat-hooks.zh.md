# Web App：删除对话页六个已无引用的 hook

- **Date:** 2026-12-24
- **Type:** refactor
- **Scope:** `session`

[English](2026-12-24-unused-chat-hooks.md)

删除 `library/session/src/web/chat/session/` 下六个已无任何引用的文件：`stream-context.ts`、`use-agent-config.ts`、`use-model-switches.ts`、`use-panel-requests.ts`、`use-project-models.ts` 与 `use-session-processes.ts`。它们的工作由 `use-agent-settings.ts`、`main-chat-actions.tsx`、`main-chat-controls.tsx`、`main-chat-routing.tsx` 与 `main-chat-lifecycle.tsx` 完成。应用行为没有任何变化。
