# Deleting chats keeps the ones used meanwhile

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `plugins`, `server`, `session`, `web`, `docs`
- **PR:** [#2522](https://github.com/Prism-Shadow/penguin-harness/pull/2522), [#2480](https://github.com/Prism-Shadow/penguin-harness/pull/2480)

[中文版](2026-12-24-delete-keeps-used-chats.zh.md)

**Clean up old chats** and **Manage chats** in Settings › Storage, and **Archived chats**, no longer delete a chat that was used, archived or unarchived since the page read it. It stays, and the message says how many did. Before, it was stopped and deleted for good. A chat that was running something already is still deleted; the question says that this will be stopped first. Deleting many chats at once no longer reports an error after 20 or 30 seconds while the deleting goes on.

## Details

- `POST /api/me/archived-sessions/delete` takes `until` beside `sessionIds`: Sessions used, archived or unarchived after that time stay and are not counted in `done`. Its filter takes a `limit`; `more: true` in the answer says that there is more to delete. Without them it works as before.
- A Session counts as used from the moment a message to it is accepted. A message to a subagent counts for its conversation.
- `GET /api/me/storage/sessions` answers with `asOf`, the time the list was read.
