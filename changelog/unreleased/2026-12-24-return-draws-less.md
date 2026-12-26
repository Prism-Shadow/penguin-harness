# Coming back to a conversation draws it fewer times

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `web`, `session`

[中文版](2026-12-24-return-draws-less.zh.md)

A conversation that comes back on screen asks the server again for its models, usage, processes, folder and tool models, and whether it is running. Each answer drew the whole page again, also when it said the same as before. Now an answer that brings nothing new draws nothing.
