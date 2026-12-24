# Cleaning up chats keeps the ones used since, and a long delete no longer ends in a false error

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `plugins`, `server`, `web`, `docs`

[中文版](2026-12-24-delete-keeps-used-chats.zh.md)

In Settings › Storage, Clean up old chats and Manage chats no longer delete a selected chat that was used after the list was read, or that is running. It is kept, and the message says how many were. Before, such a chat was stopped and deleted for good. Deleting many chats at once, there or in Archived chats, no longer reports a network error after 20 seconds while the server goes on deleting them.

## Details

- `POST /api/me/archived-sessions/delete` takes `until` beside `sessionIds`. Sessions active after that time, or in use, stay and are named in `kept`. Without `until` it works as before.
- `GET /api/me/storage/sessions` answers with `asOf`, the time the list was read.
- The page waits up to 30 minutes for the answer to a batch delete or unarchive. Every other call keeps the limit of 20 seconds.
