# A conversation deleted elsewhere always says so

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `session`, `web`

[中文版](2026-12-24-deleted-chat-says-so.zh.md)

When a conversation was deleted in another window while its reply was being written, its page could stay open as "Reply interrupted", as if you could go on in it. The page now always says that the conversation was deleted, and keeps your unsent words, files and queued messages for a new chat.
