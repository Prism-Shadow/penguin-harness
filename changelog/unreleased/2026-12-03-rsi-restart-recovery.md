# Restart recovery closes interrupted experiment runs

- **Date:** 2026-12-03
- **Type:** fix
- **Scope:** `rsi-server`

[中文版](2026-12-03-rsi-restart-recovery.zh.md)

On startup, a run left queued or running by a previous process now also marks its experiment and stage failed and appends a terminal `run.failed` event. SSE replay ends at that failure instead of leaving the overview and the event stream looking active.
