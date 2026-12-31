# A Session waits for its first Trace record before it goes on

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `core`, `platform`

[中文版](2026-12-29-whole-trace-first.zh.md)

When the disk was full from the first record on, a Session looked as if it had no Trace. Continuing it could begin a second conversation under the same id. It is now refused with a message that says why, until the disk takes the records.
