# The time in the chat header counts subagents' work

- **Date:** 2026-12-23
- **Type:** feature
- **Scope:** `web`, `server`, `cli`
- **PR:** [#2468](https://github.com/Prism-Shadow/penguin-harness/pull/2468)

[中文版](2026-12-23-chat-header-time.zh.md)

The elapsed time in a conversation's header now covers the same work as the Tokens beside it, subagents included. It keeps counting while a background subagent works after the reply has ended, counts subagents that run side by side once, and leaves out the time in which nothing runs. Work stopped in the middle of a command counts up to the stop; before, the time fell back to the moment the command was asked for, here, in the row under the reply and in the CLI. When subagents worked on their own, the breakdown behind the "?" in the session details names that time as **Subagents only**. The row under each reply still shows that reply's own time.

Earlier conversations are counted the same way from the timestamps they already have, so one with background subagents shows a longer time than before. Nothing has to be migrated.

`GET /api/sessions/:sessionId/messages` adds the optional `page.prior.work`, the same time for what lies before a history window.
