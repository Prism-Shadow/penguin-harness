# Web App: five unused chat source files removed

- **Date:** 2026-12-14
- **Type:** refactor
- **Scope:** `session`
- **PR:** [#2246](https://github.com/Prism-Shadow/penguin-harness/pull/2246)

[中文版](2026-12-14-remove-dead-chat-files.zh.md)

Five files under `library/session/src/web/chat/` that nothing imported any more are deleted: `body/chat-body.tsx`, `body/session-composer.tsx`, `session/use-chat-session.ts`, `session/use-session-controls.ts` and `session/use-session-sends.ts`. They were an earlier shape of the main conversation's controller and composer wiring, superseded by `session/use-chat-controller.ts` and its `main-chat-*` slices, but still compiled and type-checked, so every change to the composer's props had to keep them building. Nothing the app does changes.
