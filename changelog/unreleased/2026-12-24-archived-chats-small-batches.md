# Deleting many archived chats no longer ends in a false error

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `setting`, `session`, `server`, `docs`

[中文版](2026-12-24-archived-chats-small-batches.zh.md)

Settings › Storage & backup › Archived chats sent all chosen chats, or a whole group, in one delete request. When that took longer than 20 seconds, the page reported an error while the server went on deleting. The page now asks for ten chats at a time. The dialog counts them and has a **Stop** button; what was not reached stays chosen, and a delete that breaks off says how many went and how many are left. `POST /api/me/archived-sessions/delete` takes a `limit` in its `filter` for this and answers `more: true` while some are left.
