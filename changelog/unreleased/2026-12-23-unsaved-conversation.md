# A conversation the disk refuses is kept, and says so

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `agent`, `trace`, `session`, `platform`, `http`, `server`, `web`, `ui`, `docs`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2343](https://github.com/Prism-Shadow/penguin-harness/pull/2343)

[中文版](2026-12-23-unsaved-conversation.zh.md)

With the disk full, or the data folder not writable, a conversation went on and looked finished, but its messages were never written. Only the server's stderr said so, and after a reload they were gone. PenguinHarness now writes what fits, keeps the rest in memory, and saves it once there is room again. Until then, a line above the message box says that part of the conversation isn't saved and why, and closing or reloading the page asks first.

## Details

- The Trace writer holds a refused record with its place in the file. Later records are still written at once when they fit, behind a short `record_unsaved` event in the place of the missing one. Only behind a missing `session_meta`, which a file cannot be continued without, are they held too. That event is left out when less than 64 KB are free. Every three seconds it brings the missing ones in: at the end of the file, or, when something was written after them, through a copy that has them in their places and replaces the file. A copy that failed is made again after five times as long as it took, 15 seconds at the most. It leaves 4 MB free on the disk. A record cut short is taken out of the file again.
- A file that cannot be written holds back no other, and a removed date folder is made again with the next record.
- A Session with unwritten records stays loaded: neither the idle timeout nor a change of credentials replaces it. An open page reads everything it shows again whenever missing records come in, and puts them in their places. What you are reading stays where it is, and a tool call that waits for your approval goes on waiting there. "Fork chat from here" ends at the reply you chose, before and after that. A fork made before that lacks the missing part, and a line at that place says so.
- Conversations still open when the disk is full, a chat that has just begun included. Each read first writes to the index what it found in the files. When that write failed, a conversation did not load, or all conversations of the Agent were missing from the list. What the disk refuses is now kept in memory and written later.
- A subagent that has finished goes on being saved in the same way, and the conversation that started it says so. It can be continued once its Trace is written. A subagent that began while the database had no room is registered, and gets its title, as soon as there is some.
- Deleting a conversation or an Agent also drops what is still in memory.
- Records still held when the server ends are lost, and also when an update's new version can't take over the running conversations and stops them. There is one last attempt in both cases, and stderr says how many records were not written. The line above the message box asks to keep PenguinHarness running until then.
- A compaction in this state reads the held records from memory, so its hand-off note is complete and in order.
- A request that fails because the disk is full says so, on the page and as a 507 `disk_full`. "Fork chat from here" is one of them; it leaves nothing of the fork behind.
- API: `SessionInfo.unsaved` carries the reason (`disk_full`, `no_permission`, `other`) and the time, and the user channel has a new event, `session_unsaved`. `resync_required` has `filled: true` when missing records were written, and `/fork` takes the reply's time as `atMs`, so that it never cuts at another reply.
- Core: `Session.unsavedTrace()` and `Session.onUnsavedTrace()` are new. `Writer.write` no longer rejects when the disk refuses a record.
