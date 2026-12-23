# A message with a large picture is taken sooner

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `session`, `platform`

[中文版](2026-12-24-pictures-sent-in-one-write.zh.md)

A message is on disk before the server says it has it. A message that starts a run at once was written twice, its pictures included. Now it is written once.
