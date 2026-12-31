# Web App: nine unused source files of the chat page removed

- **Date:** 2026-12-24
- **Type:** refactor
- **Scope:** `session`

[中文版](2026-12-24-unused-chat-hooks.zh.md)

Nine files under `library/session/src/web/chat/session/` that nothing imported, or that only named each other, are deleted: `stream-context.ts`, `use-agent-config.ts`, `use-model-switches.ts`, `use-panel-requests.ts`, `use-project-models.ts`, `use-session-processes.ts`, `use-chat-inputs.ts`, `use-routed-session.ts` and `use-session-lifecycle.ts`. Nothing the app does changes.
