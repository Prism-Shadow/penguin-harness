# A conversation survives a Trace file without a record

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`

[中文版](2026-12-23-empty-trace-file.zh.md)

A server that ended between creating a Trace file and writing its first record left the conversation unusable: every message was refused with 409 `session_unrecoverable`. Such a file is now passed over.

## Details

- The conversation goes on from the Trace file before it. Without one, it starts afresh under the same id, in the file that was left. A subagent's own conversation can't start afresh and is still refused then.
- The same holds for a file whose first line was cut off, and for one that lacks its `session_meta` because a full disk refused it until the server ended. Messages saved behind that gap are still shown, and the conversation goes on from before them.
- Conversations that are already in this state work again, also those in which another version of the server has since closed the open Task in the empty file.
