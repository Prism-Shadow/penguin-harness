# Keep the CLI chat's session apart from its screen

- **Date:** 2026-12-30
- **Type:** refactor
- **Scope:** `packages/cli`
- **PR:** [#0](https://github.com/Prism-Shadow/penguin-harness/pull/0)

[中文版](2026-12-30-chat-session-apart.zh.md)

The conversation of `penguin chat` moved out of its command to `packages/cli/src/chat-session.ts`: the Session, the commands and the requests to the server. The command keeps the keys, the drafts and the drawing. The chat behaves as before.
