# A conversation the disk refuses is kept, and says so

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `session`, `platform`, `server`, `web`, `docs`

[中文版](2026-12-23-unsaved-conversation.zh.md)

With the disk full, or the data folder not writable, a conversation went on and looked finished, but its messages were never written. Only the server's stderr said so, and after a reload they were gone. PenguinHarness now keeps them in memory and writes them as soon as the disk takes them again. Until then, a line above the message box says that the conversation isn't being saved and why, and closing or reloading the page asks first.

## Details

- The Trace writer holds a refused record and every record after it, and tries again in order: with the next write, and every three seconds. A record cut short continues where it stopped, so its line ends up whole.
- A Session with unwritten records stays loaded: neither the idle timeout nor a change of credentials replaces it. Its page reads the history again once everything is written.
- A subagent that has finished goes on being saved in the same way. It can be continued once its Trace is written.
- Records still held when the server ends are lost. It makes one last attempt as it shuts down, and stderr says how many records were not written.
- A compaction in this state reads the held records from memory, so its hand-off note is complete.
- API: `SessionInfo.unsaved` carries the reason (`disk_full`, `no_permission`, `other`) and the time, and the user channel has a new event, `session_unsaved`.
- Core: `Session.unsavedTrace()` and `Session.onUnsavedTrace()` are new. `Writer.write` no longer rejects when the disk refuses a record.
