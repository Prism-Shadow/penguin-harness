# A conversation the disk refuses is kept, and says so

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `agent`, `trace`, `session`, `platform`, `server`, `web`, `docs`

[中文版](2026-12-23-unsaved-conversation.zh.md)

With the disk full, or the data folder not writable, a conversation went on and looked finished, but its messages were never written. Only the server's stderr said so, and after a reload they were gone. PenguinHarness now writes what fits, keeps the rest in memory, and saves it once there is room again. Until then, a line above the message box says that part of the conversation isn't saved and why, and closing or reloading the page asks first.

## Details

- The Trace writer holds a refused record with its place in the file. Later records are still written at once when they fit. Every three seconds it brings the missing ones in: at the end of the file, or, when something was written after them, through a copy that has them in their places and replaces the file. It leaves 4 MB free on the disk. A record cut short is taken out of the file again.
- A file that cannot be written holds back no other, and a removed date folder is made again with the next record.
- A Session with unwritten records stays loaded: neither the idle timeout nor a change of credentials replaces it. Its page reads the history again whenever missing records come in.
- A subagent that has finished goes on being saved in the same way, and the conversation that started it says so. It can be continued once its Trace is written.
- Deleting a conversation or an Agent also drops what is still in memory.
- Records still held when the server ends are lost. It makes one last attempt as it shuts down, and stderr says how many records were not written.
- A compaction in this state reads the held records from memory, so its hand-off note is complete and in order.
- API: `SessionInfo.unsaved` carries the reason (`disk_full`, `no_permission`, `other`) and the time, and the user channel has a new event, `session_unsaved`.
- Core: `Session.unsavedTrace()` and `Session.onUnsavedTrace()` are new. `Writer.write` no longer rejects when the disk refuses a record.
