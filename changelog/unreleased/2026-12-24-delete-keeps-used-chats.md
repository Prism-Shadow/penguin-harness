# Deleting chats keeps the ones used since you ticked them, and a long delete no longer ends in a false error

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `plugins`, `server`, `session`, `machine`, `web`, `docs`
- **PR:** [#2522](https://github.com/Prism-Shadow/penguin-harness/pull/2522), [#2480](https://github.com/Prism-Shadow/penguin-harness/pull/2480)

[中文版](2026-12-24-delete-keeps-used-chats.zh.md)

Clean up old chats and Manage chats in Settings › Storage, and Archived chats, no longer delete a ticked chat that was used, archived or unarchived after you ticked it, or that is in use. It is kept, whatever the page has read since: the list unticks it, and the message says how many stayed. Before, such a chat was stopped and deleted for good. Deleting many chats at once, on this server or on a connected machine, no longer reports an error after 20 or 30 seconds while the deleting goes on. When the connection breaks during a delete, the message says that some chats may be gone and that deleting may go on.

## Details

- `POST /api/me/archived-sessions/delete` takes `until` beside `sessionIds`. Sessions active, archived or unarchived after that time, or in use, stay and are named in `kept`. Without `until` it works as before. With `evenInUse: true` beside `until`, which the Delete button on a running chat's own row sends, a running Session is stopped and deleted, and only one archived or unarchived since stays.
- A Session counts as in use from the moment a message to it is accepted, also while it is still being loaded.
- A message to a subagent counts as activity of its conversation, which moves up in the lists by last activity. A delete keeps a Session while a subagent below it is in use or was used since.
- A Session another request is deleting counts as done once it is gone.
- A delete by filter with `until` also leaves alone what is used or unarchived while it goes on.
- `GET /api/me/storage/sessions` answers with `asOf`, the time the list was read. From a server without it, the page deletes nothing and says why.
- The page, and the server that asks a connected machine, wait up to 30 minutes for the answer to a batch delete or unarchive. Every other call keeps its limit.
