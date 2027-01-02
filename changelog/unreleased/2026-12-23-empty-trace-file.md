# A conversation survives a Trace file without a record

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `trace`
- **PR:** [#2523](https://github.com/Prism-Shadow/penguin-harness/pull/2523), [#2439](https://github.com/Prism-Shadow/penguin-harness/pull/2439)

[中文版](2026-12-23-empty-trace-file.zh.md)

A server that ended between creating a Trace file and writing its first record left the conversation unusable: every message was refused with 409 `session_unrecoverable`. Such a file, or one whose first line was cut off, is now passed over: the conversation goes on from the file before it or, without one, starts afresh under the same id. Conversations that already have such a file work again. The Task that was open is closed in the last Trace file it wrote to.
