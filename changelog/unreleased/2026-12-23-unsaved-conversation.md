# A conversation the disk refuses is kept, and says so

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `agent`, `trace`, `session`, `platform`, `http`, `server`, `web`, `ui`, `docs`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2343](https://github.com/Prism-Shadow/penguin-harness/pull/2343)

[中文版](2026-12-23-unsaved-conversation.zh.md)

With the disk full, or the data folder not writable, a conversation went on and looked finished, but its messages were never written, and after a reload they were gone. PenguinHarness now keeps them in memory and saves them, in order, once it can. Until then, a line above the message box says that part of the conversation isn't saved and why, and closing or reloading the page asks first.

## Details

- After the first refused record the Trace writer holds every later one too, and tries again every three seconds. It cuts off a record that was only half written.
- A Session with unwritten records stays loaded, and a reload shows them. A compaction reads them from memory. What a finished subagent still holds goes on being saved; it can be continued once its Trace is written. A subagent that began while the database had no room is listed, and gets its title, as soon as there is some.
- Conversations still open and are still listed when the disk is full: what the history index can't write is kept in memory until the next start.
- Records still held when the server ends are lost, after one last attempt.
- A request that fails because the disk is full says so, on the page and as a 507 `disk_full`.
- API: `SessionInfo.unsaved` carries the reason (`disk_full`, `no_permission`, `other`) and the time, and the user channel has a new event, `session_unsaved`.
- Core: `Session.unsavedTrace()` and `Session.onUnsavedTrace()` are new. `Writer.write` no longer rejects when the disk refuses a record.
