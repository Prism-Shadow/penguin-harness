# Move the transcript's reducer to the session library

- **Date:** 2026-12-30
- **Type:** refactor
- **Scope:** `library/session`, `packages/web`
- **PR:** [#2599](https://github.com/Prism-Shadow/penguin-harness/pull/2599), [#2613](https://github.com/Prism-Shadow/penguin-harness/pull/2613)

[中文版](2026-12-30-shared-transcript-reducer.zh.md)

The code that turns a conversation's records into the messages, tool calls and statistics of the chat moved from the Web App to `library/session/src/transcript`, with its tests. The package exports it under `@prismshadow/penguin-library-session/transcript/…`. The chat behaves as before.
