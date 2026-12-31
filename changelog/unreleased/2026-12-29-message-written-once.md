# A message with a large picture is taken sooner

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `session`, `platform`

[中文版](2026-12-29-message-written-once.zh.md)

A message is on disk before the server says it has it. One that starts a run at once was written twice, its pictures included. Now it is written once.

## Details

- Steering that the Agent received while the disk was full no longer comes back to the message box after the server ended.
