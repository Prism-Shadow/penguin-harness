# Web App: five unused hooks of the chat page removed

- **Date:** 2026-12-24
- **Type:** refactor
- **Scope:** `session`

[中文版](2026-12-24-unused-chat-hooks.zh.md)

Five files under `library/session/src/web/chat/session/` that nothing imported are deleted: `stream-context.ts`, `use-model-switches.ts`, `use-panel-requests.ts`, `use-project-models.ts` and `use-session-processes.ts`. Their work is done in `main-chat-actions.tsx`, `main-chat-controls.tsx`, `main-chat-routing.tsx` and `main-chat-lifecycle.tsx`. Nothing the app does changes.
