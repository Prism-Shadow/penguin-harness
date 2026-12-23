# A chat that comes in no longer draws the whole sidebar again

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `web`

[中文版](2026-12-23-list-draws-what-changed.zh.md)

When a chat was started in another window or by `penguin chat`, the sidebar drew every chat in it once more, and with many chats the window stood still for a moment. Now only the chats that changed are drawn. What the server says in quick succession, for example that a chat runs and what it is called, is drawn once, not once for each message. The notification about a finished run comes even if the run took no longer than an instant.
