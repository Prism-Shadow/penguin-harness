# Web App: three more unused chat source files removed

- **Date:** 2026-12-24
- **Type:** refactor
- **Scope:** `session`

[中文版](2026-12-24-unused-route-hooks.zh.md)

Three files under `library/session/src/web/chat/session/` that only named each other are deleted: `use-chat-inputs.ts`, `use-routed-session.ts` and `use-session-lifecycle.ts`. The chat page takes its inputs, its route and its lifecycle from `main-chat-inputs.tsx`, `main-chat-routing.tsx` and `main-chat-lifecycle.tsx`. The older files still had to compile, so a change to the conversation list had to be made in both. Nothing the app does changes.
