# A conversation's history says which named files exist

- **Date:** 2026-12-29
- **Type:** feature
- **Scope:** `trace`, `machine`, `server`

[中文版](2026-12-29-history-names-files.zh.md)

A page of history now carries which of the files its replies name exist in the Workspace. A client can draw their cards together with the messages, without a second request. This also holds for a conversation on a connected machine.

## Details

- `namedFiles` lists them in `existing` and `missing`, spelled as in the reply. The messages never wait long for it: a file that takes too long to look at is in neither list.
