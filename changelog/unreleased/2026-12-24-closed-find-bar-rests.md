# A closed find bar no longer slows a switch of conversations

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `web`

[中文版](2026-12-24-closed-find-bar-rests.zh.md)

Whenever a conversation came on screen or left it, the find bar was drawn again even while it was closed, in the same frame that showed the conversation. Now only an open find bar follows the conversations' headers.
