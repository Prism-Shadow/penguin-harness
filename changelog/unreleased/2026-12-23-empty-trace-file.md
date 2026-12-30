# A conversation survives a Trace file without a record

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `trace`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2439](https://github.com/Prism-Shadow/penguin-harness/pull/2439)

[中文版](2026-12-23-empty-trace-file.zh.md)

A server that ended between creating a Trace file and writing its first record left the conversation unusable: every message was refused with 409 `session_unrecoverable`. Such a file is now passed over.

## Details

- The conversation goes on from the Trace file before it. Without one, it starts afresh under the same id, in the file that was left.
- The same holds for a file whose first line was cut off.
- When the first record could not be written and the server went on, on a full disk for example, it is written with the next one. The conversation used to answer until the next restart and was refused from then on.
- The Task that was open is now closed in the last Trace file it wrote to. The server used to write its end into the empty file, which then looked as if the conversation went on there.
- Conversations with such an empty or cut-off file work again, also when a Task's end is already in it. So does one whose first record was lost to a full disk before this version: the messages behind it are still shown, and the Agent goes on from what stands before them.
